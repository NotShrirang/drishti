"""
Import from a Cloudflare R2 bucket: a streaming pipeline.

Every stage runs at the same time, so work starts as soon as the first video lands:

    download (3 at once) -> split into frames (2 at once) -> model (1, on the GPU, in small batches)
        -> save images and boxes (1, owns the database writes) -> upload images to storage (4 at once)

A video is deleted as soon as it is split, and a frame file is deleted once it is uploaded, so disk
use stays small even for a big import.

The bucket keys live only in the R2Source object. It is wiped (source.forget()) as soon as the last
download ends, and every error text goes through source.clean() before it is shown or stored.
"""
import logging
import math
import os
import queue
import re
import shutil
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor

import cv2
from django.conf import settings
from django.db import close_old_connections, connection
from django.db.models import F
from django.utils import timezone

from .models import Annotation, Batch, ClassLabel, Image, YOLOModel
from .storage import R2SourceError, r2_storage
from .utils import load_yolo

logger = logging.getLogger(__name__)

DOWNLOADERS = 3
SPLITTERS = 2
UPLOADERS = 4
INFER_BATCH = 8
CONF_THRESHOLD = 0.25
# Only this many videos are listed in the progress, so the stored JSON stays small.
VIDEO_LIST_LIMIT = 60

LABEL_COLORS = [
    '#DC143C', '#00CED1', '#4169E1', '#FFD700', '#DA70D6',
    '#00FA9A', '#FF8C00', '#9370DB', '#FF1493', '#32CD32',
    '#1E90FF', '#FF4500', '#FF69B4', '#00FF7F', '#8A2BE2',
]


class Stop(Exception):
    """Raised inside a stage when another stage failed and the import must end."""


