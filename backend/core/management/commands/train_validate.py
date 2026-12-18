"""Check the best weights of a training run on its validation images.

    python manage.py train_validate <run id>

It saves validation.json in the run's folder: the totals, one row per class, the
precision and recall curves and the confusion matrix. The run page draws them.

train_run starts this as its last step. It can also be run by hand for a run that
finished before this step existed:

    docker exec drishti-trainer python manage.py train_validate 9 --device 0

Which device it uses:
- --device, when given ("0", "2" or "cpu").
- Else the first GPU of CUDA_VISIBLE_DEVICES. The trainer sets it for every run.
  When it is set but empty, the run has no GPU, so this uses the CPU.
- Else ultralytics chooses: the first GPU when there is one, the CPU when not.
"""
import os
import sys
import traceback

from django.core.management.base import BaseCommand

from core import training
from core.models import TrainingRun
from core.training import ConfigError


def log(message):
    print(message, flush=True)


class Command(BaseCommand):
    help = 'Validate the best weights of a training run and save validation.json.'

    def add_arguments(self, parser):
        parser.add_argument('run_id', type=int)
        parser.add_argument('--device', default=None, help='A GPU number or "cpu". See the top of this file.')

    def handle(self, *args, **options):
        run = TrainingRun.objects.select_related('job').get(pk=options['run_id'])
        given = options['device']
        from_trainer = os.environ.get('CUDA_VISIBLE_DEVICES')
        if given is not None:
            device = int(given) if given.isdigit() else given
        elif from_trainer is not None:
            visible = [g for g in from_trainer.split(',') if g.strip()]
            # The real GPU number, as in train_run: ultralytics sets CUDA_VISIBLE_DEVICES from it.
            device = int(visible[0]) if visible else 'cpu'
        else:
            device = None
        try:
            training.validate_run(run, device=device, log=log)
        except ConfigError as e:
            log(f'Validation was not possible: {e}')
            sys.exit(2)
        except Exception as e:
            traceback.print_exc()
            log(f'Validation failed: {type(e).__name__}: {e}')
            sys.exit(1)
