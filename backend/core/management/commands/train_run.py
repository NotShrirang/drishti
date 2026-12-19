"""Do the work of one training run. The trainer starts this, one process per run.

    python manage.py train_run <run id>

Everything printed here goes to the run's train.log (the trainer redirects it).
The GPUs of the run come in CUDA_VISIBLE_DEVICES. The trainer sets the final status
of the run from the exit code: 0 is success, anything else is a failure.
"""
import os
import subprocess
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
        manage = str(Path(sys.argv[0]).resolve())  # before the folder changes below
        # Downloaded start models land in the working folder, so keep them in one place.
        training.weights_dir().mkdir(parents=True, exist_ok=True)
        os.chdir(training.weights_dir())
        # ImageNet weights of torchvision classifiers go there too, not into the home folder
        # of the container, which is lost when the container is made again.
        os.environ.setdefault('TORCH_HOME', str(training.weights_dir() / 'torch'))
        from ultralytics import YOLO

        if resume:
            log(f'Continuing from the last checkpoint: {last}')
            YOLO(str(last)).train(resume=True, device=device)
        else:
            base = training.resolve_base_model(run.config['model']['base'])
            if base.startswith(training.TORCHVISION_PREFIX):
                base = training.torchvision_model_file(run, base, log=log)
            arguments = training.train_arguments(run.config)
            log(f'Start model: {base}')
            log(f'Arguments: {arguments}')
            YOLO(base).train(
                data=training.train_data_of(run), project=str(run_dir), name='train', exist_ok=True,
                device=device, **arguments)

        training.sync_metrics(run)
        training.set_step(run, 'train', 'succeeded')
        self.validate(run, visible, manage)
        log('\nThe run finished.')

    def validate(self, run, visible, manage):
        """The last step: numbers per class, curves and the confusion matrix of the best weights.

        It runs in its own process on one GPU, so it starts clean after a training on
        several GPUs. A failure here does not fail the run: the weights are fine.
        """
        training.set_step(run, 'validate', 'running')
        environment = dict(os.environ, CUDA_VISIBLE_DEVICES=visible[0] if visible else '')
        try:
            code = subprocess.run(
                [sys.executable, manage, 'train_validate', str(run.id)], env=environment,
            ).returncode
        except OSError as e:
            log(f'Validation could not start: {e}')
            code = 1
        run.refresh_from_db(fields=['steps'])
        training.set_step(run, 'validate', 'succeeded' if code == 0 else 'failed')
        if code != 0:
            log('The validation step failed. The run itself is fine, and its weights are saved.')