class Tracker:
    """Live numbers for the whole import. Every stage updates it; one thread writes it to the batch."""

    ACTIVE = ('downloading', 'splitting', 'finishing')

    def __init__(self, videos):
        self.no_model = False  # True: frames are saved with no boxes (inference switched off)
        self.lock = threading.Lock()
        self.started = time.time()
        self.started_at = timezone.now().isoformat()
        self.videos = [
            {
                'name': key.rsplit('/', 1)[-1],
                'folder': key.rsplit('/', 1)[0] if '/' in key else '',
                'size': size,
                'state': 'queued',  # queued, downloading, waiting, splitting, finishing, done, failed
                'bytes': 0,
                'expected': 0,      # frames this video will give (known once downloaded)
                'frames': 0,        # frames cut so far
                'inferred': 0,
                'saved': 0,
                'detections': 0,
                'split_done': False,
                'error': None,
            }
            for key, size in videos
        ]
        self.bytes_total = sum(size for _, size in videos)
        self.bytes_done = 0
        self.inferred = 0
        self.saved = 0
        self.uploaded = 0
        self.detections = 0
        self.class_counts = {}
        self.downloads_finished = False
        self.splits_finished = False
        self._bytes_samples = deque()
        self._infer_samples = deque()

    # ----- updates from the stages -----

    def set(self, i, **kw):
        with self.lock:
            self.videos[i].update(kw)

    def add_bytes(self, i, n):
        with self.lock:
            self.videos[i]['bytes'] += n
            self.bytes_done += n

    def frame_cut(self, i):
        with self.lock:
            self.videos[i]['frames'] += 1

    def frames_inferred(self, counts_by_video):
        with self.lock:
            for i, n in counts_by_video.items():
                self.videos[i]['inferred'] += n
                self.inferred += n

    def frame_saved(self, i, class_names_found):
        with self.lock:
            v = self.videos[i]
            v['saved'] += 1
            v['detections'] += len(class_names_found)
            self.saved += 1
            self.detections += len(class_names_found)
            for name in class_names_found:
                self.class_counts[name] = self.class_counts.get(name, 0) + 1
            self._maybe_done(v)

    def split_finished(self, i):
        with self.lock:
            v = self.videos[i]
            v['split_done'] = True
            v['expected'] = v['frames']
            v['state'] = 'finishing'
            self._maybe_done(v)

    @staticmethod
    def _maybe_done(v):
        if v['split_done'] and v['saved'] >= v['frames'] and v['state'] != 'failed':
            v['state'] = 'done'

    # ----- reading -----

    @staticmethod
    def _rate(samples, now, value, window):
        samples.append((now, value))
        while len(samples) > 2 and now - samples[0][0] > window:
            samples.popleft()
        t0, v0 = samples[0]
        return (value - v0) / (now - t0) if now - t0 > 0.5 else 0.0

    def snapshot(self):
        with self.lock:
            now = time.time()
            vids = self.videos
            count = {s: 0 for s in ('queued', 'downloading', 'waiting', 'splitting', 'finishing', 'done', 'failed')}
            for v in vids:
                count[v['state']] += 1
            downloaded = sum(1 for v in vids if v['state'] in ('waiting', 'splitting', 'finishing', 'done'))
            split_done = sum(1 for v in vids if v['split_done'])
            frames = sum(v['frames'] for v in vids)

            # Frames still to come: known counts for downloaded videos, and for the rest a guess
            # from frames per byte seen so far.
            known_expected = sum(v['expected'] for v in vids if v['expected'])
            known_bytes = sum(v['size'] for v in vids if v['expected'])
            unknown_bytes = sum(v['size'] for v in vids if not v['expected'] and v['state'] != 'failed')
            per_byte = known_expected / known_bytes if known_bytes else 0
            frames_expected = known_expected + int(unknown_bytes * per_byte)
            frames_expected = max(frames_expected, frames)

            speed = self._rate(self._bytes_samples, now, self.bytes_done, 6)
            fps = self._rate(self._infer_samples, now, self.inferred, 10)

            eta = None
            if per_byte and fps > 0:
                eta_infer = max(0, frames_expected - self.inferred) / fps
                remaining_bytes = max(0, self.bytes_total - self.bytes_done)
                eta_download = remaining_bytes / speed if speed > 0 else 0
                eta = round(max(eta_infer, eta_download))

            # Busy and failed videos first, then the next few waiting, then the latest finished.
            busy = [v for v in vids if v['state'] in ('downloading', 'waiting', 'splitting', 'finishing', 'failed')]
            queued = [v for v in vids if v['state'] == 'queued'][:10]
            done = [v for v in vids if v['state'] == 'done'][-20:]
            shown = (busy + queued + done)[:VIDEO_LIST_LIMIT]
            fields = ('name', 'folder', 'size', 'state', 'bytes', 'expected', 'frames', 'inferred', 'saved', 'detections', 'error')

            return {
                'pipeline': 'stream',
                'no_model': self.no_model,
                'stage': self._stage(),
                'started_at': self.started_at,
                'elapsed_seconds': round(now - self.started, 1),
                'eta_seconds': eta,
                'videos_total': len(vids),
                'videos_by_state': count,
                'downloaded': downloaded,
                'split_done': split_done,
                'bytes_total': self.bytes_total,
                'bytes_done': self.bytes_done,
                'download_speed': round(speed),
                'frames_extracted': frames,
                'frames_expected': frames_expected,
                'inferred': self.inferred,
                'inference_fps': round(fps, 1),
                'images_ready': self.saved,
                'uploaded': self.uploaded,
                'total_detections': self.detections,
                'class_counts': dict(sorted(self.class_counts.items(), key=lambda kv: -kv[1])),
                'videos': [{k: v[k] for k in fields} for v in shown],
                'videos_hidden': len(vids) - len(shown),
                # Old field names, so older app builds still show something.
                'total_frames_extracted': frames,
                'total_frames_to_extract': frames_expected,
                'inference_done': self.inferred,
                'inference_total': frames_expected,
            }

    def _stage(self):
        if not self.downloads_finished:
            return 'downloading'
        if not self.splits_finished:
            return 'splitting_frames'
        return 'inferencing'


def _flat_name(key, used):
    """'site/cam1/clip.mp4' -> 'site__cam1__clip.mp4'. Unique, and frame names show where they came from."""
    name = re.sub(r'[^A-Za-z0-9._-]', '_', key.replace('/', '__'))
    while name in used:
        name = '_' + name
    used.add(name)
    return name


def _video_frame_count(path):
    cap = cv2.VideoCapture(path)
    try:
        return int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) if cap.isOpened() else 0
    finally:
        cap.release()


def run_r2_import(batch_id, source, videos, yolo_model_id):
    """Run the whole import for one batch. Call it in a background thread."""
    try:
        _run(batch_id, source, videos, yolo_model_id)
    finally:
        source.forget()
        close_old_connections()
        connection.close()


