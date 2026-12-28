"""Home screen numbers for the mobile app: what happened today, the last 14 days, and what
needs someone's attention. One small request, so the home screen opens fast.

GET /api/dashboard/?tz=330

tz is the phone's offset from UTC in minutes. Days are counted in the phone's time, so
"today" means the user's today and not the server's (the server runs in UTC).

Admins (super_admin, ml_engineer, data_admin) get numbers for the whole team.
Annotators get numbers for their own work only.
"""
import datetime as dt

from django.db.models import Count, Max, Min, Q
from django.db.models.functions import ExtractHour, TruncDate
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import Annotation, Batch, Image, TrainingRun, User
from .workload import batch_tasks

ADMIN_ROLES = {'super_admin', 'ml_engineer', 'data_admin'}
BUSY = ['pending', 'downloading', 'extracting', 'splitting_frames', 'inferencing', 'processing']
DAYS = 14


def _tz(request):
    try:
        minutes = int(request.query_params.get('tz', '0'))
    except ValueError:
        minutes = 0
    minutes = max(-14 * 60, min(14 * 60, minutes))
    return dt.timezone(dt.timedelta(minutes=minutes))


def _per_day(qs, field, tz, first_day, days):
    """Count rows per local day of `field`, as a list of `days` numbers, oldest first."""
    rows = (
        qs.filter(**{f'{field}__gte': dt.datetime.combine(first_day, dt.time(), tz)})
        .annotate(day=TruncDate(field, tzinfo=tz))
        .values('day')
        .annotate(n=Count('id'))
    )
    by_day = {r['day']: r['n'] for r in rows}
    return [by_day.get(first_day + dt.timedelta(days=i), 0) for i in range(days)]


def _name(first, last, username):
    full = f'{first or ""} {last or ""}'.strip()
    return full or username or 'Unknown'


@api_view(['GET'])
def dashboard(request):
    user = request.user
    if not user.is_authenticated:
        return Response({'error': 'Authentication required'}, status=401)
    tz = _tz(request)
    now = timezone.now()
    today = now.astimezone(tz).date()
    first_day = today - dt.timedelta(days=DAYS - 1)
    today_start = dt.datetime.combine(today, dt.time(), tz)

    images = Image.objects.filter(is_active=True, batch__is_deleted=False)
    out = {'days': [(first_day + dt.timedelta(days=i)).isoformat() for i in range(DAYS)]}

    if getattr(user, 'role', None) in ADMIN_ROLES:
        out['scope'] = 'team'
        # Only the work of people. Imported data arrives as annotated or verified with no
        # person on it, and would show as a day with 80,000 images.
        out['annotated_per_day'] = _per_day(images.filter(annotated_by__isnull=False), 'annotated_at', tz, first_day, DAYS)
        out['verified_per_day'] = _per_day(images.filter(verified_by__isnull=False), 'verified_at', tz, first_day, DAYS)
        # Boxes people drew. Boxes from the model have no created_by.
        out['boxes_today'] = Annotation.objects.filter(created_at__gte=today_start, created_by__isnull=False).count()

        # Where every image is right now.
        out['pipeline'] = images.aggregate(
            unassigned=Count('id', filter=Q(status='inferred', assigned_to__isnull=True)),
            assigned=Count('id', filter=Q(status='inferred', assigned_to__isnull=False)),
            in_progress=Count('id', filter=Q(status='being_annotated')),
            review=Count('id', filter=Q(status='annotated')),
            verified=Count('id', filter=Q(status='verified')),
        )
        out['flagged'] = images.filter(verification_status='flagged').count()

        live = Batch.objects.filter(is_deleted=False)
        out['busy_batches'] = list(live.filter(status__in=BUSY).order_by('-created_at').values('id', 'name', 'status')[:5])
        out['failed_batches'] = list(live.filter(status='failed').order_by('-updated_at').values('id', 'name')[:5])

        # Who did the most today, and who worked in the last 15 minutes.
        top = (
            images.filter(annotated_at__gte=today_start, annotated_by__isnull=False)
            .values('annotated_by', 'annotated_by__first_name', 'annotated_by__last_name', 'annotated_by__username')
            .annotate(n=Count('id'))
            .order_by('-n')[:5]
        )
        out['team_today'] = [
            {'id': r['annotated_by'], 'name': _name(r['annotated_by__first_name'], r['annotated_by__last_name'], r['annotated_by__username']), 'images': r['n']}
            for r in top
        ]
        out['active_now'] = (
            images.filter(annotated_at__gte=now - dt.timedelta(minutes=15)).values('annotated_by').distinct().count()
        )
    else:
        out['scope'] = 'me'
        mine = images.filter(annotated_by=user)
        out['annotated_per_day'] = _per_day(mine, 'annotated_at', tz, first_day, DAYS)
        out['boxes_today'] = Annotation.objects.filter(created_by=user, created_at__gte=today_start).count()
        out['flagged'] = images.filter(verification_status='flagged').filter(Q(assigned_to=user) | Q(annotated_by=user)).count()

        # Days in a row with at least one image done. Today does not break the streak
        # until it is over, so a streak that ended yesterday still counts.
        days = _per_day(mine, 'annotated_at', tz, today - dt.timedelta(days=89), 90)
        streak, i = 0, len(days) - 1
        if days[i] == 0:
            i -= 1
        while i >= 0 and days[i] > 0:
            streak += 1
            i -= 1
        out['streak'] = streak
        out['best_day'] = max(days)

    # The web dashboard asks for more. The mobile home screen does not, and stays small.
    if request.query_params.get('detail') == 'web':
        if out['scope'] == 'team':
            out.update(_team_detail(user, tz, now, today_start, first_day))
        else:
            out['hours_today'] = _hours_today(images.filter(annotated_by=user), tz, today_start).get(user.id, {}).get('hours', {})

    return Response(out)


