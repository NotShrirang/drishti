"""Add new data to a batch that already exists.

The import code (zip, Google Drive, videos, R2) builds a whole batch. To reuse all of it
without changes, new data for a batch goes this way:

1. The request has "append_to": <batch id>. new_batch() then creates a hidden batch
   (is_deleted=True) that points to the real one. We call it the "job".
2. The normal import fills the job, with the same progress messages as a new batch.
3. A watcher thread waits until the job is ready, then merge() moves its images and boxes
   into the real batch. The job stays as an empty hidden row.

The image files stay in the job's own folder (media/batches/<job id>/). Images store their
full path, so nothing else has to know about it.

Rules of the merge:
- An image whose file name is already in the batch is left out (it can be switched off).
- Classes are matched by name. A class with a default name ("Class_3") is matched by its
  number. A class the batch does not have is added.
- New images arrive unassigned and not started. Work that is already done is not touched.
"""
import datetime
import logging
import os
import re
import shutil
import threading
import time

from django.conf import settings
from django.db import close_old_connections, transaction
from django.db.models import Count, F, Q
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied

from .models import Annotation, Batch, ClassLabel, Image

logger = logging.getLogger(__name__)

ADMIN_ROLES = ['data_admin', 'ml_engineer', 'super_admin']
WATCH_EVERY_SECONDS = 2
DEFAULT_NAME = re.compile(r'^class_(\d+)$', re.IGNORECASE)


def _flag(value, default=True):
    if value is None or value == '':
        return default
    return str(value).lower() in ('1', 'true', 'yes', 'on')


def target_of(request):
    """The batch named by "append_to" in the request, or None for a normal new batch."""
    value = request.data.get('append_to')
    if value in (None, ''):
        return None
    if getattr(request.user, 'role', None) not in ADMIN_ROLES:
        raise PermissionDenied('Only admins can add data to a batch.')
    try:
        return Batch.objects.get(pk=int(value), is_deleted=False, append_to__isnull=True)
    except (TypeError, ValueError, Batch.DoesNotExist):
        raise NotFound('The batch to add data to was not found.')


def new_batch(request, **fields):
    """Batch.objects.create() for the import endpoints.

    Without "append_to" in the request it creates a normal batch. With it, it creates the
    hidden job batch and starts the watcher that merges it when the import is ready.
    """
    target = target_of(request)
    if target is None:
        return Batch.objects.create(**fields)
    fields.update(
        name=target.name,
        project=target.project,
        is_deleted=True,
        append_to=target,
        append_skip_duplicates=_flag(request.data.get('skip_duplicates')),
    )
    job = Batch.objects.create(**fields)
    thread = threading.Thread(target=_watch, args=(job.id,))
    thread.daemon = True
    thread.start()
    return job


def labels_for(batch, provided_labels):
    """The class list for the import. A job uses the names and colors of the real batch."""
    if not batch.append_to_id:
        return provided_labels
    return [
        {'class_id': label.class_id, 'name': label.name, 'color': label.color}
        for label in ClassLabel.objects.filter(batch_id=batch.append_to_id)
    ]


NO_MODEL = ('', None, 'none', 'null', 'off')


def model_for(value):
    """The model for a video import: (model, None), or (None, error text).

    An empty value means inference is switched off. The answer is then (None, None):
    frames come in with no boxes, as "not started" images.
    """
    from .models import YOLOModel
    if value in NO_MODEL:
        return None, None
    try:
        return YOLOModel.objects.get(id=int(value), is_active=True, task='detect'), None
    except (YOLOModel.DoesNotExist, TypeError, ValueError):
        return None, 'Selected YOLO model not found or not active'


def labels_without_model(batch, class_labels):
    """With inference off no model brings its class names, so the given list is used."""
    for position, label in enumerate(class_labels or []):
        try:
            class_id = int(label.get('class_id', position))
        except (TypeError, ValueError, AttributeError):
            continue
        name = str(label.get('name') or '').strip()
        if not name:
            continue
        ClassLabel.objects.get_or_create(
            batch=batch, class_id=class_id,
            defaults={'name': name, 'color': label.get('color') or '#4169E1', 'count': 0},
        )


def _watch(job_id):
    """Wait for the import of a job, then merge it. Runs in its own thread."""
    try:
        while True:
            time.sleep(WATCH_EVERY_SECONDS)
            close_old_connections()
            job = Batch.objects.filter(pk=job_id).values('status', 'append_done').first()
            if job is None or job['append_done']:
                return
            if job['status'] == 'ready':
                # Let the import thread finish its last writes to the job row first.
                time.sleep(WATCH_EVERY_SECONDS)
                close_old_connections()
                merge(job_id)
                return
            if job['status'] == 'failed':
                _discard(job_id)
                return
    except Exception:
        logger.exception('Add data: the watcher of job %s stopped', job_id)
    finally:
        close_old_connections()


