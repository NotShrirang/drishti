"""The AI admin worker: checks annotated images by itself.

    python manage.py ai_admin

It runs in its own container, apart from the web server. In a loop it:

1. reads the on/off switch of the "AI Verification" page and starts or stops the judge
   model (Qwen on vLLM, in its own container) to match it,
2. while the judge is ready: takes the next group of waiting frames and runs the flow of
   core/ai_admin/pipeline.py on it,
3. writes a heartbeat with the state of the GPUs, for the page.

No judge, no checking: when the switch is off, or no GPU has room, the worker only waits.

If the worker restarts in the middle of a group, it continues that group from its last
checkpoint (the checkpoints are in Postgres).

Settings are in core/ai_admin/config.py. All of them can be set in the environment.
"""
import datetime as dt
import signal
import threading
import time
import uuid

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import close_old_connections, connection
from django.utils import timezone

from core import training
from core.ai_admin import config, store
from core.ai_admin.controller import Controller, ControllerError, pick_gpu
from core.models import AIAdminState, TrainingRun

# A frame that failed this many times (broken picture) is left alone until the worker restarts.
MAX_FAILS = 3
# The trainer writes its heartbeat every few seconds. Older than this (seconds) means it is down.
TRAINER_DOWN_AFTER = 60


def log(message):
    print(f'{dt.datetime.now():%Y-%m-%d %H:%M:%S} {message}', flush=True)


def make_checkpointer():
    """Checkpoints in Postgres, so a restart can continue a group. In memory when that is not possible."""
    db = settings.DATABASES['default']
    if 'postgresql' in db['ENGINE']:
        try:
            from langgraph.checkpoint.postgres import PostgresSaver
            from psycopg.rows import dict_row
            from psycopg_pool import ConnectionPool
            pool = ConnectionPool(
                conninfo=(f"host={db['HOST']} port={db['PORT'] or 5432} dbname={db['NAME']} "
                          f"user={db['USER']} password={db['PASSWORD']}"),
                max_size=4, open=True,
                kwargs={'autocommit': True, 'row_factory': dict_row, 'prepare_threshold': 0})
            saver = PostgresSaver(pool)
            saver.setup()
            return saver, 'Postgres'
        except Exception as e:
            log(f'Checkpoints in Postgres are not possible ({type(e).__name__}: {e}). Using memory.')
    from langgraph.checkpoint.memory import InMemorySaver
    return InMemorySaver(), 'memory'