def _hours_today(qs, tz, today_start):
    """Images done today per person and local hour: {user id: {'hours': {hour: n}, 'last': time}}."""
    rows = (
        qs.filter(annotated_at__gte=today_start, annotated_by__isnull=False)
        .annotate(hour=ExtractHour('annotated_at', tzinfo=tz))
        .values('annotated_by', 'hour')
        .annotate(n=Count('id'), last=Max('annotated_at'))
    )
    people = {}
    for r in rows:
        person = people.setdefault(r['annotated_by'], {'hours': {}, 'last': None})
        person['hours'][r['hour']] = r['n']
        if person['last'] is None or r['last'] > person['last']:
            person['last'] = r['last']
    return people


def _task_pace(week, left, today):
    """Usual speed and pace of one person, kept per task.

    week: {task: {day: [images that day, images by this time of day]}} for last week.
    left: {task: images assigned and not done}. today: {task: images done today}.

    per_day_by_task: images on a normal day of that task (average of the days worked on it).
    days_left: days the work left lasts, each task at its own speed. None when a task
    with work left has no speed yet.
    today_part / usual_part: today's work and the usual work by this time, as a part of
    a normal day. 1000 classifications and 20 detections can then be compared.
    per_day / usual_by_now: for the older apps. per_day is chosen so that
    left / per_day gives days_left.
    """
    per_day = {}
    for task, days in week.items():
        worked = [d[0] for d in days.values() if d[0] > 0]
        if worked:
            per_day[task] = sum(worked) / len(worked)

    total_left = sum(left.values())
    days_left = None
    if total_left == 0:
        days_left = 0.0
    elif all(per_day.get(task) for task, n in left.items() if n):
        days_left = sum(n / per_day[task] for task, n in left.items() if n)

    today_part = sum(n / per_day[task] for task, n in today.items() if per_day.get(task))
    day_parts = {}
    for task, days in week.items():
        if per_day.get(task):
            for day, (_, by_now) in days.items():
                day_parts[day] = day_parts.get(day, 0.0) + by_now / per_day[task]
    usual_part = sum(day_parts.values()) / len(day_parts) if day_parts else 0.0

    if days_left and total_left:
        old_per_day = total_left / days_left
    else:
        main = max(per_day, key=lambda t: sum(d[0] for d in week[t].values()), default=None)
        old_per_day = per_day.get(main, 0)
    by_now = [d[1] for days in week.values() for d in days.values()]
    return {
        'per_day_by_task': {task: round(n) for task, n in per_day.items()},
        'left_by_task': left,
        'today_by_task': today,
        'days_left': round(days_left, 2) if days_left is not None else None,
        'today_part': round(today_part, 3),
        'usual_part': round(usual_part, 3),
        'per_day': round(old_per_day),
        'usual_by_now': round(sum(by_now) / len(day_parts)) if day_parts else 0,
    }