def _folder(job_id):
    return os.path.join(str(settings.MEDIA_ROOT), 'batches', str(int(job_id)))


def _remove_files(paths):
    for path in paths:
        if not path:
            continue
        try:
            os.remove(path)
        except OSError:
            pass


def _discard(job_id):
    """A failed import: remove what it created, so it does not fill the disk."""
    job = Batch.objects.filter(pk=job_id, append_to__isnull=False, append_done=False).first()
    if job is None:
        return
    Image.objects.filter(batch=job).delete()
    shutil.rmtree(_folder(job.id), ignore_errors=True)


def _match_classes(job, target):
    """{job class label id: class label of the real batch}. Creates missing classes."""
    return _match_labels(ClassLabel.objects.filter(batch=job), target)


def _match_labels(labels, target):
    """{id of a label in `labels`: class label of `target`}. Creates missing classes."""
    by_name = {}
    by_id = {}
    for label in ClassLabel.objects.filter(batch=target):
        by_name.setdefault(label.name.strip().lower(), label)
        by_id[label.class_id] = label

    result = {}
    for label in labels.order_by('batch_id', 'class_id'):
        name = label.name.strip()
        match = by_name.get(name.lower())
        if match is None and DEFAULT_NAME.match(name):
            match = by_id.get(label.class_id)
        if match is None:
            class_id = label.class_id
            if class_id in by_id:
                # The number is taken by a class with another name: use the next free one.
                class_id = max(by_id) + 1
            match = ClassLabel.objects.create(
                batch=target, class_id=class_id, name=label.name, color=label.color, count=0
            )
            by_id[class_id] = match
            by_name[name.lower()] = match
        result[label.id] = match
    return result


def merge(job_id):
    """Move the images of a ready job into its real batch. Safe to call more than once."""
    leftovers = []
    with transaction.atomic():
        job = Batch.objects.select_for_update().filter(pk=job_id).first()
        if job is None or job.append_done or not job.append_to_id or job.status != 'ready':
            return
        target = Batch.objects.select_for_update().get(pk=job.append_to_id)

        skipped = 0
        if job.append_skip_duplicates:
            have = set(
                Image.objects.filter(batch=target, is_active=True).values_list('filename', flat=True)
            )
            duplicate_ids = []
            for image_id, filename, file_path, annotation_path in Image.objects.filter(
                batch=job
            ).values_list('id', 'filename', 'file_path', 'annotation_path'):
                if filename in have:
                    duplicate_ids.append(image_id)
                    leftovers.extend([file_path, annotation_path])
            skipped = len(duplicate_ids)
            for start in range(0, skipped, 2000):
                Image.objects.filter(id__in=duplicate_ids[start:start + 2000]).delete()

        classes = _match_classes(job, target)
        boxes = dict(
            Annotation.objects.filter(image__batch=job)
            .values_list('class_label_id').annotate(n=Count('id'))
        )
        for old_id, new_label in classes.items():
            Annotation.objects.filter(image__batch=job, class_label_id=old_id).update(class_label=new_label)
            # A classification image has its class on the image itself.
            Image.objects.filter(batch=job, class_label_id=old_id).update(class_label=new_label)
            if boxes.get(old_id):
                ClassLabel.objects.filter(pk=new_label.pk).update(count=F('count') + boxes[old_id])

        added = Image.objects.filter(batch=job).update(batch=target)

        stats = Image.objects.filter(batch=target, is_active=True).aggregate(
            total=Count('id'),
            annotated=Count('id', filter=Q(status__in=Image.DONE_STATUSES)),
            verified=Count('id', filter=Q(status='verified')),
        )
        target.total_images = stats['total']
        target.annotated_images = stats['annotated']
        target.verified_images = stats['verified']
        target.total_videos = target.total_videos + job.total_videos
        target.processed_videos = target.processed_videos + job.processed_videos
        if added and target.status == 'completed':
            # New images are not done yet, so the batch is open again.
            target.status = 'in_progress'
        target.save(update_fields=[
            'total_images', 'annotated_images', 'verified_images', 'total_videos',
            'processed_videos', 'status', 'updated_at',
        ])

        message = f"Added {added} image{'' if added == 1 else 's'}"
        if skipped:
            message += f", skipped {skipped} already in the batch"
        job.append_done = True
        job.total_images = added
        job.progress_message = message
        job.processing_progress = {
            **(job.processing_progress or {}), 'added': added, 'skipped': skipped,
            'merged_at': timezone.now().isoformat(),
        }
        job.save(update_fields=[
            'append_done', 'total_images', 'progress_message', 'processing_progress', 'updated_at',
        ])
    # The files of the left out duplicates, only after the database change is final.
    _remove_files(leftovers)


