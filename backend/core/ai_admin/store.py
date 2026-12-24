"""The database side of the AI admin: what to check next, loading frames, saving decisions.

The AI admin acts as a normal user with the role "data_admin" (username "ai_admin"), so
"verified by" and "flagged by" show it like any other reviewer.
"""
import datetime as dt
import os
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set

from django.db import IntegrityError, transaction
from django.db.models import Count, Exists, OuterRef, Q, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from core.models import (AIAdminEvent, Annotation, Batch, BoxFix, BoxTrack, FrameNode, Image, Project,
                         ReviewDecision, User)

from core import image_events

from . import config
from .frames import (Box, Frame, boxes_hash, fingerprint_number, fingerprint_of, fingerprint_text,
                     parse_filename)

AI_USERNAME = 'ai_admin'
READY_STATUSES = ['annotated', 'verified']
# Waiting frames further apart than this many positions go into different groups.
MAX_GAP = 8
LONG_AGO = dt.datetime(2000, 1, 1, tzinfo=dt.timezone.utc)


def ai_user():
    """The user the AI admin acts as. Made on first use. Nobody can log in as it."""
    user = User.objects.filter(username=AI_USERNAME).first()
    if user is None:
        user = User(username=AI_USERNAME, first_name='AI', last_name='Admin', role='data_admin')
        user.set_unusable_password()
        user.save()
    return user


_AI_USER_ID = None


def ai_user_id():
    """The id of the AI admin user, or None when it was never made. Looked up once per
    process, because image lists ask for it for every row."""
    global _AI_USER_ID
    if _AI_USER_ID is None:
        _AI_USER_ID = User.objects.filter(username=AI_USERNAME).values_list('id', flat=True).first()
    return _AI_USER_ID


def ai_tag(image):
    """'flagged' or 'verified' when the AI admin left the image that way. Else ''."""
    ai_id = ai_user_id()
    if ai_id is None:
        return ''
    if image.verification_status == 'flagged' and image.flagged_by_id == ai_id:
        return 'flagged'
    if image.status == 'verified' and image.verified_by_id == ai_id:
        return 'verified'
    return ''


# ---------------------------------------------------------------- what to check next

def review_batches():
    """The batches the AI admin works on now. It is switched on per batch, because the
    classes and the labelling rules can differ between the batches of a project."""
    return (Batch.objects.filter(is_deleted=False, project__is_deleted=False, project__task_type='detection')
            .exclude(ai_review_mode='off').select_related('project').order_by('project_id', 'id'))


def effective_mode(batch):
    """'live' only when the batch is live and its project is not paused by a guardrail. Else 'shadow' or 'off'."""
    if batch.ai_review_mode == 'live' and batch.project.ai_review_paused:
        return 'off'
    return batch.ai_review_mode


def rules_of(batch):
    """The labelling rules the judge reads for this batch: its own, else those of its project."""
    return (batch.ai_review_rules or '').strip() or (batch.project.ai_review_rules or '').strip()


def project_mode(project):
    """One word for a project on the page: the mode of its batches, or 'mixed' when they differ."""
    modes = set(Batch.objects.filter(project=project, is_deleted=False).values_list('ai_review_mode', flat=True))
    if len(modes) > 1:
        return 'mixed'
    return modes.pop() if modes else 'off'


def candidates(batch, mode=None):
    """The images of a batch that wait for a decision of the AI admin.

    Only annotated images that no reviewer decided yet: not verified and not flagged. This
    is the same in shadow and in live mode. An image a person already verified is never
    checked. An image leaves the list once it has a decision that is newer than its last
    annotation and its last "rectified".
    """
    mode = mode or effective_mode(batch)
    images = Image.objects.filter(batch=batch, is_active=True,
                                  status='annotated', verification_status__in=['pending', 'rectified'])
    decided = ReviewDecision.objects.filter(
        image=OuterRef('pk'), mode=mode,
        created_at__gte=Coalesce(OuterRef('annotated_at'), Value(LONG_AGO)),
    ).filter(created_at__gte=Coalesce(OuterRef('rectified_at'), Value(LONG_AGO)))
    return images.filter(~Exists(decided))


