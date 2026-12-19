"""The trainer: gives GPUs to queued training runs and watches them.

    python manage.py trainer

It runs in its own container, apart from the web server, so a deploy or restart of the
web server never touches a running training. Every few seconds it:

1. writes a heartbeat file with the state of the GPUs (the Compute page reads it),
2. copies new epochs of running runs into the database,
3. stops runs that were asked to stop, and closes runs whose process ended,
4. starts queued runs when enough GPUs are free. One process per run (manage.py train_run),
5. validates finished runs that were asked for it on the run page (the Validate button).
   One GPU and one process per validation (manage.py train_validate).

Settings, from the environment:

    TRAINER_GPUS         GPU numbers training may use, for example "1,2,3". "all" uses every GPU.
                         Leave a GPU out to keep it for auto annotation. Default: all.
    TRAINER_GPU_FREE_MB  A GPU with more memory in use than this is busy with something else
                         and is skipped for now. Default: 1500.

If the trainer itself restarts, its runs die with it. On start it puts them back in the
queue, and they continue from their last saved checkpoint (at most 3 times per run).
"""
import datetime as dt
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import DatabaseError, close_old_connections
from django.utils import timezone

from core import training
from core.models import AIAdminState, Notification, TrainingRun

MAX_RESTARTS = 3
# Seconds between "please stop" and a forced kill.
KILL_AFTER = 20
# Seconds without any GPU, after the trainer had GPUs, before it restarts itself.
GPU_LOST_RESTART = 30


def log(message):
    print(f'{dt.datetime.now():%Y-%m-%d %H:%M:%S} {message}', flush=True)


