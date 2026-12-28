"""Numbers that help an admin plan work: export size, and how fast each annotator is.

1. Export: pick a part of the images (a percent or a size limit), and estimate the size.
2. Assign: speed, daily output and backlog of each annotator, used by the assign dialog
   and by the "speed-based" split.
"""
import os
import random
from datetime import timedelta

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone

from .models import AnnotatorStats, Batch, Image, ImageEvent, User

# ---------- Task of a batch ----------
# Classification is one key press per image (about 1-2 s), drawing boxes takes 30-60 s.
# Speed numbers are always kept per task, never added together.

TASKS = ('detection', 'classification')


def task_q(task, prefix='batch__'):
    """Filter for rows whose batch belongs to `task`. A batch with no project is detection."""
    q = Q(**{f'{prefix}project__task_type': task})
    if task == 'detection':
        q |= Q(**{f'{prefix}project__isnull': True})
    return q


def batch_tasks():
    """{batch id: task} for every batch, deleted ones too."""
    return {bid: task or 'detection' for bid, task in Batch.objects.values_list('id', 'project__task_type')}


def speed_by_task(annotator_ids=None):
    """Speed totals per annotator and task: {user id: {task: {...}}}.

    Summed from the per-batch stats rows. The overall row (no batch) is not used,
    because it adds classification and detection work together.
    """
    tasks = batch_tasks()
    rows = AnnotatorStats.objects.filter(batch__isnull=False)
    if annotator_ids is not None:
        rows = rows.filter(annotator_id__in=list(annotator_ids))
    out = {}
    for r in rows.values('annotator_id', 'batch_id', 'total_images_annotated', 'total_boxes_created',
                         'total_time_spent_seconds', 'last_annotation_at'):
        t = out.setdefault(r['annotator_id'], {}).setdefault(
            tasks.get(r['batch_id'], 'detection'), {'images': 0, 'boxes': 0, 'time': 0.0, 'last': None})
        t['images'] += r['total_images_annotated'] or 0
        t['boxes'] += r['total_boxes_created'] or 0
        t['time'] += r['total_time_spent_seconds'] or 0
        if r['last_annotation_at'] and (t['last'] is None or r['last_annotation_at'] > t['last']):
            t['last'] = r['last_annotation_at']
    return out


def performance_numbers(t):
    """The numbers the Users page shows, from one entry of speed_by_task."""
    images, boxes, time = t['images'], t['boxes'], t['time']
    return {
        'avg_seconds_per_frame': round(time / images, 1) if images else 0,
        'avg_seconds_per_box': round(time / boxes, 2) if boxes else 0,
        'avg_boxes_per_second': round(boxes / time, 2) if time else 0,
        'total_boxes_created': boxes,
        'total_time_spent_seconds': round(time, 0),
        'total_images_annotated': images,
        'last_annotation_at': t['last'].isoformat() if t['last'] else None,
    }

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
OWN_WORK_ACTIONS = ('save', 'classify')
# A new annotator with no history counts as this fast, so the split still works.
DEFAULT_SECONDS_PER_IMAGE = 30.0
# Hours of real work in a day, to turn seconds per image into images per day when a
# person has no recent work and nobody else's hours are known either.
WORK_HOURS_PER_DAY = 4


def _seconds_per_image(rows):
    time = sum(r['time'] or 0 for r in rows)
    images = sum(r['images'] or 0 for r in rows)
    if images <= 0 or time <= 0:
        return None, 0
    return time / images, images