def queue_size():
    return sum(candidates(batch).count() for batch in review_batches() if effective_mode(batch) != 'off')


def ensure_nodes(batch):
    """Give every image of a batch its place in the frame graph. Returns how many were added.

    The position is the rank of the frame inside its sequence: 0, 1, 2, ... in the order of
    the numbers in the filenames. A video is often cut every 10th or 20th frame, so the
    numbers in the names have gaps ("_frame_40110", "_frame_40130"). With ranks, the frame
    before and after are always position - 1 and position + 1.
    """
    missing = list(Image.objects.filter(batch=batch, frame_node__isnull=True).values_list('id', 'filename'))
    if not missing:
        return 0
    nodes, touched = [], set()
    for image_id, filename in missing:
        sequence, _ = parse_filename(filename)
        touched.add(sequence)
        nodes.append(FrameNode(image_id=image_id, batch=batch, sequence=sequence, position=0))
    FrameNode.objects.bulk_create(nodes, batch_size=2000, ignore_conflicts=True)
    # New frames can lie between old ones, so the whole sequence is ranked again.
    for sequence in touched:
        rows = list(FrameNode.objects.filter(batch=batch, sequence=sequence)
                    .values_list('id', 'position', 'image__filename'))

        def order(row):
            number = parse_filename(row[2])[1]
            # Names without a number come last, in the order of the names.
            return (number is None, number or 0, row[2])
        rows.sort(key=order)
        changed = [FrameNode(id=node_id, position=rank)
                   for rank, (node_id, position, _) in enumerate(rows) if position != rank]
        FrameNode.objects.bulk_update(changed, ['position'], batch_size=2000)
    return len(nodes)


def pick(skip_images=()):
    """The next group of frames to check: (project, mode, batch id, sequence, [image ids]) or None.

    The group is a run of waiting frames of one sequence, in frame order.
    """
    for batch in review_batches():
        project = batch.project
        mode = effective_mode(batch)
        if mode == 'off':
            continue
        waiting = candidates(batch, mode).exclude(id__in=list(skip_images))
        first = waiting.order_by('filename').first()
        if first is None:
            continue
        node = FrameNode.objects.filter(image=first).first()
        if node is None:
            ensure_nodes(batch)
            node = FrameNode.objects.get(image=first)
        rows = list(waiting.filter(frame_node__sequence=node.sequence,
                                   frame_node__position__gte=node.position)
                    .order_by('frame_node__position').values_list('id', 'frame_node__position')[:config.WINDOW])
        # Only a run of frames that follow each other. The waiting frames of a batch can lie
        # far apart (frame 10 and frame 30,000), and everything between the first and the
        # last frame of a group is loaded.
        ids, last = [], None
        for image_id, position in rows:
            if last is not None and position - last > MAX_GAP:
                break
            ids.append(image_id)
            last = position
        if first.id not in ids:
            ids = [first.id]
        return project, mode, first.batch_id, node.sequence, ids
    return None


# ---------------------------------------------------------------- one group of frames

