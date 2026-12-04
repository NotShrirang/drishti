"""Finish a Cloudflare R2 import that stopped part way, without downloading again.

    python manage.py resume_r2_import <batch id>

It works on the videos that were already downloaded into the batch's staging folder and
continues each one from the first frame that was not saved. Images stay on local disk.
Run it in its own process (not inside runserver), so a code reload cannot stop it.
"""
from django.core.management.base import BaseCommand, CommandError

from core.r2_import import resume_r2_import


class Command(BaseCommand):
    help = 'Finish a Cloudflare R2 import that stopped part way, using the videos already downloaded.'

    def add_arguments(self, parser):
        parser.add_argument('batch_id', type=int)

    def handle(self, *args, batch_id, **options):
        try:
            text = resume_r2_import(batch_id)
        except ValueError as e:
            raise CommandError(str(e))
        self.stdout.write(self.style.SUCCESS(text))
