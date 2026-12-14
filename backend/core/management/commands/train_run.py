"""Do the work of one training run. The trainer starts this, one process per run.

    python manage.py train_run <run id>

Everything printed here goes to the run's train.log (the trainer redirects it).
The GPUs of the run come in CUDA_VISIBLE_DEVICES. The trainer sets the final status
of the run from the exit code: 0 is success, anything else is a failure.
"""
import os
import sys
import traceback
from pathlib import Path

from django.core.management.base import BaseCommand

from core import training
from core.models import TrainingRun
from core.training import ConfigError


def log(message):
    print(message, flush=True)


class Command(BaseCommand):
    help = 'Run one training run (started by the trainer).'

    def add_arguments(self, parser):
        parser.add_argument('run_id', type=int)

    def handle(self, *args, **options):
        run = TrainingRun.objects.select_related('job').get(pk=options['run_id'])
        try:
            self.work(run)
        except ConfigError as e:
            self.fail(run, str(e))
            sys.exit(2)
        except Exception as e:
            traceback.print_exc()
            self.fail(run, f'{type(e).__name__}: {e}')
            sys.exit(1)

    def fail(self, run, message):
        log(f'\nThe run failed: {message}')
        TrainingRun.objects.filter(pk=run.pk).update(error_message=message[:4000])

    def work(self, run):
        run_dir = Path(run.run_dir)
        run_dir.mkdir(parents=True, exist_ok=True)
        last = run_dir / 'train' / 'weights' / 'last.pt'
        resume = run.resume and last.is_file()

        visible = [g for g in os.environ.get('CUDA_VISIBLE_DEVICES', '').split(',') if g.strip()]
        # Pass the real GPU numbers. Ultralytics writes CUDA_VISIBLE_DEVICES itself from this value,
        # so 0..n-1 here would move the run to the first GPUs of the machine.
        device = 'cpu' if not visible else (
            int(visible[0]) if len(visible) == 1 else [int(g) for g in visible])
        log(f'Run {run.id}: {run.job.name}, run {run.number}. '
            f'GPUs: {", ".join(visible) if visible else "none (CPU)"}.')

        dataset = training.dataset_dir_of(run)
        if not (resume and (dataset / 'data.yaml').is_file()):
            training.set_step(run, 'snapshot', 'running')
            run.snapshot = training.build_snapshot(run, log=log)
            run.save(update_fields=['snapshot'])
            training.set_step(run, 'snapshot', 'succeeded')

        training.set_step(run, 'train', 'running')
        # Downloaded start models land in the working folder, so keep them in one place.
        training.weights_dir().mkdir(parents=True, exist_ok=True)
        os.chdir(training.weights_dir())
        from ultralytics import YOLO

        if resume:
            log(f'Continuing from the last checkpoint: {last}')
            YOLO(str(last)).train(resume=True, device=device)
        else:
            base = training.resolve_base_model(run.config['model']['base'])
            arguments = training.train_arguments(run.config)
            log(f'Start model: {base}')
            log(f'Arguments: {arguments}')
            YOLO(base).train(
                data=str(dataset / 'data.yaml'), project=str(run_dir), name='train', exist_ok=True,
                device=device, **arguments)

        training.sync_metrics(run)
        training.set_step(run, 'train', 'succeeded')
        log('\nThe run finished.')