class Command(BaseCommand):
    help = 'Run the training queue (one long-lived process).'

    def add_arguments(self, parser):
        parser.add_argument('--interval', type=float, default=3.0, help='Seconds between checks.')
        parser.add_argument('--once', action='store_true', help='Do one check and exit (for tests).')

    def handle(self, *args, **options):
        self.children = {}        # run id -> Popen
        self.validations = {}     # run id -> (Popen, GPU number or None for the CPU)
        self.stop_sent = {}       # run id -> time of the first stop signal
        self.started_at = timezone.now().isoformat()
        self.free_mb = int(os.environ.get('TRAINER_GPU_FREE_MB', '1500'))
        # Training on the CPU is far too slow for real data. It is only for a PC with no GPU.
        self.allow_cpu = os.environ.get('TRAINER_ALLOW_CPU', '') == '1'
        self.had_gpus = False
        self.no_gpu_since = None
        self.quit = False
        signal.signal(signal.SIGTERM, self.on_quit)
        signal.signal(signal.SIGINT, self.on_quit)

        training.training_dir().mkdir(parents=True, exist_ok=True)
        log(f'Trainer started. Folder: {training.training_dir()}')
        self.recover()
        while not self.quit:
            try:
                close_old_connections()
                self.tick()
            except Exception as e:  # keep the queue alive through a database hiccup
                log(f'Check failed: {type(e).__name__}: {e}')
            if options['once']:
                break
            time.sleep(options['interval'])
        self.shutdown()

    # ------------------------------------------------------------ start and stop of the trainer

    def on_quit(self, *_):
        self.quit = True

    def recover(self):
        """Runs that were running when the trainer last stopped: queue them again."""
        for run in TrainingRun.objects.filter(status__in=['running', 'stopping']):
            if run.stop_requested:
                self.finish(run, 'stopped')
                continue
            if run.restarts >= MAX_RESTARTS:
                self.finish(run, 'failed', f'The trainer restarted {MAX_RESTARTS} times during this run.')
                continue
            has_checkpoint = (Path(run.run_dir) / 'train' / 'weights' / 'last.pt').is_file()
            TrainingRun.objects.filter(pk=run.pk).update(
                status='queued', resume=has_checkpoint, pid=None, gpu_ids=[], restarts=run.restarts + 1)
            self.note(run, 'The trainer restarted. This run is back in the queue'
                           + (' and continues from its last checkpoint.' if has_checkpoint else '.'))
            log(f'Run {run.id} is back in the queue.')
        # A validation that was going when the trainer stopped: do it again.
        for run in TrainingRun.objects.filter(status__in=TrainingRun.FINISHED_STATUSES):
            if (training.validate_step(run) or {}).get('status') == 'running':
                training.request_validation(run)
                log(f'The validation of run {run.id} is back in the queue.')

    def shutdown(self):
        procs = list(self.children.values()) + [proc for proc, _ in self.validations.values()]
        for proc in procs:
            self.signal_run(proc, signal.SIGTERM)
        deadline = time.time() + 10
        while time.time() < deadline and any(p.poll() is None for p in procs):
            time.sleep(0.5)
        for proc in procs:
            if proc.poll() is None:
                self.signal_run(proc, signal.SIGKILL)
        log('Trainer stopped.')

    # ------------------------------------------------------------ one check

    def tick(self):
        gpus = training.read_gpus()
        allowed = self.allowed_gpus(gpus)
        self.check_gpu_loss(gpus)
        self.watch_children()
        self.watch_validations()
        self.write_heartbeat(gpus, allowed)
        self.start_queued(gpus, allowed)
        self.start_validations(gpus, allowed)

    def check_gpu_loss(self, gpus):
        """A docker container can lose its GPUs while it runs (after a systemd reload on the
        host). A restart of the container brings them back, so the trainer exits and docker
        starts it again. Runs wait in the queue meanwhile."""
        if gpus:
            self.had_gpus = True
            self.no_gpu_since = None
            return
        if self.no_gpu_since is None:
            self.no_gpu_since = time.time()
            log('No GPU found.' + (' Runs use the CPU.' if self.allow_cpu else ' Queued runs wait.'))
        lost_for = time.time() - self.no_gpu_since
        if self.had_gpus and not self.children and not self.validations and lost_for > GPU_LOST_RESTART:
            log('The GPUs are gone. Stopping, so that the trainer starts again with its GPUs.')
            self.quit = True

    def allowed_gpus(self, gpus):
        found = [g['index'] for g in gpus]
        wanted = os.environ.get('TRAINER_GPUS', 'all').strip().lower()
        if wanted in ('', 'all'):
            return found
        numbers = {int(x) for x in wanted.split(',') if x.strip().isdigit()}
        return [i for i in found if i in numbers]

    def write_heartbeat(self, gpus, allowed):
        beat = {
            'time': timezone.now().isoformat(),
            'started_at': self.started_at,
            'gpus': gpus,
            'allowed_gpus': allowed,
            'cpu_only': not gpus and self.allow_cpu,
            'no_gpu': not gpus and not self.allow_cpu,
            'running': sorted(self.children),
            'validating': sorted(self.validations),
        }
        path = training.heartbeat_path()
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(beat))
        os.replace(tmp, path)

    def watch_children(self):
        for run_id in list(self.children):
            proc = self.children[run_id]
            run = TrainingRun.objects.filter(pk=run_id).first()
            if run is None:
                # The run was deleted from the database. Its process has nothing to report to.
                self.signal_run(proc, signal.SIGKILL)
                del self.children[run_id]
                continue
            training.sync_metrics(run)
            code = proc.poll()
            if code is None:
                if run.stop_requested:
                    if run_id not in self.stop_sent:
                        self.stop_sent[run_id] = time.time()
                        self.note(run, 'Stop requested. Stopping the run.')
                        self.signal_run(proc, signal.SIGTERM)
                    elif time.time() - self.stop_sent[run_id] > KILL_AFTER:
                        self.signal_run(proc, signal.SIGKILL)
                continue
            del self.children[run_id]
            self.stop_sent.pop(run_id, None)
            run.refresh_from_db()
            if run.stop_requested:
                self.finish(run, 'stopped')
            elif code == 0:
                self.finish(run, 'succeeded')
            else:
                message = run.error_message or (
                    f'The run process was killed (signal {-code}). The server may have run out of memory.'
                    if code < 0 else f'The run process ended with code {code}. See the log.')
                self.finish(run, 'failed', message)
            log(f'Run {run_id} ended: {run.status}.')

    def free_gpus(self, gpus, allowed):
        """The GPUs that no run, no validation and no other program uses now."""
        busy = {gpu for _, gpu in self.validations.values() if gpu is not None}
        for run in TrainingRun.objects.filter(status__in=['running', 'stopping']).only('gpu_ids'):
            busy.update(run.gpu_ids or [])
        # The AI admin's judge model takes minutes to load. Its card looks empty during
        # that time, so keep training away from it by its number.
        try:
            judge = AIAdminState.objects.filter(pk=1, judge_status__in=['starting', 'ready']).first()
            if judge is not None and judge.gpu_index is not None:
                busy.add(judge.gpu_index)
        except DatabaseError:
            # The AI admin tables are not there yet (the trainer restarted before the
            # backend applied the migration). Training must not wait for that.
            pass
        used_memory = {g['index']: g['memory_used'] for g in gpus}
        return [i for i in allowed if i not in busy and used_memory.get(i, 0) < self.free_mb]

    def watch_validations(self):
        for run_id in list(self.validations):
            proc, _ = self.validations[run_id]
            run = TrainingRun.objects.filter(pk=run_id).first()
            if run is None:
                self.signal_run(proc, signal.SIGKILL)
                del self.validations[run_id]
                continue
            code = proc.poll()
            if code is None:
                continue
            del self.validations[run_id]
            training.set_step(run, 'validate', 'succeeded' if code == 0 else 'failed')
            log(f'Validation of run {run_id} ended with code {code}.')

    def start_validations(self, gpus, allowed):
        """Validations asked for on the run page. Training comes first: this uses what is left."""
        waiting = [run for run in TrainingRun.objects.filter(status__in=TrainingRun.FINISHED_STATUSES).order_by('id')
                   if (training.validate_step(run) or {}).get('status') == 'queued'
                   and run.id not in self.validations]
        if not waiting:
            return
        free = self.free_gpus(gpus, allowed)
        for run in waiting:
            if not gpus:
                # A PC with no GPU and TRAINER_ALLOW_CPU=1: one job at a time on the CPU.
                if not self.allow_cpu or self.children or self.validations:
                    return
                gpu = None
            else:
                if not free:
                    return  # it waits for a free GPU
                gpu = free.pop(0)
            self.start_validation(run, gpu)

    def start_validation(self, run, gpu):
        run_dir = Path(run.run_dir)
        env = dict(os.environ)
        env['CUDA_VISIBLE_DEVICES'] = '' if gpu is None else str(gpu)
        env['PYTHONUNBUFFERED'] = '1'
        training.set_step(run, 'validate', 'running')
        self.note(run, f'Validation started on {"the CPU" if gpu is None else f"GPU {gpu}"}.')
        try:
            with open(run_dir / 'train.log', 'ab') as out:
                proc = subprocess.Popen(
                    [sys.executable, 'manage.py', 'train_validate', str(run.id)],
                    cwd=str(settings.BASE_DIR), env=env, stdout=out, stderr=subprocess.STDOUT,
                    start_new_session=True)
        except OSError as e:
            training.set_step(run, 'validate', 'failed')
            log(f'Validation of run {run.id} could not start: {e}')
            return
        self.validations[run.id] = (proc, gpu)
        log(f'Validation of run {run.id} started on {"the CPU" if gpu is None else f"GPU {gpu}"}, pid {proc.pid}.')

    def start_queued(self, gpus, allowed):
        cpu_only = not gpus
        free = self.free_gpus(gpus, allowed)

        queue = TrainingRun.objects.filter(status='queued').select_related('job').order_by('-priority', 'queued_at', 'id')
        for run in queue:
            if cpu_only:
                if not self.allow_cpu:
                    return  # never move a run to the CPU by itself: it would take weeks
                # A PC with no GPU and TRAINER_ALLOW_CPU=1: one run at a time on the CPU.
                if self.children or self.validations:
                    return
                ids = []
            else:
                if run.gpu_count > len(allowed):
                    self.finish(run, 'failed', f'This run asks for {run.gpu_count} GPUs, but training may only use {len(allowed)}.')
                    continue
                if run.gpu_count > len(free):
                    # Keep the order of the queue: a run behind this one does not jump ahead.
                    return
                ids, free = free[:run.gpu_count], free[run.gpu_count:]
            self.start(run, ids)

    # ------------------------------------------------------------ one run

    def start(self, run, gpu_ids):
        now = timezone.now()
        changed = TrainingRun.objects.filter(pk=run.pk, status='queued').update(
            status='running', gpu_ids=gpu_ids, started_at=run.started_at or now, finished_at=None,
            error_message='')
        if not changed:
            return  # it was stopped or deleted a moment ago
        run_dir = Path(run.run_dir)
        run_dir.mkdir(parents=True, exist_ok=True)
        env = dict(os.environ)
        env['CUDA_VISIBLE_DEVICES'] = ','.join(str(i) for i in gpu_ids)
        env['PYTHONUNBUFFERED'] = '1'
        with open(run_dir / 'train.log', 'ab') as out:
            proc = subprocess.Popen(
                [sys.executable, 'manage.py', 'train_run', str(run.id)],
                cwd=str(settings.BASE_DIR), env=env, stdout=out, stderr=subprocess.STDOUT,
                start_new_session=True)  # its own process group, so a stop reaches its children too
        self.children[run.id] = proc
        TrainingRun.objects.filter(pk=run.pk).update(pid=proc.pid)
        log(f'Run {run.id} started on GPUs {gpu_ids or "none (CPU)"}, pid {proc.pid}.')

    def finish(self, run, status, error=''):
        training.sync_metrics(run)
        run.refresh_from_db()
        training.close_steps(run, 'stopped' if status == 'stopped' else 'failed')
        run.status = status
        run.finished_at = timezone.now()
        run.pid = None
        if error:
            run.error_message = error
        run.save(update_fields=['status', 'finished_at', 'pid', 'error_message', 'steps'])
        self.tell_owner(run)

    def tell_owner(self, run):
        """A notification for the person who started the run, with its result.

        Not for a stopped run: whoever stopped it knows. The number is the best epoch's, from
        training. The validation step that follows can give a slightly different number.
        """
        if run.created_by_id is None or run.status not in ('succeeded', 'failed'):
            return
        name = f'"{run.job.name}" run {run.number}'
        if run.status == 'succeeded':
            if training.task_of_config(run.config) == 'classify':
                label, key = 'top-1 accuracy', training.FITNESS_KEY_CLASSIFY
            else:
                label, key = 'mAP50-95', training.FITNESS_KEY
            score = (run.best or {}).get(key)
            result = f', {label} {score:.3f}' if isinstance(score, (int, float)) else ''
            kind, text = 'training_done', f'Model ready: {name}{result}.'
        else:
            reason = (run.error_message or '').strip().splitlines()
            kind, text = 'training_failed', f'Training failed: {name}.' + (f' {reason[0][:200]}' if reason else '')
        try:
            Notification.objects.create(user_id=run.created_by_id, kind=kind, text=text, training_run=run)
        except DatabaseError:
            # The table has no run column yet (the trainer started before the migration).
            pass

    def signal_run(self, proc, sig):
        try:
            os.killpg(proc.pid, sig)
        except (ProcessLookupError, PermissionError):
            pass

    def note(self, run, message):
        """Add a line to the run's log."""
        try:
            Path(run.run_dir).mkdir(parents=True, exist_ok=True)
            with open(Path(run.run_dir) / 'train.log', 'a') as f:
                f.write(f'\n[trainer] {message}\n')
        except OSError:
            pass
