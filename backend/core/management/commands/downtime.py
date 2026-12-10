"""Plan, end, cancel or show a server downtime. Use it around a deploy.

    python manage.py downtime schedule --in 5 --minutes 5 --notes "Faster image loading"
    python manage.py downtime show
    python manage.py downtime end        the server is back, stop showing the note
    python manage.py downtime cancel     the deploy is called off

The usual deploy:
    1. downtime schedule --in 5 ...   The apps see it within a minute. They tell the users and
                                      save images for offline work.
    2. Wait until the start time, then deploy.
    3. downtime end                   Without this, the note stays until the planned end.

For --notes, write one point per line. In a shell: --notes $'First point\nSecond point'
"""
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from core.downtime_views import downtime_json, plan_downtime
from core.models import ScheduledDowntime


class Command(BaseCommand):
    help = 'Plan, end, cancel or show a server downtime.'

    def add_arguments(self, parser):
        parser.add_argument('action', choices=['schedule', 'show', 'end', 'cancel'])
        parser.add_argument('--in', dest='in_minutes', type=float, default=5,
                            help='schedule: minutes from now until the server stops (default 5)')
        parser.add_argument('--minutes', type=int, default=5,
                            help='schedule: how long the stop should take (default 5)')
        parser.add_argument('--notes', default='',
                            help='schedule: what is new in this deploy. Shown to users.')

    def handle(self, *args, action, in_minutes, minutes, notes, **options):
        now = timezone.now()
        row = ScheduledDowntime.current(now)

        if action == 'schedule':
            if row:
                raise CommandError(f'A downtime is already active: {self.describe(row, now)}\n'
                                   'Run "downtime cancel" or "downtime end" first.')
            try:
                row = plan_downtime(in_minutes=in_minutes, expected_minutes=minutes, notes=notes)
            except ValueError as e:
                raise CommandError(str(e))
            self.stdout.write(self.style.SUCCESS(f'Planned: {self.describe(row, now)}'))
            return

        if not row:
            self.stdout.write('No active downtime.')
            return
        if action == 'show':
            self.stdout.write(self.describe(row, now))
            if row.notes:
                self.stdout.write(row.notes)
        elif action == 'end':
            row.ended_at = now
            row.save(update_fields=['ended_at'])
            self.stdout.write(self.style.SUCCESS(f'Ended downtime {row.id}. The apps stop showing the note.'))
        elif action == 'cancel':
            row.cancelled = True
            row.save(update_fields=['cancelled'])
            self.stdout.write(self.style.SUCCESS(f'Cancelled downtime {row.id}.'))

    @staticmethod
    def describe(row, now):
        d = downtime_json(row, now)
        when = f'starts in {d["starts_in"]} s' if d['starts_in'] > 0 else f'started {-d["starts_in"]} s ago'
        return (f'id {row.id}, {when} ({row.starts_at:%H:%M:%S} UTC), '
                f'about {row.expected_minutes} min, ends in {d["ends_in"]} s')