def annotator_speeds(batch, annotator_ids=None):
    """Speed and load of each active annotator, for this batch's project.

    seconds_per_image: from the time the apps record. Taken from this project's batches
    when the person has done at least 20 images there, else from all their work on the
    same task (detection or classification).
    per_day: images the person saved or classified on this project per working day in
    the last 7 days (days with no work are not counted).
    rate_per_day: images a day used to plan (per_day, else speed over a working day).
    backlog: images of this batch assigned to them and not done yet.
    """
    # Everyone is measured, so the team's working hours are known even when only some
    # people are asked for. The list is cut down at the end.
    users = list(User.objects.filter(role='data_annotator', is_active=True).order_by('username'))
    ids = [u.id for u in users]

    stats = AnnotatorStats.objects.filter(annotator_id__in=ids)
    project_rows = {}
    for r in (stats.filter(batch__project_id=batch.project_id)
              .values('annotator_id')
              .annotate(time=Sum('total_time_spent_seconds'), images=Sum('total_images_annotated'))):
        project_rows[r['annotator_id']] = r
    task = batch.task_type
    overall_rows = {uid: by_task[task] for uid, by_task in speed_by_task(ids).items() if task in by_task}

    # Output per day from the person's own changes (saves and class picks) on this
    # project. Not from Image.annotated_by: bulk actions and imports set that too, which
    # gave 50,000 a week. Not from other projects: one key press per image on a
    # classification batch says nothing about drawing boxes here.
    since = timezone.now() - timedelta(days=RECENT_DAYS)
    recent = {}
    for r in (ImageEvent.objects.filter(user_id__in=ids, created_at__gte=since, outcome='applied',
                                        action__in=OWN_WORK_ACTIONS,
                                        image__batch__project_id=batch.project_id)
              .annotate(day=TruncDate('created_at'))
              .values('user_id', 'day')
              .annotate(n=Count('image_id', distinct=True))):
        done, days = recent.get(r['user_id'], (0, 0))
        recent[r['user_id']] = (done + r['n'], days + 1)

    # Only this batch: the split plans this batch's finish, other batches do not count.
    backlog = dict(
        Image.objects.filter(batch=batch, assigned_to_id__in=ids, is_active=True)
        .exclude(status__in=Image.DONE_STATUSES)
        .values_list('assigned_to_id').annotate(n=Count('id')))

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
        per_day = round(done_7d / days_7d) if days_7d else None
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
            'per_day': per_day,
            'backlog': backlog.get(u.id, 0),
            'last_active': last.isoformat() if last else None,
        })

    # Images a day used for planning: what they really did lately. Without recent work,
    # their speed over the team's usual hours of work a day (the median of the people
    # who have both numbers), else the default.
    hours = sorted(s['per_day'] * s['seconds_per_image'] / 3600
                   for s in out if s['per_day'] and s['seconds_per_image'])
    team_hours = hours[len(hours) // 2] if hours else WORK_HOURS_PER_DAY
    for s in out:
        if s['per_day']:
            s['rate_per_day'], s['rate_source'] = s['per_day'], 'recent'
        else:
            s['rate_per_day'] = round(team_hours * 3600 / (s['seconds_per_image'] or DEFAULT_SECONDS_PER_IMAGE), 1)
            s['rate_source'] = 'speed' if s['seconds_per_image'] else 'default'
    if annotator_ids is not None:
        wanted = set(annotator_ids)
        out = [s for s in out if s['id'] in wanted]
    return out


def plan_fastest_finish(speeds, total):
    """Split `total` new images so everyone finishes this batch as close together as possible.

    Each person needs (pending + new) / rate days. We find the finish day T where the
    new images that fit (rate * T - pending, at least 0) add up to `total`, then give
    the rounding rest one by one to whoever would finish earliest with one more.
    Returns {annotator id: count}. The assign dialog does the same for its preview.
    """
    people = [(s['id'], max(s['rate_per_day'], 0.1), s['backlog']) for s in speeds]
    if not people or total <= 0:
        return {pid: 0 for pid, _, _ in people}
    lo, hi = 0.0, max(p + total for _, _, p in people) / min(r for _, r, _ in people)
    for _ in range(100):
        mid = (lo + hi) / 2
        if sum(max(0.0, r * mid - p) for _, r, p in people) >= total:
            hi = mid
        else:
            lo = mid
    # Rounding down keeps the sum at or below total. Hand out the rest.
    counts = {pid: int(max(0.0, r * hi - p)) for pid, r, p in people}
    rates = {pid: (r, p) for pid, r, p in people}
    for _ in range(max(0, total - sum(counts.values()))):
        pid = min(counts, key=lambda k: (rates[k][1] + counts[k] + 1) / rates[k][0])
        counts[pid] += 1
    return counts
