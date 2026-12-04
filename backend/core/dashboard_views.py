"""Home screen numbers for the mobile app: what happened today, the last 14 days, and what
needs someone's attention. One small request, so the home screen opens fast.

GET /api/dashboard/?tz=330

tz is the phone's offset from UTC in minutes. Days are counted in the phone's time, so
"today" means the user's today and not the server's (the server runs in UTC).

Admins (super_admin, ml_engineer, data_admin) get numbers for the whole team.
Annotators get numbers for their own work only.
"""
import datetime as dt

from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import Annotation, Batch, Image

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
        out['annotated_per_day'] = _per_day(images, 'annotated_at', tz, first_day, DAYS)
        out['verified_per_day'] = _per_day(images, 'verified_at', tz, first_day, DAYS)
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

    return Response(out)