def resume_r2_import(batch_id):
    """
    Finish an import that stopped part way (for example the server restarted). Needs no bucket
    keys: it only works on videos that were fully downloaded into staging before the stop.

    Videos that were done stay as they are. A video that was being split continues from the
    first frame that was not saved yet, so no image is made twice. Images stay on local disk.
    Returns a short text about what it did.
    """
    batch = Batch.objects.get(id=batch_id)
    old = batch.processing_progress or {}
    listed = old.get('videos') or []
    if old.get('pipeline') != 'stream' or not listed:
        raise ValueError('This batch was not made by the Cloudflare R2 import.')
    if old.get('videos_hidden'):
        raise ValueError('The saved progress does not list every video, so it cannot be resumed safely.')
    # No model is fine only when the import was started with inference switched off.
    if not batch.yolo_model_id and not old.get('no_model'):
        raise ValueError('The batch has no model.')

    videos = [((f"{v['folder']}/{v['name']}" if v.get('folder') else v['name']), v.get('size') or 0) for v in listed]
    used = set()
    names = [_flat_name(key, used) for key, _ in videos]
    staging_dir = os.path.join(str(settings.MEDIA_ROOT), 'batches', str(batch_id), 'staging')

    # Images already saved, per video. Frames are saved in order, so the count is where to go on.
    saved = {}
    for filename in Image.objects.filter(batch_id=batch_id).values_list('filename', flat=True):
        stem = filename.rsplit('_frame_', 1)[0]
        saved[stem] = saved.get(stem, 0) + 1

    tracker = Tracker(videos)
    tracker.bytes_done = tracker.bytes_total  # everything left is already on disk
    tracker.class_counts = dict(old.get('class_counts') or {})
    tracker.started -= float(old.get('elapsed_seconds') or 0)
    tracker.started_at = old.get('started_at') or tracker.started_at
    local, missing, done = {}, [], 0
    for i, v in enumerate(listed):
        stem = os.path.splitext(names[i])[0]
        n = saved.get(stem, 0)
        t = tracker.videos[i]
        t.update(bytes=t['size'], frames=n, inferred=n, saved=n, detections=v.get('detections') or 0)
        tracker.saved += n
        tracker.inferred += n
        tracker.detections += t['detections']
        if v.get('state') == 'done':
            t.update(state='done', split_done=True, expected=n)
            done += 1
        elif v.get('state') == 'failed':
            t.update(state='failed', error=v.get('error'))
        elif os.path.isfile(os.path.join(staging_dir, names[i])):
            local[i] = (os.path.join(staging_dir, names[i]), n)
        else:
            missing.append(v['name'])
            t.update(state='failed', error='Not downloaded before the stop. Import it again.')
    if not local:
        raise ValueError('Nothing to resume: no unfinished video is still on disk.')

    _run(batch_id, None, videos, batch.yolo_model_id, tracker=tracker, local=local, upload=False)
    close_old_connections()
    connection.close()
    text = f'{done} videos were already done, resumed {len(local)}.'
    if missing:
        text += f' {len(missing)} were not downloaded and are skipped: {", ".join(missing)}'
    return text


