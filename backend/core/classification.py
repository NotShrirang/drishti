"""Classification task: one class per image, no boxes.

A project has a task type. In a classification project the class of an image is stored in
Image.class_label. The calls are in views.py (ImageViewSet.classify and bulk_classify).
This file holds the logic they share.
"""
from django.db.models import Count, F
from django.utils import timezone

from .models import AnnotatorStats, Batch, ClassLabel, Image, User

# Folder name for images with no class, in exports.
NO_CLASS_FOLDER = '_no_class'


def status_after_classify(old_status, has_class):
    """The image status after its class was set (or cleared).

    Verified and skipped images keep their status. Setting a class makes the image
    "annotated". Clearing the class of an annotated image makes it "not started" again.
    """
    if old_status in ('verified', 'skipped'):
        return old_status
    if has_class:
        return 'annotated'
    return 'inferred' if old_status == 'annotated' else old_status


def _add_time(annotator, batch, seconds, now):
    """Add one image and its time to the annotator's speed numbers (batch=None is the overall row)."""
    stats, _ = AnnotatorStats.objects.get_or_create(
        annotator=annotator, batch=batch,
        defaults={'total_images_annotated': 0, 'total_boxes_created': 0, 'total_time_spent_seconds': 0},
    )
    AnnotatorStats.objects.filter(pk=stats.pk).update(
        total_images_annotated=F('total_images_annotated') + 1,
        total_time_spent_seconds=F('total_time_spent_seconds') + seconds,
        last_annotation_at=now,
    )
    stats.refresh_from_db()
    if stats.total_images_annotated > 0:
        AnnotatorStats.objects.filter(pk=stats.pk).update(
            avg_seconds_per_frame=stats.total_time_spent_seconds / stats.total_images_annotated
        )


def set_image_class(image, class_label, user, time_spent_seconds=0.0):
    """Set (or clear, with class_label=None) the class of one image.

    Call it inside a transaction with the image row locked. It updates the status, who
    annotated it, the annotator's speed numbers and the done counters of the batch.
    """
    now = timezone.now()
    old_status = image.status
    new_status = status_after_classify(old_status, class_label is not None)

    image.class_label = class_label
    image.status = new_status
    fields = ['class_label', 'status', 'updated_at']
    if new_status == 'annotated' and old_status != 'annotated':
        image.annotated_by = user
        image.annotated_at = now
        fields += ['annotated_by', 'annotated_at']

    record_time = class_label is not None and not image.stats_recorded and time_spent_seconds > 0
    if record_time:
        image.stats_recorded = True
        fields.append('stats_recorded')
    image.save(update_fields=fields)

    if class_label is not None and old_status in ('inferred', 'being_annotated'):
        User.objects.filter(pk=user.pk).update(total_annotations=F('total_annotations') + 1)
    if record_time:
        _add_time(user, image.batch, time_spent_seconds, now)
        _add_time(user, None, time_spent_seconds, now)

    delta_done = int(new_status in Image.DONE_STATUSES) - int(old_status in Image.DONE_STATUSES)
    if delta_done:
        Batch.objects.filter(pk=image.batch_id).update(annotated_images=F('annotated_images') + delta_done)
    return image


def class_distribution(batch, images):
    """How many of the given images have each class. Same shape as the detection numbers."""
    counts = {
        row['class_label_id']: row['n']
        for row in images.exclude(class_label__isnull=True).values('class_label_id').annotate(n=Count('id')).order_by()
    }
    return [
        {
            'class_id': label.class_id,
            'class_name': label.name,
            'color': label.color,
            'instance_count': counts.get(label.id, 0),
            'image_count': counts.get(label.id, 0),
        }
        for label in batch.class_labels.all()
    ]


def safe_folder_name(name):
    """A class name that is safe as a folder name in an export."""
    cleaned = ''.join(c if c.isalnum() or c in ' ._-+' else '_' for c in (name or '')).strip(' .')
    return cleaned or NO_CLASS_FOLDER


COLORS = ['#DC143C', '#00CED1', '#4169E1', '#FFD700', '#DA70D6', '#00FA9A', '#FF8C00', '#9370DB',
          '#FF1493', '#32CD32', '#1E90FF', '#FF4500', '#FF69B4', '#00FF7F', '#8A2BE2']


def labels_from_folders(batch, provided_labels=None):
    """Finish an uploaded classification batch: make its classes, and read classes from folders.

    1. The classes the admin typed in the upload form are created (the box import only
       creates classes that it finds in label files, and there are none here).
    2. If the images sit in two or more folders, each folder name is a class and its images
       get that class, as a first draft with the status "not started". One folder only is
       taken as a plain wrapper folder, not as a class.
    """
    from pathlib import Path

    by_name = {label.name: label for label in ClassLabel.objects.filter(batch=batch)}
    used_ids = {label.class_id for label in by_name.values()}

    def make(name, class_id=None, color=None):
        if class_id is None or class_id in used_ids:
            class_id = max(used_ids, default=-1) + 1
        used_ids.add(class_id)
        label = ClassLabel.objects.create(
            batch=batch, class_id=class_id, name=name[:100], color=color or COLORS[class_id % len(COLORS)]
        )
        by_name[label.name] = label
        return label

    for info in provided_labels or []:
        name = str(info.get('name') or '').strip()
        if name and name not in by_name:
            make(name, info.get('class_id'), info.get('color'))

    top = Path(batch.local_path) if batch.local_path else None
    folder_of = {}
    for image_id, file_path in Image.objects.filter(batch=batch).values_list('id', 'file_path'):
        parent = Path(file_path).parent if file_path else None
        if parent is not None and parent != top:
            folder_of[image_id] = parent.name
    names = sorted(set(folder_of.values()))
    if len(names) < 2:
        return 0

    for name in names:
        label = by_name.get(name[:100]) or make(name)
        ids = [image_id for image_id, folder in folder_of.items() if folder == name]
        Image.objects.filter(id__in=ids).update(class_label=label)
    return len(folder_of)