@dataclass
class Window:
    """A group of frames of one sequence, loaded with their boxes and neighbours."""
    project: Project
    mode: str
    batch: Batch
    sequence: str
    # All loaded frames, in order: the targets and two neighbours on each side.
    frames: List[Frame]
    # The image ids to decide in this pass.
    targets: Set[int]
    class_ids: Set[int]
    class_names: List[str]
    # The latest decision of each loaded frame that has one: {image id: ReviewDecision}.
    decisions: Dict[int, ReviewDecision] = field(default_factory=dict)
    images: Dict[int, Image] = field(default_factory=dict)
    # {track number: [(frame, box), ...]}, set by the tracks step.
    tracks: Dict[int, list] = field(default_factory=dict)
    # Similar frames that the judge checked anyway: {image id: judge result}.
    audits: Dict[int, dict] = field(default_factory=dict)
    # Key frames that lie outside the loaded frames: {image id: Frame}.
    extra_keys: Dict[int, Frame] = field(default_factory=dict)
    _paths: Dict[int, Optional[str]] = field(default_factory=dict)
    _temp: List[str] = field(default_factory=list)
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def frame(self, image_id):
        return next((f for f in self.frames if f.id == image_id), None)

    def neighbour(self, frame, step):
        """The frame "step" places away in the sequence, if it is loaded and a person finished it."""
        other = next((f for f in self.frames if f.position == frame.position + step), None)
        return other if other is not None and other.ready else None

    def image_path(self, frame):
        """A local file with the picture of a frame. Pictures in R2 are downloaded once."""
        with self._lock:
            if frame.id in self._paths:
                return self._paths[frame.id]
        path = _local_path(self.images.get(frame.id), self._temp, self._lock)
        with self._lock:
            self._paths[frame.id] = path
        return path

    def close(self):
        for path in self._temp:
            try:
                os.remove(path)
            except OSError:
                pass
        self._temp.clear()
        self._paths.clear()


def _local_path(image, temp, lock):
    if image is None:
        return None
    if image.file_path and os.path.exists(image.file_path):
        return image.file_path
    if not image.s3_key:
        return None
    from core.storage import r2_storage
    if not r2_storage.is_configured():
        return None
    suffix = os.path.splitext(image.filename or '')[1] or '.jpg'
    handle, path = tempfile.mkstemp(prefix='ai_admin_', suffix=suffix)
    os.close(handle)
    with lock:
        temp.append(path)
    return path if r2_storage.download_file(image.s3_key, path) else None


def _to_frame(node, image, boxes):
    return Frame(
        id=image.id, filename=image.filename, sequence=node.sequence, position=node.position,
        width=image.width, height=image.height, boxes=boxes,
        fingerprint=fingerprint_number(node.fingerprint),
        ready=image.is_active and image.status in READY_STATUSES,
        status=image.status, verification_status=image.verification_status)


def load_boxes(image_ids):
    """{image id: [Box, ...]} with the boxes in a fixed order (by id)."""
    boxes = {image_id: [] for image_id in image_ids}
    rows = (Annotation.objects.filter(image_id__in=list(image_ids)).order_by('id')
            .values_list('id', 'image_id', 'class_label__class_id', 'class_label__name',
                         'x_center', 'y_center', 'width', 'height'))
    for box_id, image_id, class_id, name, x, y, w, h in rows:
        boxes[image_id].append(Box(box_id, class_id, name, x, y, w, h))
    return boxes


def load_window(project, mode, batch_id, sequence, target_ids, context=2):
    """Load the frames with these ids, and "context" frames before and after them."""
    batch = Batch.objects.select_related('yolo_model', 'project').get(pk=batch_id)
    target_nodes = FrameNode.objects.filter(image_id__in=target_ids, batch_id=batch_id, sequence=sequence)
    positions = [n.position for n in target_nodes]
    if not positions:
        return None
    nodes = list(FrameNode.objects.filter(
        batch_id=batch_id, sequence=sequence,
        position__gte=min(positions) - context, position__lte=max(positions) + context,
    ).select_related('image').order_by('position', 'image_id'))
    # Two files can have the same number. Keep one frame per position, so "next" is clear.
    seen, kept = set(), []
    for node in nodes:
        if node.position in seen and node.image_id not in target_ids:
            continue
        seen.add(node.position)
        kept.append(node)
    boxes = load_boxes([n.image_id for n in kept])
    labels = list(batch.class_labels.order_by('class_id').values_list('class_id', 'name'))
    window = Window(
        project=project, mode=mode, batch=batch, sequence=sequence,
        frames=[_to_frame(n, n.image, boxes[n.image_id]) for n in kept],
        targets=set(target_ids) & {n.image_id for n in kept},
        class_ids={class_id for class_id, _ in labels}, class_names=[name for _, name in labels],
        images={n.image_id: n.image for n in kept})
    for decision in (ReviewDecision.objects.filter(image_id__in=[n.image_id for n in kept], mode=mode)
                     .order_by('id')):
        window.decisions[decision.image_id] = decision
    return window