IMPORTING = ('pending', 'downloading', 'extracting', 'splitting_frames', 'inferencing', 'processing', 'failed')
MOVE_CHUNK = 2000


def _recount(batch):
    """Set the image counts of a batch from its active images."""
    stats = Image.objects.filter(batch=batch, is_active=True).aggregate(
        total=Count('id'),
        annotated=Count('id', filter=Q(status__in=Image.DONE_STATUSES)),
        verified=Count('id', filter=Q(status='verified')),
    )
    batch.total_images = stats['total']
    batch.annotated_images = stats['annotated']
    batch.verified_images = stats['verified']


def move_images(image_ids, target):
    """Move images into the batch `target`. Returns {'moved', 'skipped', 'missing'}.

    - Boxes, status, the assigned annotator and review marks move with the image.
    - Classes are matched by name. A class the target does not have is created there.
    - An image whose file name is already in the target is skipped and stays where it is.
    - Image files are not moved on disk. They stay in the folder of their first batch
      (see files_used_by_other_batches, which protects that folder).
    Raises ValueError with a text for the user when the move is not possible.
    """
    ids = []
    for value in image_ids or []:
        try:
            ids.append(int(value))
        except (TypeError, ValueError):
            continue
    ids = list(dict.fromkeys(ids))
    if not ids:
        raise ValueError('No images were selected.')
    chunks = lambda items: [items[i:i + MOVE_CHUNK] for i in range(0, len(items), MOVE_CHUNK)]

    with transaction.atomic():
        # of=('self',): lock only the batch row. The project is joined with an outer join
        # (a batch may have none), and Postgres refuses FOR UPDATE on that side.
        target = Batch.objects.select_for_update(of=('self',)).select_related('project').get(pk=target.pk)
        if target.is_deleted or target.append_to_id:
            raise ValueError('This batch can not take images.')
        if target.status in IMPORTING:
            raise ValueError('This batch is still importing, or its import failed. Choose another one.')

        rows = []
        for part in chunks(ids):
            rows += Image.objects.filter(id__in=part, is_active=True).exclude(batch=target).values_list(
                'id', 'filename', 'batch_id')
        source_ids = sorted({batch_id for _, _, batch_id in rows})
        sources = list(
            Batch.objects.select_for_update(of=('self',)).select_related('project').filter(pk__in=source_ids))
        if any(source.task_type != target.task_type for source in sources):
            raise ValueError('Images can only move between batches of the same kind '
                             '(box batches or classification batches).')

        have = set(Image.objects.filter(batch=target, is_active=True).values_list('filename', flat=True))
        move_ids, skipped = [], 0
        for image_id, filename, _ in rows:
            if filename in have:
                skipped += 1
                continue
            have.add(filename)
            move_ids.append(image_id)

        # The classes these images use, and how many boxes each has.
        boxes, used = {}, set()
        for part in chunks(move_ids):
            for label_id, n in Annotation.objects.filter(image_id__in=part).values_list(
                    'class_label_id').annotate(n=Count('id')):
                boxes[label_id] = boxes.get(label_id, 0) + n
            used.update(Image.objects.filter(id__in=part, class_label__isnull=False).values_list(
                'class_label_id', flat=True))
        used.update(boxes)
        classes = _match_labels(ClassLabel.objects.filter(id__in=used), target) if used else {}

        for old_id, new_label in classes.items():
            for part in chunks(move_ids):
                Annotation.objects.filter(image_id__in=part, class_label_id=old_id).update(class_label=new_label)
                # A classification image has its class on the image itself.
                Image.objects.filter(id__in=part, class_label_id=old_id).update(class_label=new_label)
            if boxes.get(old_id):
                ClassLabel.objects.filter(pk=new_label.pk).update(count=F('count') + boxes[old_id])
                old = ClassLabel.objects.get(pk=old_id)
                old.count = max(0, old.count - boxes[old_id])
                old.save(update_fields=['count'])

        open_moved = 0
        for part in chunks(move_ids):
            open_moved += Image.objects.filter(id__in=part).exclude(status__in=Image.DONE_STATUSES).count()
            Image.objects.filter(id__in=part).update(batch=target)

        _recount(target)
        if open_moved and target.status == 'completed':
            target.status = 'in_progress'  # unfinished images arrived, so the batch is open again
        target.save(update_fields=['total_images', 'annotated_images', 'verified_images', 'status', 'updated_at'])
        for source in sources:
            _recount(source)
            source.save(update_fields=['total_images', 'annotated_images', 'verified_images', 'updated_at'])

    return {'moved': len(move_ids), 'skipped': skipped, 'missing': len(ids) - len(rows)}


