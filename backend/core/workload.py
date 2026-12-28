"""Numbers that help an admin plan work: export size, and how fast each annotator is.

1. Export: pick a part of the images (a percent or a size limit), and estimate the size.
2. Assign: speed, daily output and backlog of each annotator, used by the assign dialog
   and by the "speed-based" split.
"""
import os
import random
from datetime import timedelta

from django.db.models import Count, Max, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone

from .models import AnnotatorStats, Image, User

# ---------- Export ----------

PICKS = ('spread', 'random', 'first')
SIZE_SAMPLE = 300


def pick_subset(ids, count, pick='spread'):
    """Keep `count` of `ids` (already in export order).

    spread: evenly over the whole list, so video frames cover the whole drive.
    random: a random choice, kept in export order.
    first: the first `count`.
    """
    total = len(ids)
    if count is None or count >= total:
        return list(ids)
    count = max(0, int(count))
    if count == 0:
        return []
    if pick == 'first':
        return list(ids[:count])
    if pick == 'random':
        keep = sorted(random.sample(range(total), count))
        return [ids[i] for i in keep]
    step = total / count
    return [ids[int(i * step)] for i in range(count)]


def estimate_bytes(file_paths):
    """Average file size in bytes from a sample of local files. None when no file is readable."""
    paths = list(file_paths)
    if not paths:
        return None
    if len(paths) > SIZE_SAMPLE:
        step = len(paths) / SIZE_SAMPLE
        paths = [paths[int(i * step)] for i in range(SIZE_SAMPLE)]
    sizes = []
    for path in paths:
        try:
            if path and os.path.isfile(path):
                sizes.append(os.path.getsize(path))
        except OSError:
            continue
    if not sizes:
        return None
    return sum(sizes) / len(sizes)


# ---------- Annotator speed ----------

RECENT_DAYS = 7
# A new annotator with no history counts as this fast, so the split still works.
DEFAULT_SECONDS_PER_IMAGE = 30.0


def _seconds_per_image(rows):
    time = sum(r['time'] or 0 for r in rows)
    images = sum(r['images'] or 0 for r in rows)
    if images <= 0 or time <= 0:
        return None, 0
    return time / images, images


def annotator_speeds(batch, annotator_ids=None):
    """Speed and load of each active annotator, for this batch's project.

    seconds_per_image: from the time the apps record. Taken from this project's batches
    when the person has done at least 20 images there, else from all their work.
    per_day: images marked done per working day in the last 7 days (days with no work
    are not counted).
    backlog: images assigned to them and not done yet, in all batches.
    """
    users = User.objects.filter(role='data_annotator', is_active=True)
    if annotator_ids is not None:
        users = users.filter(id__in=annotator_ids)
    users = list(users.order_by('username'))
    ids = [u.id for u in users]

    stats = AnnotatorStats.objects.filter(annotator_id__in=ids)
    project_rows = {}
    for r in (stats.filter(batch__project_id=batch.project_id)
              .values('annotator_id')
              .annotate(time=Sum('total_time_spent_seconds'), images=Sum('total_images_annotated'))):
        project_rows[r['annotator_id']] = r
    overall_rows = {}
    for r in (stats.filter(batch__isnull=True)
              .values('annotator_id')
              .annotate(time=Sum('total_time_spent_seconds'), images=Sum('total_images_annotated'),
                        last=Max('last_annotation_at'))):
        overall_rows[r['annotator_id']] = r

    since = timezone.now() - timedelta(days=RECENT_DAYS)
    recent = {}
    for r in (Image.objects.filter(annotated_by_id__in=ids, annotated_at__gte=since, is_active=True)
              .annotate(day=TruncDate('annotated_at'))
              .values('annotated_by_id', 'day')
              .annotate(n=Count('id'))):
        done, days = recent.get(r['annotated_by_id'], (0, 0))
        recent[r['annotated_by_id']] = (done + r['n'], days + 1)

    pending = Image.objects.filter(assigned_to_id__in=ids, is_active=True).exclude(
        status__in=Image.DONE_STATUSES)
    backlog = dict(pending.values_list('assigned_to_id').annotate(n=Count('id')))
    backlog_here = dict(pending.filter(batch=batch).values_list('assigned_to_id').annotate(n=Count('id')))

    out = []
    for u in users:
        spi, source = None, 'none'
        project_spi, project_images = _seconds_per_image([project_rows[u.id]] if u.id in project_rows else [])
        if project_spi and project_images >= 20:
            spi, source = project_spi, 'project'
        else:
            overall_spi, _ = _seconds_per_image([overall_rows[u.id]] if u.id in overall_rows else [])
            if overall_spi:
                spi, source = overall_spi, 'overall'
        done_7d, days_7d = recent.get(u.id, (0, 0))
        last = overall_rows.get(u.id, {}).get('last')
        out.append({
            'id': u.id,
            'username': u.username,
            'name': u.first_name or u.username,
            'seconds_per_image': round(spi, 1) if spi else None,
            'speed_source': source,
            'images_per_hour': round(3600 / spi, 1) if spi else None,
            'done_7d': done_7d,
            'active_days_7d': days_7d,
            'per_day': round(done_7d / days_7d) if days_7d else None,
            'backlog': backlog.get(u.id, 0),
            'backlog_this_batch': backlog_here.get(u.id, 0),
            'last_active': last.isoformat() if last else None,
        })
    return out


def speed_weights(speeds):
    """Images per hour for each annotator id, for the speed-based split."""
    return {
        s['id']: (3600 / s['seconds_per_image']) if s['seconds_per_image'] else 3600 / DEFAULT_SECONDS_PER_IMAGE
        for s in speeds
    }