def load_fingerprints(window, workers=8):
    """Read the pictures of the frames that have no fingerprint yet, and store it."""
    todo = [f for f in window.frames if f.ready and f.fingerprint is None]
    if not todo:
        return

    def read(frame):
        path = window.image_path(frame)
        return frame, (fingerprint_of(path) if path else None)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for frame, value in pool.map(read, todo):
            if value is None:
                continue
            frame.fingerprint = value
            FrameNode.objects.filter(image_id=frame.id).update(fingerprint=fingerprint_text(value))


def load_key_frame(decision):
    """The checked frame a "similar" decision copied from, as a Frame with boxes. None if gone."""
    node = FrameNode.objects.filter(image_id=decision.key_frame_id).select_related('image').first()
    if node is None:
        return None
    return _to_frame(node, node.image, load_boxes([node.image_id])[node.image_id])


def save_tracks(window):
    """Store which track each box of the window belongs to."""
    links = [BoxTrack(annotation_id=box.id, batch=window.batch, sequence=window.sequence, track=box.track)
             for frame in window.frames for box in frame.boxes if box.track is not None]
    if not links:
        return
    # An annotator can delete a box while the AI admin looks at the frame. The tracks are
    # only a helper table, so a box that is gone is left out, and a failure here must
    # never stop the check of the frames.
    alive = set(Annotation.objects.filter(id__in=[link.annotation_id for link in links]).values_list('id', flat=True))
    links = [link for link in links if link.annotation_id in alive]
    try:
        with transaction.atomic():
            BoxTrack.objects.filter(annotation_id__in=alive).delete()
            BoxTrack.objects.bulk_create(links, batch_size=2000, ignore_conflicts=True)
    except IntegrityError:
        pass


# ---------------------------------------------------------------- the detector tool

class Detector:
    """Runs the batch's own YOLO model on one frame, for the judge's "detector_boxes" tool."""

    def __init__(self):
        self._models = {}
        self._lock = threading.Lock()
        self.device = os.environ.get('AI_ADMIN_DETECTOR_DEVICE', 'cpu')

    def boxes(self, window, frame):
        model_row = window.batch.yolo_model
        if model_row is None or not model_row.file_path or not os.path.exists(model_row.file_path):
            return None
        path = window.image_path(frame)
        if path is None:
            return None
        with self._lock:
            try:
                model = self._models.get(model_row.file_path)
                if model is None:
                    from ultralytics import YOLO
                    task = {'task': 'detect'} if model_row.file_path.lower().endswith('.onnx') else {}
                    model = self._models[model_row.file_path] = YOLO(model_row.file_path, **task)
                result = model(path, device=self.device, conf=0.25, verbose=False)[0]
            except Exception:
                return None
            names = result.names or {}
            found = []
            for (x1, y1, x2, y2), conf, cls in zip(result.boxes.xyxyn.tolist(), result.boxes.conf.tolist(),
                                                   result.boxes.cls.tolist()):
                found.append({'class_name': str(names.get(int(cls), int(cls))), 'confidence': round(conf, 3),
                              'corners': [round(x1, 4), round(y1, 4), round(x2, 4), round(y2, 4)]})
            return found


# ---------------------------------------------------------------- the live view

def emit(slot, kind, frame=None, batch_id=None, data=None):
    AIAdminEvent.objects.create(slot=slot, kind=kind, image_id=frame.id if frame else None,
                                batch_id=batch_id, data=data or {})


def frame_facts(frame):
    """What the live view needs to draw a frame."""
    return {'filename': frame.filename, 'width': frame.width, 'height': frame.height,
            'position': frame.position, 'sequence': frame.sequence,
            'boxes': [{'id': b.id, 'class_name': b.class_name, 'corners': b.corners()} for b in frame.boxes]}