def _run(batch_id, source, videos, yolo_model_id, tracker=None, local=None, upload=True):
    """
    The pipeline. For a resume, [tracker] comes filled in with the finished work, [local] maps a
    video index to (downloaded file, first frame number to make), [source] is None (nothing is
    downloaded), and [upload] is False (images stay on local disk).
    """
    batch = Batch.objects.get(id=batch_id)
    # No model id: inference is switched off. Frames are saved with no boxes.
    yolo_model = YOLOModel.objects.get(id=yolo_model_id) if yolo_model_id else None
    every = max(1, batch.extract_every_n_frames)

    base_dir = os.path.join(str(settings.MEDIA_ROOT), 'batches', str(batch_id))
    staging_dir = os.path.join(base_dir, 'staging')
    output_dir = os.path.join(base_dir, 'output')
    os.makedirs(staging_dir, exist_ok=True)
    os.makedirs(output_dir, exist_ok=True)
    batch.local_path = output_dir
    batch.save(update_fields=['local_path'])

    tracker = tracker or Tracker(videos)
    tracker.no_model = yolo_model is None
    starts = {i: start for i, (_, start) in (local or {}).items()}
    stop = threading.Event()
    fatal = []  # first fatal error message

    def fail(msg):
        if not fatal:
            fatal.append(msg)
        stop.set()

    split_q = queue.Queue()                 # (video index, local path)
    infer_q = queue.Queue(maxsize=48)       # (video index, frame path, filename, frame array) or None
    save_q = queue.Queue(maxsize=512)       # result dict or None
    uploaded_q = queue.Queue()              # (image id, storage key)

    def put(q, item):
        """Put that gives up when the import is stopping (so no stage hangs on a full queue)."""
        while True:
            if stop.is_set():
                raise Stop()
            try:
                q.put(item, timeout=0.5)
                return
            except queue.Full:
                pass

    # ---------------- stage 1: download ----------------
    used_names = set()
    local_names = [_flat_name(key, used_names) for key, _ in videos]

    def download_one(i):
        if stop.is_set():
            return
        if local is not None:
            # Resume: the file is already here.
            path = local[i][0]
            total = _video_frame_count(path)
            tracker.set(i, state='waiting', expected=math.ceil(total / every) if total else 0)
            split_q.put((i, path))
            return
        key, _ = videos[i]
        path = os.path.join(staging_dir, local_names[i])
        tracker.set(i, state='downloading')

        def on_bytes(n):
            if stop.is_set():
                raise Stop()
            tracker.add_bytes(i, n)

        try:
            source.download(key, path, on_bytes=on_bytes)
        except Stop:
            return
        except Exception as e:
            msg = str(e) if isinstance(e, R2SourceError) else source.clean(e)
            tracker.set(i, state='failed', error=msg)
            logger.warning(f'R2 import batch {batch_id}: download failed for one video: {msg}')
            try:
                os.remove(path)
            except OSError:
                pass
            return
        total = _video_frame_count(path)
        tracker.set(i, state='waiting', expected=math.ceil(total / every) if total else 0)
        split_q.put((i, path))

    def downloader_main():
        try:
            with ThreadPoolExecutor(max_workers=DOWNLOADERS, thread_name_prefix='r2-dl') as pool:
                list(pool.map(download_one, sorted(local) if local is not None else range(len(videos))))
        finally:
            # The keys are not needed past this point.
            if source is not None:
                source.forget()
            tracker.downloads_finished = True
            for _ in range(SPLITTERS):
                split_q.put(None)

    # ---------------- stage 2: split into frames ----------------
    splitters_left = [SPLITTERS]
    splitters_lock = threading.Lock()

    def splitter_main():
        try:
            while True:
                item = split_q.get()
                if item is None:
                    return
                if stop.is_set():
                    continue
                i, path = item
                tracker.set(i, state='splitting')
                stem = os.path.splitext(local_names[i])[0]
                cap = cv2.VideoCapture(path)
                try:
                    if not cap.isOpened():
                        tracker.set(i, state='failed', error='Could not open this video file')
                        continue
                    # Frames we do not keep are only grabbed, not decoded, which is much faster.
                    # On a resume the first [start] kept frames are already saved, so they are skipped.
                    start = starts.get(i, 0)
                    n = kept = 0
                    while True:
                        if stop.is_set():
                            raise Stop()
                        keep = n % every == 0
                        if keep and kept >= start:
                            ok, frame = cap.read()
                        else:
                            ok = cap.grab()
                        if not ok:
                            break
                        if keep:
                            if kept >= start:
                                filename = f'{stem}_frame_{kept:06d}.jpg'
                                fpath = os.path.join(output_dir, filename)
                                cv2.imwrite(fpath, frame, [cv2.IMWRITE_JPEG_QUALITY, 100])
                                tracker.frame_cut(i)
                                put(infer_q, (i, fpath, filename, frame))
                            kept += 1
                        n += 1
                finally:
                    cap.release()
                # All frames are cut, so the video is no longer needed. When the split stopped
                # part way, the file stays, so the import can be resumed later.
                try:
                    os.remove(path)
                except OSError:
                    pass
                tracker.split_finished(i)
        except Stop:
            pass
        except Exception as e:
            logger.exception(f'R2 import batch {batch_id}: splitting failed')
            fail(f'Splitting frames failed: {e}')
        finally:
            with splitters_lock:
                splitters_left[0] -= 1
                if splitters_left[0] == 0:
                    tracker.splits_finished = True
            # Tell the model stage this splitter is done. Never drop this signal.
            while True:
                try:
                    infer_q.put(None, timeout=0.5)
                    break
                except queue.Full:
                    stop_drain(infer_q)

    # ---------------- stage 3: model ----------------
    def infer_main():
        try:
            # .pt or .onnx. An ONNX file with a fixed batch size only takes that many frames a call.
            if yolo_model is None:
                model, device, max_batch, names = None, None, None, {}
                logger.info(f'R2 import batch {batch_id}: inference is off, frames are saved with no boxes')
            else:
                model, device, max_batch = load_yolo(yolo_model.file_path)
                names = model.names if hasattr(model, 'names') else {}
                logger.info(f'R2 import batch {batch_id}: model loaded on {device}'
                            f'{f", {max_batch} frame(s) per call" if max_batch else ""}')

            ended = 0
            while ended < SPLITTERS:
                try:
                    first = infer_q.get(timeout=0.5)
                except queue.Empty:
                    if stop.is_set():
                        break
                    continue
                if first is None:
                    ended += 1
                    continue
                group = [first]
                # Take whatever else is ready, up to a small batch. Do not wait for more.
                while len(group) < INFER_BATCH:
                    try:
                        nxt = infer_q.get_nowait()
                    except queue.Empty:
                        break
                    if nxt is None:
                        ended += 1
                        continue
                    group.append(nxt)
                if stop.is_set():
                    continue

                step = max_batch or len(group)
                results = []
                if model is None:
                    results = [None] * len(group)
                else:
                    for k in range(0, len(group), step):
                        results += model([g[3] for g in group[k:k + step]], conf=CONF_THRESHOLD, verbose=False, device=device)
                per_video = {}
                for (i, fpath, filename, frame), res in zip(group, results):
                    dets = []
                    if res is not None and res.boxes is not None:
                        for box in res.boxes:
                            x, y, w, h = box.xywhn[0].tolist()
                            dets.append({'class_id': int(box.cls[0]), 'x_center': x, 'y_center': y, 'width': w, 'height': h})
                    ann_path = os.path.join(output_dir, os.path.splitext(filename)[0] + '.txt')
                    with open(ann_path, 'w') as f:
                        for d in dets:
                            f.write(f"{d['class_id']} {d['x_center']:.6f} {d['y_center']:.6f} {d['width']:.6f} {d['height']:.6f}\n")
                    hgt, wid = frame.shape[:2]
                    per_video[i] = per_video.get(i, 0) + 1
                    put(save_q, {'video': i, 'image_path': fpath, 'annotation_path': ann_path, 'filename': filename,
                                 'width': wid, 'height': hgt, 'detections': dets, 'names': names})
                tracker.frames_inferred(per_video)
        except Stop:
            pass
        except Exception as e:
            logger.exception(f'R2 import batch {batch_id}: model failed')
            fail(f'The model failed: {e}')
        finally:
            # Unblock splitters that may wait on a full queue, then tell the saver to finish.
            stop_drain(infer_q)
            while True:
                try:
                    save_q.put(None, timeout=0.5)
                    break
                except queue.Full:
                    stop_drain(save_q)

    def stop_drain(q):
        if stop.is_set():
            try:
                while True:
                    q.get_nowait()
            except queue.Empty:
                pass

    # ---------------- stage 4: save + stage 5: upload ----------------
    storage_on = upload and r2_storage.is_configured()
    upload_broken = threading.Event()

    def upload_one(image_id, path, filename):
        # After the first failure (for example wrong storage keys) stop trying. The image stays
        # on local disk and the app serves it from there.
        if upload_broken.is_set():
            return
        key = f'batches/{batch_id}/images/{filename}'
        try:
            ok = r2_storage.upload_file(path, key, content_type='image/jpeg')
        except Exception as e:
            logger.error(f'R2 import batch {batch_id}: upload to storage failed: {e}')
            ok = False
        if not ok:
            if not upload_broken.is_set():
                upload_broken.set()
                logger.error(f'R2 import batch {batch_id}: uploads stopped. Images stay on local disk.')
            return
        uploaded_q.put((image_id, key))
        try:
            os.remove(path)
        except OSError:
            pass

    def flush_uploaded():
        n = 0
        try:
            while True:
                image_id, key = uploaded_q.get_nowait()
                Image.objects.filter(id=image_id).update(s3_key=key)
                n += 1
        except queue.Empty:
            pass
        if n:
            with tracker.lock:
                tracker.uploaded += n

    def saver_main():
        labels = {}
        for class_id, class_name in enumerate((yolo_model.class_names if yolo_model else None) or []):
            labels[class_id], _ = ClassLabel.objects.get_or_create(
                batch_id=batch_id, class_id=class_id,
                defaults={'name': class_name, 'color': LABEL_COLORS[class_id % len(LABEL_COLORS)], 'count': 0})
        pool = ThreadPoolExecutor(max_workers=UPLOADERS, thread_name_prefix='r2-up') if storage_on else None
        try:
            while True:
                try:
                    r = save_q.get(timeout=0.5)
                except queue.Empty:
                    if stop.is_set():
                        break
                    continue
                if r is None:
                    break
                if stop.is_set():
                    continue
                image = Image.objects.create(
                    batch_id=batch_id, filename=r['filename'], file_path=r['image_path'],
                    annotation_path=r['annotation_path'], width=r['width'], height=r['height'], status='inferred')
                per_class = {}
                anns = []
                for d in r['detections']:
                    cid = d['class_id']
                    if cid not in labels:
                        labels[cid], _ = ClassLabel.objects.get_or_create(
                            batch_id=batch_id, class_id=cid,
                            defaults={'name': r['names'].get(cid, f'Class_{cid}'),
                                      'color': LABEL_COLORS[cid % len(LABEL_COLORS)], 'count': 0})
                    anns.append(Annotation(image=image, class_label=labels[cid], x_center=d['x_center'],
                                           y_center=d['y_center'], width=d['width'], height=d['height']))
                    per_class[cid] = per_class.get(cid, 0) + 1
                if anns:
                    Annotation.objects.bulk_create(anns)
                for cid, n in per_class.items():
                    ClassLabel.objects.filter(id=labels[cid].id).update(count=F('count') + n)
                tracker.frame_saved(r['video'], [labels[d['class_id']].name for d in r['detections']])
                if pool:
                    pool.submit(upload_one, image.id, r['image_path'], r['filename'])
                flush_uploaded()
        except Exception as e:
            logger.exception(f'R2 import batch {batch_id}: saving failed')
            fail(f'Saving images failed: {e}')
            stop_drain(save_q)
        finally:
            if pool:
                pool.shutdown(wait=True)
            flush_uploaded()
            close_old_connections()
            connection.close()

    # ---------------- progress writer ----------------
    done_event = threading.Event()

    def write_progress(final_status=None, message=None, error=None):
        snap = tracker.snapshot()
        b = Batch.objects.get(id=batch_id)
        b.processing_progress = snap
        b.total_images = snap['images_ready']
        b.processed_videos = snap['videos_by_state']['done']
        if final_status:
            b.status = final_status
            if error:
                b.error_message = error
        elif b.status not in ('failed',):
            b.status = snap['stage']
        b.progress_message = (message or (
            f"{snap['downloaded']}/{snap['videos_total']} videos downloaded, "
            f"{snap['frames_extracted']} frames, {snap['images_ready']} saved, "
            f"{snap['total_detections']} boxes"))[:255]
        b.save(update_fields=['processing_progress', 'total_images', 'processed_videos', 'status',
                              'progress_message', 'error_message'])

    def writer_main():
        try:
            while not done_event.wait(1.0):
                try:
                    write_progress()
                except Exception:
                    logger.exception(f'R2 import batch {batch_id}: progress write failed')
        finally:
            close_old_connections()
            connection.close()

    # ---------------- run ----------------
    threads = [threading.Thread(target=downloader_main, name='r2-download', daemon=True)]
    threads += [threading.Thread(target=splitter_main, name=f'r2-split-{k}', daemon=True) for k in range(SPLITTERS)]
    threads += [threading.Thread(target=infer_main, name='r2-infer', daemon=True),
                threading.Thread(target=saver_main, name='r2-save', daemon=True)]
    writer = threading.Thread(target=writer_main, name='r2-progress', daemon=True)
    writer.start()
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    done_event.set()
    writer.join()

    snap = tracker.snapshot()
    failed_videos = snap['videos_by_state']['failed']
    if fatal or snap['images_ready'] == 0:
        error = fatal[0] if fatal else (
            'No frames were saved. ' + (f'All {failed_videos} videos failed.' if failed_videos else 'The videos had no frames.'))
        write_progress('failed', 'Import failed', error)
        logger.error(f'R2 import batch {batch_id} failed: {error}')
    else:
        msg = f"Batch ready! {snap['images_ready']} images, {snap['total_detections']} boxes"
        if failed_videos:
            msg += f', {failed_videos} videos skipped'
        write_progress('ready', msg)
        b = Batch.objects.get(id=batch_id)
        b.processing_progress = {**(b.processing_progress or {}), 'stage': 'complete'}
        b.save(update_fields=['processing_progress'])
        logger.info(f'R2 import batch {batch_id} done in {snap["elapsed_seconds"]}s: {msg}')
    # Keep downloaded videos after a failure, so `manage.py resume_r2_import` can finish the job.
    if not fatal:
        shutil.rmtree(staging_dir, ignore_errors=True)