def _team_detail(user, tz, now, today_start, first_day):
    """What a lead needs to run the day: who works, who runs out of work, what waits."""
    live_batches = {
        b['id']: b for b in Batch.objects.filter(is_deleted=False)
        .values('id', 'name', 'project_id', 'project__name')
    }
    images = Image.objects.filter(is_active=True, batch_id__in=list(live_batches))
    all_images = Image.objects.filter(is_active=True)  # no join: deleted batches drop out below

    # ---- people
    hours = _hours_today(all_images, tz, today_start)
    week_start = today_start - dt.timedelta(days=7)
    # Classification (one key per image) is many times faster than drawing boxes, so
    # every speed below is kept per task and never added across tasks.
    task_of = batch_tasks()
    per_hour = (
        all_images.filter(annotated_at__gte=week_start, annotated_at__lt=today_start, annotated_by__isnull=False)
        .annotate(day=TruncDate('annotated_at', tzinfo=tz), hour=ExtractHour('annotated_at', tzinfo=tz))
        .values('annotated_by', 'batch_id', 'day', 'hour').annotate(n=Count('id'))
    )
    # Per person, task and day of last week: the images of the whole day, and the images
    # done before the time of day it is now. The second number says how far a person usually is.
    local_now = now.astimezone(tz)
    week = {}
    for r in per_hour:
        task = task_of.get(r['batch_id'], 'detection')
        day = week.setdefault(r['annotated_by'], {}).setdefault(task, {}).setdefault(r['day'], [0, 0.0])
        day[0] += r['n']
        if r['hour'] < local_now.hour:
            day[1] += r['n']
        elif r['hour'] == local_now.hour:
            day[1] += r['n'] * local_now.minute / 60
    left, left_task = {}, {}
    for r in (all_images.filter(assigned_to__isnull=False, status__in=['inferred', 'being_annotated'])
              .values('assigned_to', 'batch_id', 'status').annotate(n=Count('id'))):
        person = left.setdefault(r['assigned_to'], {})
        person[r['status']] = person.get(r['status'], 0) + r['n']
        tasks = left_task.setdefault(r['assigned_to'], {})
        task = task_of.get(r['batch_id'], 'detection')
        tasks[task] = tasks.get(task, 0) + r['n']
    today_task = {}
    for r in (all_images.filter(annotated_at__gte=today_start, annotated_by__isnull=False)
              .values('annotated_by', 'batch_id').annotate(n=Count('id'))):
        tasks = today_task.setdefault(r['annotated_by'], {})
        task = task_of.get(r['batch_id'], 'detection')
        tasks[task] = tasks.get(task, 0) + r['n']
    flagged = {
        r['assigned_to']: r['n'] for r in
        all_images.filter(verification_status='flagged').values('assigned_to').annotate(n=Count('id'))
    }
    verified = {}
    for r in (all_images.filter(verified_at__gte=today_start, verified_by__isnull=False)
              .annotate(hour=ExtractHour('verified_at', tzinfo=tz))
              .values('verified_by', 'hour').annotate(n=Count('id'), last=Max('verified_at'))):
        person = verified.setdefault(r['verified_by'], {'n': 0, 'last': r['last'], 'hours': {}})
        person['n'] += r['n']
        person['hours'][r['hour']] = r['n']
        person['last'] = max(person['last'], r['last'])
    # Images the team verified per day last week, to say how long the review queue takes.
    review_days = [
        r['n'] for r in
        all_images.filter(verified_at__gte=week_start, verified_at__lt=today_start, verified_by__isnull=False)
        .annotate(day=TruncDate('verified_at', tzinfo=tz)).values('day').annotate(n=Count('id'))
    ]

    ids = (set(hours) | set(left) | set(verified) | set(flagged)) - {None}
    users = {u['id']: u for u in User.objects.filter(id__in=ids).values('id', 'first_name', 'last_name', 'username', 'role')}
    annotators, reviewers = [], []
    for uid, u in users.items():
        name = _name(u['first_name'], u['last_name'], u['username'])
        if uid in hours or uid in left or uid in flagged:
            pace = _task_pace(week.get(uid, {}), left_task.get(uid, {}), today_task.get(uid, {}))
            annotators.append({
                'id': uid, 'name': name,
                'hours': hours.get(uid, {}).get('hours', {}),
                'today': sum(hours.get(uid, {}).get('hours', {}).values()),
                'last': hours.get(uid, {}).get('last'),
                'not_started': left.get(uid, {}).get('inferred', 0),
                'in_progress': left.get(uid, {}).get('being_annotated', 0),
                'flagged': flagged.get(uid, 0),
                **pace,
            })
        if uid in verified:
            reviewers.append({'id': uid, 'name': name, 'today': verified[uid]['n'], 'last': verified[uid]['last'],
                              'hours': verified[uid]['hours']})
    annotators.sort(key=lambda a: (-a['today'], a['name'].lower()))
    reviewers.sort(key=lambda a: -a['today'])

    # ---- work per project
    counts = {}
    for r in all_images.values('batch_id', 'status').annotate(n=Count('batch_id')):
        if r['batch_id'] in live_batches:
            counts.setdefault(r['batch_id'], {})[r['status']] = r['n']
    unassigned = {
        r['batch_id']: r['n'] for r in
        all_images.filter(status='inferred', assigned_to__isnull=True).values('batch_id').annotate(n=Count('id'))
    }
    oldest = {
        r['batch_id']: r['oldest'] for r in
        all_images.filter(status='annotated').values('batch_id').annotate(oldest=Min('annotated_at'))
    }
    projects, closed = {}, {'projects': set(), 'batches': 0, 'images': 0}
    for bid, b in live_batches.items():
        c = counts.get(bid, {})
        row = {
            'id': bid, 'name': b['name'],
            'unassigned': unassigned.get(bid, 0),
            'assigned': c.get('inferred', 0) - unassigned.get(bid, 0),
            'in_progress': c.get('being_annotated', 0),
            'review': c.get('annotated', 0),
            'verified': c.get('verified', 0),
            'skipped': c.get('skipped', 0),
            'review_oldest': oldest.get(bid),
        }
        row['total'] = sum(c.values())
        if not (row['unassigned'] or row['assigned'] or row['in_progress'] or row['review']):
            closed['projects'].add(b['project_id'])
            closed['batches'] += 1
            closed['images'] += row['total']
            continue
        key = b['project_id'] or 0
        project = projects.setdefault(key, {
            'id': b['project_id'], 'name': b['project__name'] or 'No project', 'batches': [],
            'unassigned': 0, 'assigned': 0, 'in_progress': 0, 'review': 0, 'verified': 0, 'skipped': 0, 'total': 0})
        project['batches'].append(row)
        for k in ('unassigned', 'assigned', 'in_progress', 'review', 'verified', 'skipped', 'total'):
            project[k] += row[k]
    open_projects = sorted(projects.values(), key=lambda p: -(p['unassigned'] + p['assigned'] + p['in_progress'] + p['review']))
    for p in open_projects:
        p['batches'].sort(key=lambda b: -(b['unassigned'] + b['assigned'] + b['in_progress'] + b['review']))
    open_ids = {p['id'] for p in open_projects}

    detail = {
        'annotators': annotators,
        'reviewers': reviewers,
        'verified_usual_day': round(sum(review_days) / len(review_days)) if review_days else 0,
        'projects': open_projects,
        'done': {'projects': len(closed['projects'] - open_ids), 'batches': closed['batches'], 'images': closed['images']},
    }

    # ---- training, for the people who can open the Training page
    if getattr(user, 'role', None) in ('super_admin', 'ml_engineer'):
        runs = (TrainingRun.objects.filter(
            Q(status__in=['queued', 'running', 'stopping'])
            | Q(status='failed', finished_at__gte=now - dt.timedelta(hours=24)))
            .select_related('job').order_by('-id')[:5])
        detail['training'] = [
            {'id': r.id, 'number': r.number, 'job': r.job.name, 'status': r.status,
             'epoch': r.epoch, 'epochs': r.epochs, 'error': (r.error_message or '')[:200]}
            for r in runs
            # A failed run is old news when the same job was started again after it.
            if r.status != 'failed' or not TrainingRun.objects.filter(job_id=r.job_id, id__gt=r.id).exists()
        ]
    return detail