def move_to_new_batch(image_ids, name, user):
    """Create a batch and move the images into it. Returns (batch, result of move_images).

    The new batch is in the project of the images' batch, and starts with the full class
    list of that batch (same numbers, names and colors), so annotators can go on there.
    Nothing is created when no image can move. Raises ValueError with a text for the user.
    """
    name = str(name or '').strip()
    if not name:
        raise ValueError('Give the new batch a name.')
    if len(name) > 255:
        raise ValueError('The batch name is too long (255 characters at most).')
    first = None
    for value in image_ids or []:
        try:
            first = Image.objects.select_related('batch').filter(pk=int(value), is_active=True).first()
        except (TypeError, ValueError):
            first = None
        if first:
            break
    if first is None:
        raise ValueError('No images were selected.')
    source = first.batch
    if Batch.objects.filter(project_id=source.project_id, is_deleted=False, name__iexact=name).exists():
        raise ValueError('This project already has a batch with this name. Choose another name.')

    with transaction.atomic():
        batch = Batch.objects.create(
            name=name, project_id=source.project_id, gdrive_link='', gdrive_id='', local_path='',
            batch_type=source.batch_type, status='ready', downloaded_by=user,
            progress_message=f'Made from images of "{source.name}"',
        )
        ClassLabel.objects.bulk_create([
            ClassLabel(batch=batch, class_id=label.class_id, name=label.name, color=label.color, count=0)
            for label in ClassLabel.objects.filter(batch=source).order_by('class_id')
        ])
        result = move_images(image_ids, batch)
        if not result['moved']:
            raise ValueError('None of the selected images could be moved.')  # also undoes the new batch
    return batch, result


def files_used_by_other_batches(batch):
    """True when images of another batch have their files in this batch's folders.

    Moved images (and added data) keep their files where the first import put them. The
    folder of a batch must not be removed while another batch still shows files from it.
    """
    folders = [os.path.join(str(settings.MEDIA_ROOT), 'batches', str(batch.id))]
    if batch.local_path:
        folders.append(batch.local_path)
    for folder in folders:
        prefix = folder.rstrip(os.sep) + os.sep
        if Image.objects.exclude(batch=batch).filter(file_path__startswith=prefix).exists():
            return True
    return False


def job_of(target, job_id):
    """The job `job_id` of the batch `target`."""
    try:
        return Batch.objects.get(pk=int(job_id), append_to=target)
    except (TypeError, ValueError, Batch.DoesNotExist):
        raise NotFound('This add-data job was not found.')


def status_of(job, payload):
    """The status of a job, in the shape of the batch download_status answer.

    `payload` is that answer for the job batch. A job is only "ready" after the merge.
    The call also does the merge when the watcher thread is gone (a server restart).
    """
    if job.status == 'ready' and not job.append_done:
        # The watcher merges a few seconds after the import. Only step in when it did not.
        if job.updated_at < timezone.now() - datetime.timedelta(seconds=15):
            merge(job.id)
            job.refresh_from_db()
            payload['progress_message'] = job.progress_message
            payload['total_images'] = job.total_images
        if not job.append_done:
            payload['status'] = 'processing'
            payload['progress_message'] = 'Adding the images to the batch...'
    payload['append_to'] = job.append_to_id
    payload['added'] = (job.processing_progress or {}).get('added')
    payload['skipped'] = (job.processing_progress or {}).get('skipped')
    return payload


def open_jobs(target):
    """Jobs of a batch that still run or that failed in the last day. For the batch page."""
    since = timezone.now() - datetime.timedelta(days=1)
    rows = Batch.objects.filter(append_to=target, append_done=False).filter(
        ~Q(status='failed') | Q(updated_at__gte=since)
    ).order_by('-id')[:5]
    return [
        {
            'id': job.id, 'name': target.name, 'status': job.status,
            'batch_type': job.batch_type, 'gdrive_link': job.gdrive_link,
            'progress_message': job.progress_message, 'error_message': job.error_message,
            'total_videos': job.total_videos, 'add_to': target.id,
        }
        for job in rows
    ]
