"""Planned server downtime, so the apps can warn users and get ready to work offline.

    GET    /api/downtime/        the active downtime, or null. Any signed-in user.
    POST   /api/downtime/        plan one. super_admin and ml_engineer only.
    DELETE /api/downtime/<id>/   cancel one. super_admin and ml_engineer only.

For deploys, the command line is easier:  python manage.py downtime schedule --in 5 ...

The answer gives "starts_in" and "ends_in" in seconds, counted by the server. The apps use
these and not the dates, so a PC or phone with a wrong clock still shows the right time.
"""
import datetime as dt

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import ScheduledDowntime

PLANNER_ROLES = {'super_admin', 'ml_engineer'}
MAX_MINUTES = 24 * 60


def downtime_json(row, now=None):
    now = now or timezone.now()
    return {
        'id': row.id,
        'starts_at': row.starts_at.isoformat(),
        'ends_at': row.ends_at.isoformat(),
        'starts_in': round((row.starts_at - now).total_seconds()),
        'ends_in': round((row.ends_at - now).total_seconds()),
        'expected_minutes': row.expected_minutes,
        'notes': row.notes,
    }


def plan_downtime(in_minutes=None, starts_at=None, expected_minutes=5, notes='', user=None):
    """Create a row. Raises ValueError with a message for the user when the input is bad."""
    now = timezone.now()
    if starts_at is None:
        if in_minutes is None:
            raise ValueError('Give "in_minutes" or "starts_at".')
        try:
            in_minutes = float(in_minutes)
        except (TypeError, ValueError):
            raise ValueError('"in_minutes" must be a number.')
        if not 0 <= in_minutes <= MAX_MINUTES:
            raise ValueError(f'"in_minutes" must be between 0 and {MAX_MINUTES}.')
        starts_at = now + dt.timedelta(minutes=in_minutes)
    elif starts_at < now - dt.timedelta(minutes=1):
        raise ValueError('"starts_at" is in the past.')
    try:
        expected_minutes = int(expected_minutes)
    except (TypeError, ValueError):
        raise ValueError('"expected_minutes" must be a whole number.')
    if not 1 <= expected_minutes <= MAX_MINUTES:
        raise ValueError(f'"expected_minutes" must be between 1 and {MAX_MINUTES}.')
    return ScheduledDowntime.objects.create(
        starts_at=starts_at,
        expected_minutes=expected_minutes,
        notes=(notes or '').strip(),
        created_by=user if getattr(user, 'pk', None) else None,
    )


@api_view(['GET', 'POST'])
def downtime(request):
    now = timezone.now()
    if request.method == 'GET':
        row = ScheduledDowntime.current(now)
        response = Response({
            'server_time': now.isoformat(),
            'downtime': downtime_json(row, now) if row else None,
        })
        response['Cache-Control'] = 'no-store'
        return response

    if getattr(request.user, 'role', None) not in PLANNER_ROLES:
        return Response({'error': 'Only super admins and ML engineers can plan a downtime.'}, status=403)
    starts_at = None
    if request.data.get('starts_at'):
        starts_at = parse_datetime(str(request.data['starts_at']))
        if starts_at is None:
            return Response({'error': '"starts_at" is not a date and time, for example 2026-12-10T14:30:00Z.'}, status=400)
        if timezone.is_naive(starts_at):
            starts_at = timezone.make_aware(starts_at, dt.timezone.utc)
    try:
        row = plan_downtime(
            in_minutes=request.data.get('in_minutes'),
            starts_at=starts_at,
            expected_minutes=request.data.get('expected_minutes', 5),
            notes=request.data.get('notes', ''),
            user=request.user,
        )
    except ValueError as e:
        return Response({'error': str(e)}, status=400)
    return Response({'server_time': now.isoformat(), 'downtime': downtime_json(row, now)}, status=201)


@api_view(['DELETE'])
def downtime_cancel(request, pk):
    if getattr(request.user, 'role', None) not in PLANNER_ROLES:
        return Response({'error': 'Only super admins and ML engineers can cancel a downtime.'}, status=403)
    changed = ScheduledDowntime.objects.filter(pk=pk, cancelled=False, ended_at__isnull=True).update(cancelled=True)
    if not changed:
        return Response({'error': 'No active downtime with this id.'}, status=404)
    return Response(status=204)