class Command(BaseCommand):
    help = 'Run the AI admin (one long-lived process).'

    def add_arguments(self, parser):
        parser.add_argument('--interval', type=float, default=3.0, help='Seconds between checks while idle.')
        parser.add_argument('--once', action='store_true', help='Do one pass and exit (for tests).')
        parser.add_argument('--no-docker', action='store_true',
                            help='Do not start or stop the judge container. Use a judge that already runs at '
                                 'AI_ADMIN_JUDGE_URL (for tests).')

    def handle(self, *args, **options):
        self.quit = False
        self.manage_container = not options['no_docker']
        self.controller = Controller()
        self.pipeline = None
        self.slots = 0
        self.fails = {}
        self.skip = set()
        self.starting_since = None
        self.last_prune = 0.0
        self.last_gpu_try = 0.0
        self.info = {'started_at': timezone.now().isoformat()}
        self.info_lock = threading.Lock()
        signal.signal(signal.SIGTERM, self.on_quit)
        signal.signal(signal.SIGINT, self.on_quit)

        store.ai_user()
        self.checkpointer, where = make_checkpointer()
        log(f'AI admin started. Checkpoints: {where}.')
        threading.Thread(target=self.heartbeat_loop, name='ai-admin-heartbeat', daemon=True).start()

        while not self.quit:
            worked = False
            try:
                close_old_connections()
                ready = self.reconcile()
                if ready:
                    worked = self.work()
                if time.time() - self.last_prune > 60:
                    store.prune_events()
                    self.last_prune = time.time()
            except Exception as e:  # keep the worker alive through a database or docker hiccup
                log(f'Pass failed: {type(e).__name__}: {e}')
            if options['once']:
                break
            if not worked:
                time.sleep(options['interval'])
        log('AI admin stopped. The judge container keeps its state.')

    def on_quit(self, *_):
        self.quit = True

    # ------------------------------------------------------------ heartbeat

    def heartbeat_loop(self):
        """Tell the page every few seconds that the worker lives, also while a group is being checked."""
        while not self.quit:
            try:
                gpus = training.read_gpus()
                with self.info_lock:
                    self.info['gpus'] = gpus
                    info = dict(self.info)
                AIAdminState.objects.filter(pk=1).update(worker_seen_at=timezone.now(), worker_info=info)
            except Exception:
                pass
            finally:
                connection.close()
            time.sleep(5)

    def note(self, **facts):
        with self.info_lock:
            self.info.update(facts)

    # ------------------------------------------------------------ the judge container

    def set_judge(self, status, message='', **fields):
        AIAdminState.objects.filter(pk=1).update(judge_status=status, judge_message=message, **fields)

    def training_cards(self):
        """{gpu index: text} for the cards a training run holds.

        A run is a child process of the trainer. When the trainer is down (stopped to pause
        training, or crashed), no run can be alive, even if the database still says
        "running". Those cards are free then.
        """
        held = {}
        beat = training.read_heartbeat()
        try:
            age = (timezone.now() - dt.datetime.fromisoformat(beat['time'])).total_seconds()
        except (TypeError, KeyError, ValueError):
            age = None
        if age is None or age > TRAINER_DOWN_AFTER:
            return held
        for run in TrainingRun.objects.filter(status__in=['running', 'stopping']).select_related('job'):
            for index in run.gpu_ids or []:
                held[index] = f'training "{run.job.name}" run {run.number}'
        return held

    def reconcile(self):
        """Make the judge container match the switch. Returns True when the judge is ready to use."""
        state = AIAdminState.get()
        if not self.manage_container:
            ready = state.judge_wanted and self.controller.healthy()
            if state.judge_wanted:
                self.set_judge('ready' if ready else 'waiting',
                               '' if ready else f'No judge answers at {config.JUDGE_URL}.')
                self.slots = self.slots or config.SLOTS_SHARED
            elif state.judge_status != 'off':
                self.set_judge('off')
            return ready
        try:
            return self._reconcile(state)
        except ControllerError as e:
            self.set_judge('failed', str(e))
            return False

    def _reconcile(self, state):
        container = self.controller.state()
        if not state.judge_wanted:
            if container != 'missing':
                self.set_judge('stopping')
                self.controller.stop()
                log('Judge stopped.')
            if state.judge_status != 'off' or state.gpu_index is not None:
                self.set_judge('off', gpu_index=None, gpu_mode='', judge_started_at=None)
            self.pipeline = None
            self.starting_since = None
            return False

        if state.judge_status == 'failed':
            return False  # it stays failed until the switch is turned off and on again

        if container == 'missing':
            if state.judge_status in ('starting', 'ready'):
                log('The judge container is gone. Starting it again.')
            if time.time() - self.last_gpu_try < 15:
                return False
            self.last_gpu_try = time.time()
            index, mode, fraction, why = pick_gpu(training.read_gpus(), self.training_cards())
            if index is None:
                self.set_judge('waiting', why, gpu_index=None, gpu_mode='')
                return False
            # Say "starting" before the call: the first start downloads the vLLM image, and
            # that can take many minutes. Without this the page would still say "waiting".
            self.set_judge('starting', 'Starting the judge. The first start downloads the vLLM program '
                                       '(about 10 GB) and the model (about 9 GB). This can take a while.',
                           gpu_index=index, gpu_mode=mode, judge_started_at=timezone.now())
            log(f'Judge starting on GPU {index} ({mode}, {round(fraction * 100)}% of the card).')
            self.controller.start(index, fraction, shared=mode != 'full')
            # The time limit for loading the model counts from here, not from the download.
            self.starting_since = time.time()
            self.pipeline = None
            return False

        if container == 'exited':
            tail = self.controller.last_log()
            self.set_judge('failed', 'The judge container stopped by itself. Last lines of its log:\n' + tail[-1500:])
            log('The judge container exited.')
            return False

        # The container runs. Is the model loaded?
        if self.controller.healthy():
            if state.judge_status != 'ready':
                self.set_judge('ready')
                log('Judge ready.')
            self.slots = config.SLOTS_FULL if state.gpu_mode == 'full' else config.SLOTS_SHARED
            self.starting_since = None
            return True
        if state.judge_status == 'ready':
            # It was ready and does not answer now. Give it a moment before calling it failed.
            self.set_judge('starting', 'The judge does not answer. Waiting for it.')
            self.starting_since = time.time()
        elif state.judge_status != 'starting':
            self.set_judge('starting', 'Loading the model.')
        self.starting_since = self.starting_since or time.time()
        if time.time() - self.starting_since > config.QWEN_START_TIMEOUT:
            tail = self.controller.last_log()
            self.set_judge('failed', f'The model did not load in {config.QWEN_START_TIMEOUT // 60} minutes. '
                                     f'Last lines of its log:\n' + tail[-1500:])
        return False

    # ------------------------------------------------------------ the work

    def get_pipeline(self):
        if self.pipeline is None or self.pipeline.judge.slots != self.slots:
            from core.ai_admin.judge import Judge
            from core.ai_admin.pipeline import Pipeline
            self.pipeline = Pipeline(Judge(slots=self.slots), checkpointer=self.checkpointer)
            self.note(slots=self.slots)
            self.resume_last()
        return self.pipeline

    def resume_last(self):
        """A group the last worker left half done: finish it first."""
        thread = (AIAdminState.get().worker_info or {}).get('thread')
        if not thread:
            return
        counts = self.pipeline.resume(thread)
        if counts is not None:
            log(f'Continued the group of the last worker: {counts}.')
            self.pipeline.forget(thread)

    def work(self):
        """Check one group of frames. Returns False when nothing waits."""
        pipeline = self.get_pipeline()
        picked = store.pick(self.skip)
        if picked is None:
            self.note(queue=0, thread=None, group=None)
            return False
        project, mode, batch_id, sequence, ids = picked
        thread = uuid.uuid4().hex
        self.note(queue=store.queue_size(), thread=thread,
                  group={'project': project.id, 'project_name': project.name, 'batch': batch_id,
                         'sequence': sequence, 'frames': len(ids), 'mode': mode})
        # The heartbeat thread stores "thread" within seconds. Store it now, so that a crash
        # right after this line can still be continued.
        with self.info_lock:
            AIAdminState.objects.filter(pk=1).update(worker_info=dict(self.info))
        started = time.time()
        counts, failed = pipeline.run(
            {'project': project.id, 'mode': mode, 'batch': batch_id, 'sequence': sequence, 'targets': ids}, thread)
        pipeline.forget(thread)
        self.note(thread=None)
        log(f'{project.name} / batch {batch_id} / {sequence or "(no name)"}: {len(ids)} frames in '
            f'{time.time() - started:.1f}s, {counts}.')
        for image_id in failed:
            self.fails[image_id] = self.fails.get(image_id, 0) + 1
            if self.fails[image_id] >= MAX_FAILS:
                self.skip.add(image_id)
        if mode == 'live':
            reason = store.guard(project)
            if reason:
                log(f'{project.name}: {reason}')
        decided = sum(n for key, n in counts.items() if key not in ('failed', 'changed'))
        if failed and not decided:
            # The judge answers nothing. Do not spin: wait, then look at it again.
            time.sleep(15)
        return True