def prune_events():
    cutoff = timezone.now() - dt.timedelta(seconds=config.EVENT_KEEP_SECONDS)
    AIAdminEvent.objects.filter(created_at__lt=cutoff).delete()


# ---------------------------------------------------------------- saving a decision

def _update_batch_stats(batch):
    stats = batch.images.filter(is_active=True).aggregate(
        total=Count('id'),
        annotated=Count('id', filter=Q(status__in=Image.DONE_STATUSES)),
        verified=Count('id', filter=Q(status='verified')))
    Batch.objects.filter(pk=batch.pk).update(
        total_images=stats['total'], annotated_images=stats['annotated'], verified_images=stats['verified'])


PREVIOUS_FIELDS = ['status', 'verification_status', 'verified_by_id', 'verified_at',
                   'flagged_by_id', 'flagged_at', 'flag_reason', 'rectified_by_id', 'rectified_at']


def _snapshot(image):
    out = {}
    for name in PREVIOUS_FIELDS:
        value = getattr(image, name)
        out[name] = value.isoformat() if isinstance(value, dt.datetime) else value
    return out


def rounds_so_far(image_id):
    """How many times the AI admin already flagged this image (live, and not undone)."""
    return ReviewDecision.objects.filter(
        image_id=image_id, mode='live', applied=True, reverted_at__isnull=True,
        verdict__in=['flagged', 'unsure']).count()


def save_decision(window, frame, verdict, source, reason, checks=None, trace=None, key_frame_id=None,
                  audit=False, audit_agrees=None, seconds=0.0, model=''):
    """Store one decision. In live mode, also apply it to the image.

    Returns the ReviewDecision, or None when the image changed while it was checked (then
    nothing is stored and the image is checked again later).
    """
    user = ai_user()
    with transaction.atomic():
        image = Image.objects.select_for_update().filter(pk=frame.id).first()
        if image is None or not image.is_active:
            return None
        current = boxes_hash(load_boxes([frame.id])[frame.id])
        if current != boxes_hash(frame.boxes):
            return None
        decision = ReviewDecision(
            image=image, batch=window.batch, project=window.project, mode=window.mode,
            verdict=verdict, source=source, reason=reason, key_frame_id=key_frame_id,
            checks=checks or {}, trace=trace or [], boxes_hash=current, audit=audit,
            audit_agrees=audit_agrees, seconds=seconds, model=model)
        if window.mode == 'live':
            if image.status != 'annotated' or image.verification_status not in ('pending', 'rectified'):
                return None  # a person decided it in the meantime
            decision.round = rounds_so_far(image.id)
            decision.previous = _snapshot(image)
            old_state = image_events.snapshot(image)
            now = timezone.now()
            if verdict == 'verified':
                image.status = 'verified'
                image.verification_status = 'verified'
                image.verified_by = user
                image.verified_at = now
                image.flagged_by = None
                image.flagged_at = None
                image.flag_reason = ''
                decision.applied = True
            elif decision.round >= config.MAX_ROUNDS:
                # Flagged before and still not right: stop the loop and leave it to a person.
                decision.verdict = 'needs_human'
            else:
                image.verification_status = 'flagged'
                image.flagged_by = user
                image.flagged_at = now
                image.flag_reason = ('AI admin: ' + reason)[:4000]
                image.rectified_by = None
                image.rectified_at = None
                decision.applied = True
            if decision.applied:
                image.save()
                image_events.record(
                    image, user=user, action='ai_verify' if verdict == 'verified' else 'ai_flag',
                    before=old_state, after=image_events.snapshot(image), source='ai_admin')
        decision.save()
    if decision.applied and decision.verdict == 'verified':
        _update_batch_stats(window.batch)
    window.decisions[frame.id] = decision
    return decision


def undo(decisions, user=None):
    """Take back applied live decisions. Returns (undone, skipped).

    An image is only put back when it still is the way the AI admin left it. If a person
    changed it since, it is skipped.
    """
    ai = ai_user()
    undone = skipped = 0
    batches = set()
    for decision in decisions.filter(applied=True, reverted_at__isnull=True).order_by('-id'):
        with transaction.atomic():
            image = Image.objects.select_for_update().filter(pk=decision.image_id).first()
            # An admin can accept a result by hand, and then verify an image the AI admin
            # had doubts about. So the image itself says what was done to it.
            mine = image is not None and (
                (image.status == 'verified' and image.verified_by_id == ai.id)
                or (image.verification_status == 'flagged' and image.flagged_by_id == ai.id))
            if mine:
                old_state = image_events.snapshot(image)
                for name in PREVIOUS_FIELDS:
                    value = decision.previous.get(name)
                    if name.endswith('_at') and value:
                        value = dt.datetime.fromisoformat(value)
                    setattr(image, name, value if value is not None or not name == 'flag_reason' else '')
                image.save()
                new_state = image_events.snapshot(image)
                if new_state != old_state:
                    image_events.record(image, user=user or ai, action='ai_undo', before=old_state,
                                        after=new_state, source='ai_admin')
                batches.add(decision.batch_id)
                undone += 1
            else:
                skipped += 1
            decision.reverted_at = timezone.now()
            decision.reverted_by = user
            decision.save(update_fields=['reverted_at', 'reverted_by'])
    for batch in Batch.objects.filter(pk__in=batches):
        _update_batch_stats(batch)
    return undone, skipped


def recheck(project, batch_id=None, user=None, dry_run=False):
    """Make the AI admin check the images of a project (or one batch) again.

    What was accepted is taken back first: the box fixes, and the verify or flag of the image.
    Then its old results are removed for every image that waits for a review again, so
    "candidates" picks these images up like new ones. An image a person verified or flagged
    in the meantime keeps its result and is left alone.
    Returns {'images': how many will be checked again, 'undone': ..., 'skipped': ...}.
    """
    from . import review  # "review" builds on this module
    rows = ReviewDecision.objects.filter(project=project)
    if batch_id:
        rows = rows.filter(batch_id=batch_id)
    live = rows.filter(applied=True, reverted_at__isnull=True)
    waiting = rows.filter(image__is_active=True, image__status='annotated',
                          image__verification_status__in=['pending', 'rectified'])
    if dry_run:
        images = set(waiting.values_list('image_id', flat=True)) | set(live.values_list('image_id', flat=True))
        return {'images': len(images), 'undone': 0, 'skipped': 0}
    undone, _, skipped = review.revert_many(rows, user)
    # A fix that could not be taken back (a person changed the boxes since) keeps its result.
    waiting = waiting.exclude(pk__in=BoxFix.objects.filter(reverted_at__isnull=True).values('decision_id'))
    images = waiting.values('image_id').distinct().count()
    waiting.delete()
    return {'images': images, 'undone': undone, 'skipped': skipped}


# ---------------------------------------------------------------- guardrail

def guard(project):
    """Pause the live work on a project when the AI admin flags far too much.

    A sudden wall of flags means something is wrong (a bad model start, a changed class
    list), and every flag costs an annotator time. Returns the pause reason, or ''.
    """
    if project.ai_review_paused:
        return project.ai_review_paused
    # Only decisions since the project was last saved, so a "resume" starts a fresh count.
    verdicts = list(ReviewDecision.objects.filter(project=project, mode='live', created_at__gte=project.updated_at)
                    .order_by('-id').values_list('verdict', flat=True)[:config.LIVE_WATCH])
    if len(verdicts) < config.LIVE_WATCH:
        return ''
    share = sum(1 for v in verdicts if v != 'verified') / len(verdicts)
    if share <= config.LIVE_MAX_FLAG_SHARE:
        return ''
    reason = (f'Paused: {round(share * 100)}% of the last {len(verdicts)} images were flagged. '
              f'Check the decisions, then resume.')
    Project.objects.filter(pk=project.pk).update(ai_review_paused=reason)
    project.ai_review_paused = reason
    return reason
