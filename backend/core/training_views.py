"""Model training API. Only super admins and ML engineers can use it.

GET    /api/training/options/             templates, parameters, start models, projects and batches
POST   /api/training/preview/             image and class counts of a data selection
GET    /api/training/jobs/                jobs with their last runs
POST   /api/training/jobs/                create a job
GET    /api/training/jobs/{id}/           one job with its runs
PATCH  /api/training/jobs/{id}/           change a job
DELETE /api/training/jobs/{id}/           delete a job (not while a run is active)
POST   /api/training/jobs/{id}/run/       queue a run, with optional changes for this run only
POST   /api/training/jobs/{id}/clone/     copy a job
GET    /api/training/runs/                runs, newest first (?job=, ?status=)
GET    /api/training/compare/             the runs of one project with all their metrics (?group=)
GET    /api/training/runs/{id}/           one run with its metrics, validation numbers and plot list
DELETE /api/training/runs/{id}/           delete a finished run and its files
POST   /api/training/runs/{id}/register/  add the weights of a finished run to the Models page
POST   /api/training/runs/{id}/validate/  validate the weights of a finished run (the trainer does it)
POST   /api/training/runs/{id}/stop/      stop a queued or running run
POST   /api/training/runs/{id}/retry/     queue the same run again ({"resume": true} continues it)
GET    /api/training/runs/{id}/logs/      the log, in parts (?offset=)
GET    /api/training/runs/{id}/files/     the files of the run
GET    /api/training/runs/{id}/files/<path>   download one file
GET    /api/training/compute/             GPUs, what runs on them, and the queue

The trainer process does the work. See core/training.py and core/management/commands/trainer.py.
"""
import datetime as dt
import os
import re
import shutil
from pathlib import Path

from django.conf import settings
from django.db import transaction
from django.db.models import Max
from django.http import FileResponse, Http404
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import training
from .models import Batch, Project, TrainingJob, TrainingMetric, TrainingRun, YOLOModel
from .training import ConfigError

LOG_CHUNK = 256 * 1024
# The trainer writes its heartbeat every few seconds. Older than this means it is down.
TRAINER_STALE_SECONDS = 30


def _forbidden(request):
    if getattr(request.user, 'role', None) not in training.TRAINER_ROLES:
        return Response({'error': 'Only super admins and ML engineers can use model training.'}, status=403)
    return None


def _error(message, status=400):
    return Response({'error': message}, status=status)


def _name(user):
    return user.username if user else None


def _seconds(run):
    if not run.started_at:
        return None
    end = run.finished_at or timezone.now()
    return max(0, int((end - run.started_at).total_seconds()))


class ProjectGroups:
    """Finds the project of a job or run from its data config.

    Jobs and runs are grouped by the projects they take images from. A job on two
    projects gets its own group, named after both. Two small queries, made once.
    """

    def __init__(self):
        self.of_batch = dict(Batch.objects.values_list('id', 'project_id'))
        self.names = dict(Project.objects.values_list('id', 'name'))

    def group(self, config):
        ids = [i for i in training.project_ids_of((config or {}).get('data') or {}, self.of_batch)
               if i in self.names]
        if not ids:
            return {'key': 'none', 'name': 'No project', 'project_ids': []}
        return {'key': '-'.join(str(i) for i in ids),
                'name': ' + '.join(self.names[i] for i in ids),
                'project_ids': ids}


def run_json(run, detail=False, groups=None):
    data = {
        'id': run.id,
        'job': run.job_id,
        'job_name': run.job.name,
        # The project of the run's data. Runs are grouped and compared by it.
        'group': (groups or ProjectGroups()).group(run.config),
        'number': run.number,
        'status': run.status,
        'stop_requested': run.stop_requested,
        'gpu_count': run.gpu_count,
        'gpu_ids': run.gpu_ids,
        'priority': run.priority,
        'epoch': run.epoch,
        'epochs': run.epochs,
        'best': run.best,
        'error_message': run.error_message,
        'resume': run.resume,
        'created_by_name': _name(run.created_by),
        'queued_at': run.queued_at,
        'started_at': run.started_at,
        'finished_at': run.finished_at,
        'duration_seconds': _seconds(run),
        'steps': run.steps,
        # True when this run made its own data snapshot, so another run can use it again.
        'has_snapshot': bool(run.snapshot) and not run.snapshot.get('reused_from'),
        # 'detect' (boxes) or 'classify' (one class per image). The pages pick their numbers by it.
        'task': training.task_of_config(run.config),
    }
    if detail:
        data['config'] = run.config
        data['snapshot'] = run.snapshot
        data['metrics'] = [{'epoch': m.epoch, **m.values} for m in run.metrics.all()]
        data['has_weights'] = (Path(run.run_dir) / 'train' / 'weights' / 'best.pt').is_file() if run.run_dir else False
        data['can_resume'] = (Path(run.run_dir) / 'train' / 'weights' / 'last.pt').is_file() if run.run_dir else False
        # The check of the best weights: totals, per class, curves, confusion matrix.
        data['validation'] = training.validation_of(run)
        # True when the Validate button can start a validation of this run now.
        data['can_validate'] = not training.validation_blocker(run)
        data['plots'] = _plot_files(run)
        # The entries on the Models page that were made from this run.
        data['models'] = [
            {'id': m.id, 'name': m.name, 'version': m.version, 'is_active': m.is_active, 'file_name': m.file_name}
            for m in run.models.all()
        ]
    return data


def job_json(job, runs=None, detail=False, groups=None):
    groups = groups or ProjectGroups()
    data = {
        'id': job.id,
        'name': job.name,
        'group': groups.group(job.config),
        'description': job.description,
        'template': job.template,
        'task': training.task_of(job.template),
        'gpu_count': job.gpu_count,
        'priority': job.priority,
        'created_by_name': _name(job.created_by),
        'created_at': job.created_at,
        'updated_at': job.updated_at,
        'config': job.config,
    }
    if runs is not None:
        data['recent_runs'] = [{'id': r.id, 'number': r.number, 'status': r.status,
                                'queued_at': r.queued_at, 'finished_at': r.finished_at} for r in runs]
        data['last_run_at'] = runs[0].queued_at if runs else None
    if detail:
        data['runs'] = [run_json(r, groups=groups) for r in job.runs.select_related('job', 'created_by')]
    return data


def _gpu_limit():
    """How many GPUs one run may ask for: the number the trainer may use."""
    beat = training.read_heartbeat()
    if beat and beat.get('allowed_gpus'):
        return len(beat['allowed_gpus'])
    return 8


def _clean_gpu_count(value, default=1):
    try:
        count = int(default if value in (None, '') else value)
    except (TypeError, ValueError):
        raise ConfigError('The number of GPUs must be a whole number.')
    limit = _gpu_limit()
    if count < 1 or count > limit:
        raise ConfigError(f'The number of GPUs must be between 1 and {limit}.')
    return count


def _clean_priority(value, default=0):
    try:
        return int(default if value in (None, '') else value)
    except (TypeError, ValueError):
        raise ConfigError('The priority must be a whole number.')


def _clean_job_name(name, exclude_id=None):
    name = (name or '').strip()
    if not name:
        raise ConfigError('The job needs a name.')
    same = TrainingJob.objects.filter(is_deleted=False, name__iexact=name)
    if exclude_id:
        same = same.exclude(pk=exclude_id)
    if same.exists():
        raise ConfigError('A job with this name already exists.')
    return name


# ---------------------------------------------------------------- options and preview

@api_view(['GET'])
def options(request):
    denied = _forbidden(request)
    if denied:
        return denied
    # ?template=yolo_classify gives the choices of a classifier: classification projects,
    # classification start models. Without it, the choices of a box model.
    task = training.task_of(request.query_params.get('template'))
    project_type = training.PROJECT_TYPES[task]
    projects = []
    batches = (Batch.objects.filter(is_deleted=False, project__task_type=project_type, project__is_deleted=False)
               .order_by('project__name', 'name').values('id', 'name', 'project_id', 'total_images', 'verified_images'))
    by_project = {}
    for b in batches:
        by_project.setdefault(b['project_id'], []).append(
            {'id': b['id'], 'name': b['name'], 'total_images': b['total_images'], 'verified_images': b['verified_images']})
    for p in Project.objects.filter(is_deleted=False, task_type=project_type).order_by('name'):
        projects.append({'id': p.id, 'name': p.name, 'batches': by_project.get(p.id, [])})
    models = [{'value': f'model:{m.id}', 'label': f'{m.name} v{m.version}'}
              for m in YOLOModel.objects.filter(is_active=True, model_type='pt', task=task)]
    runs = [{'value': f'run:{r.id}', 'label': f'{r.job.name}, run {r.number}'}
            for r in TrainingRun.objects.filter(status='succeeded').select_related('job')[:200]
            if training.task_of_config(r.config) == task][:50]
    return Response({
        'templates': training.TEMPLATES,
        'task': task,
        'params': training.PARAMS,
        'default_config': training.default_config(task),
        'base_models': training.base_models_of(task),
        'uploaded_models': models,
        'run_models': runs,
        'statuses': training.IMAGE_STATUSES,
        'projects': projects,
        'max_gpus': _gpu_limit(),
    })


@api_view(['POST'])
def preview(request):
    denied = _forbidden(request)
    if denied:
        return denied
    try:
        # The model and parameters do not matter here. Only the data part is checked.
        data = request.data.get('data') or {}
        task = training.task_of_config({'data': data})
        config = training.clean_config({**training.default_config(task), 'data': data})
    except ConfigError as e:
        return _error(str(e))
    return Response(training.preview_data(config['data']))


# ---------------------------------------------------------------- jobs

def _recent_runs():
    """The last 8 runs of every job, in one query."""
    recent = {}
    for run in TrainingRun.objects.filter(job__is_deleted=False).order_by('-id').only(
            'id', 'job_id', 'number', 'status', 'queued_at', 'finished_at')[:2000]:
        rows = recent.setdefault(run.job_id, [])
        if len(rows) < 8:
            rows.append(run)
    return recent


@api_view(['GET', 'POST'])
def jobs(request):
    denied = _forbidden(request)
    if denied:
        return denied
    if request.method == 'GET':
        recent = _recent_runs()
        rows = TrainingJob.objects.filter(is_deleted=False).select_related('created_by')
        groups = ProjectGroups()
        return Response([job_json(job, runs=recent.get(job.id, []), groups=groups) for job in rows])
    template = request.data.get('template') or 'yolo_detect'
    if template not in training.TASKS:
        return _error('This kind of training does not exist.')
    try:
        job = TrainingJob.objects.create(
            name=_clean_job_name(request.data.get('name')),
            description=(request.data.get('description') or '').strip(),
            template=template,
            config=training.clean_config(request.data.get('config') or {}, task=training.task_of(template)),
            gpu_count=_clean_gpu_count(request.data.get('gpu_count')),
            priority=_clean_priority(request.data.get('priority')),
            created_by=request.user,
        )
    except ConfigError as e:
        return _error(str(e))
    return Response(job_json(job, runs=[]), status=201)


def _get_job(pk):
    try:
        return TrainingJob.objects.select_related('created_by').get(pk=pk, is_deleted=False)
    except TrainingJob.DoesNotExist:
        raise Http404


@api_view(['GET', 'PATCH', 'DELETE'])
def job_detail(request, pk):
    denied = _forbidden(request)
    if denied:
        return denied
    job = _get_job(pk)
    if request.method == 'GET':
        return Response(job_json(job, runs=list(job.runs.all()[:8]), detail=True))
    if request.method == 'DELETE':
        if job.runs.filter(status__in=TrainingRun.ACTIVE_STATUSES).exists():
            return _error('This job has a run that is queued or running. Stop it first.')
        job.is_deleted = True
        job.save(update_fields=['is_deleted', 'updated_at'])
        return Response(status=204)
    try:
        if 'name' in request.data:
            job.name = _clean_job_name(request.data.get('name'), exclude_id=job.id)
        if 'description' in request.data:
            job.description = (request.data.get('description') or '').strip()
        if 'config' in request.data:
            job.config = training.clean_config(request.data.get('config') or {}, task=training.task_of(job.template))
        if 'gpu_count' in request.data:
            job.gpu_count = _clean_gpu_count(request.data.get('gpu_count'))
        if 'priority' in request.data:
            job.priority = _clean_priority(request.data.get('priority'))
    except ConfigError as e:
        return _error(str(e))
    job.save()
    return Response(job_json(job, runs=list(job.runs.all()[:8]), detail=True))


def queue_run(job, user, config, gpu_count, priority, resume_of=None):
    """Make a queued run. With resume_of, the new run continues that run in its folder."""
    with transaction.atomic():
        TrainingJob.objects.select_for_update().get(pk=job.pk)
        number = (job.runs.aggregate(n=Max('number'))['n'] or 0) + 1
        run = TrainingRun.objects.create(
            job=job, number=number, status='queued', config=config, gpu_count=gpu_count,
            priority=priority, steps=training.new_steps(),
            epochs=int(config['params'].get('epochs') or 0),
            created_by=user if getattr(user, 'pk', None) else None,
        )
        run.run_dir = str(training.run_dir_of(run.id))
        run.save(update_fields=['run_dir'])
    return run


def _merge_config(base, changes):
    """The job's config with the changes of one run on top."""
    merged = {
        'data': {**base.get('data', {}), **(changes.get('data') or {})},
        'model': {**base.get('model', {}), **(changes.get('model') or {})},
        'params': {**base.get('params', {}), **(changes.get('params') or {})},
        'extra': base.get('extra', {}),
    }
    if 'extra' in changes:
        merged['extra'] = changes['extra']
    return merged


@api_view(['POST'])
def job_run(request, pk):
    denied = _forbidden(request)
    if denied:
        return denied
    job = _get_job(pk)
    try:
        config = training.clean_config(_merge_config(job.config, request.data.get('config') or {}), for_run=True,
                                       task=training.task_of(job.template))
        gpu_count = _clean_gpu_count(request.data.get('gpu_count'), default=job.gpu_count)
        priority = _clean_priority(request.data.get('priority'), default=job.priority)
    except ConfigError as e:
        return _error(str(e))
    run = queue_run(job, request.user, config, gpu_count, priority)
    return Response(run_json(run, detail=True), status=201)


@api_view(['POST'])
def job_clone(request, pk):
    denied = _forbidden(request)
    if denied:
        return denied
    job = _get_job(pk)
    name = (request.data.get('name') or '').strip()
    if not name:
        name, n = f'{job.name} (copy)', 2
        while TrainingJob.objects.filter(is_deleted=False, name__iexact=name).exists():
            name, n = f'{job.name} (copy {n})', n + 1
    try:
        name = _clean_job_name(name)
    except ConfigError as e:
        return _error(str(e))
    copy = TrainingJob.objects.create(
        name=name, description=job.description, template=job.template, config=job.config,
        gpu_count=job.gpu_count, priority=job.priority, created_by=request.user)
    return Response(job_json(copy, runs=[]), status=201)


# ---------------------------------------------------------------- runs

def _get_run(pk):
    try:
        return TrainingRun.objects.select_related('job', 'created_by').get(pk=pk)
    except TrainingRun.DoesNotExist:
        raise Http404


@api_view(['GET'])
def runs(request):
    denied = _forbidden(request)
    if denied:
        return denied
    rows = TrainingRun.objects.filter(job__is_deleted=False).select_related('job', 'created_by')
    if request.query_params.get('job'):
        rows = rows.filter(job_id=request.query_params['job'])
    if request.query_params.get('status'):
        rows = rows.filter(status__in=request.query_params['status'].split(','))
    groups = ProjectGroups()
    return Response([run_json(r, groups=groups) for r in rows[:200]])


# The most runs of one project that the Compare tab loads, newest first.
COMPARE_LIMIT = 40


@api_view(['GET'])
def compare(request):
    """The runs of one project with the numbers of every epoch, to compare them.

    ?group=<key> picks the project. Without it, the project with the newest run is used.
    """
    denied = _forbidden(request)
    if denied:
        return denied
    groups = ProjectGroups()
    found = {}
    for run in TrainingRun.objects.filter(job__is_deleted=False).select_related('job', 'created_by'):
        group = groups.group(run.config)
        entry = found.setdefault(group['key'], {**group, 'run_count': 0, 'last_run_at': run.queued_at, 'runs': []})
        entry['run_count'] += 1
        entry['runs'].append(run)
    listed = [{k: v for k, v in entry.items() if k != 'runs'} for entry in found.values()]
    wanted = request.query_params.get('group')
    if wanted not in found:
        # Runs come newest first, so the first group has the newest run.
        wanted = next(iter(found), None)
    chosen = found[wanted]['runs'][:COMPARE_LIMIT] if wanted else []
    metrics = {}
    for m in TrainingMetric.objects.filter(run_id__in=[r.id for r in chosen]).order_by('run_id', 'epoch'):
        metrics.setdefault(m.run_id, []).append({'epoch': m.epoch, **m.values})
    rows = []
    for run in chosen:
        config = run.config or {}
        rows.append({
            **run_json(run, groups=groups),
            'model': (config.get('model') or {}).get('base'),
            'params': config.get('params') or {},
            'extra': config.get('extra') or {},
            'train_images': (run.snapshot or {}).get('train_images'),
            'val_images': (run.snapshot or {}).get('val_images'),
            'classes': len((run.snapshot or {}).get('classes') or []),
            'metrics': metrics.get(run.id, []),
        })
    return Response({
        'groups': sorted(listed, key=lambda g: g['name'].lower()),
        'group': wanted,
        'runs': rows,
        'limit': COMPARE_LIMIT,
        'left_out': max(0, found[wanted]['run_count'] - len(chosen)) if wanted else 0,
    })


@api_view(['GET', 'DELETE'])
def run_detail(request, pk):
    denied = _forbidden(request)
    if denied:
        return denied
    run = _get_run(pk)
    if request.method == 'GET':
        return Response(run_json(run, detail=True))
    if run.status in TrainingRun.ACTIVE_STATUSES:
        return _error('This run is queued or running. Stop it first.')
    if (training.validate_step(run) or {}).get('status') == 'running':
        return _error('This run is being validated. Wait until that ends.')
    used_by = [r.id for r in TrainingRun.objects.exclude(pk=run.pk).only('id', 'config')
               if (r.config.get('data') or {}).get('reuse_run') == run.id
               or (r.config.get('model') or {}).get('base') == f'run:{run.id}']
    if used_by:
        return _error(f'Run {", ".join(str(i) for i in used_by)} uses the data or the weights of this run. Delete it first.')
    if run.run_dir and Path(run.run_dir).is_dir() and Path(run.run_dir).parent == training.training_dir() / 'runs':
        shutil.rmtree(run.run_dir, ignore_errors=True)
    run.delete()
    return Response(status=204)


@api_view(['POST'])
def run_stop(request, pk):
    denied = _forbidden(request)
    if denied:
        return denied
    run = _get_run(pk)
    # A queued run has no process, so it stops here. The trainer stops a running one.
    stopped = TrainingRun.objects.filter(pk=run.pk, status='queued').update(
        status='stopped', finished_at=timezone.now(), stop_requested=True)
    if not stopped:
        changed = TrainingRun.objects.filter(pk=run.pk, status='running').update(
            status='stopping', stop_requested=True)
        if not changed and run.status != 'stopping':
            return _error('This run is already finished.')
    return Response(run_json(_get_run(pk), detail=True))


@api_view(['POST'])
def run_retry(request, pk):
    denied = _forbidden(request)
    if denied:
        return denied
    run = _get_run(pk)
    if run.status in TrainingRun.ACTIVE_STATUSES:
        return _error('This run is still queued or running.')
    if request.data.get('resume'):
        # Continue in the same folder, from the last saved checkpoint.
        if not (Path(run.run_dir) / 'train' / 'weights' / 'last.pt').is_file():
            return _error('This run has no saved checkpoint to continue from.')
        if run.status == 'succeeded':
            return _error('This run finished all its epochs. Start a new run instead.')
        if (training.validate_step(run) or {}).get('status') in training.VALIDATE_WAITING:
            return _error('This run is being validated. Wait until that ends.')
        TrainingRun.objects.filter(pk=run.pk).update(
            status='queued', resume=True, stop_requested=False, error_message='', pid=None,
            gpu_ids=[], queued_at=timezone.now(), finished_at=None)
        return Response(run_json(_get_run(pk), detail=True))
    config = dict(run.config)
    if request.data.get('same_data'):
        source = (run.config.get('data') or {}).get('reuse_run') or run.id
        config['data'] = {**config['data'], 'reuse_run': source}
    try:
        config = training.clean_config(config, for_run=True)
    except ConfigError as e:
        return _error(str(e))
    new = queue_run(run.job, request.user, config, run.gpu_count, run.priority)
    return Response(run_json(new, detail=True), status=201)


@api_view(['GET'])
def run_logs(request, pk):
    """The log from byte "offset". Without an offset: the last part of the log.

    The page asks again with the returned "offset" to get only what is new.
    """
    denied = _forbidden(request)
    if denied:
        return denied
    run = _get_run(pk)
    path = Path(run.run_dir) / 'train.log' if run.run_dir else None
    if path is None or not path.is_file():
        return Response({'text': '', 'offset': 0, 'size': 0, 'truncated': False})
    size = path.stat().st_size
    raw = request.query_params.get('offset')
    truncated = False
    try:
        offset = int(raw) if raw not in (None, '') else None
    except ValueError:
        offset = None
    if offset is None or offset > size or offset < 0:
        offset = max(0, size - LOG_CHUNK)
        truncated = offset > 0
    with open(path, 'rb') as f:
        f.seek(offset)
        data = f.read(LOG_CHUNK)
    return Response({
        'text': data.decode('utf-8', errors='replace'),
        'offset': offset + len(data),
        'size': size,
        'truncated': truncated,
    })


# Folders of a run that are not offered for download: the dataset is only links.
HIDDEN_DIRS = {'dataset'}


def _run_file(run, relative):
    """The path of one file of a run, or None when it is outside the run's folder."""
    if not run.run_dir:
        return None
    base = Path(run.run_dir).resolve()
    path = (base / relative).resolve()
    if base not in path.parents or not path.is_file():
        return None
    if path.relative_to(base).parts[0] in HIDDEN_DIRS:
        return None
    return path


PLOT_SUFFIXES = ('.png', '.jpg', '.jpeg')
PLOT_DIRS = ('val', 'train')  # the Validate step writes "val". Training writes "train".


def _plot_files(run):
    """The plot images of a run, newest folder first: ["val/BoxPR_curve.png", ...]."""
    if not run.run_dir:
        return []
    found = []
    for folder in PLOT_DIRS:
        base = Path(run.run_dir) / folder
        try:
            names = sorted(p.name for p in base.iterdir() if p.is_file() and p.suffix.lower() in PLOT_SUFFIXES)
        except OSError:
            continue
        found += [f'{folder}/{name}' for name in names]
    return found


@api_view(['POST'])
def run_validate(request, pk):
    """Validate the weights of a finished run (again). The trainer does it on a free GPU."""
    denied = _forbidden(request)
    if denied:
        return denied
    with transaction.atomic():
        try:
            run = TrainingRun.objects.select_for_update().get(pk=pk)
        except TrainingRun.DoesNotExist:
            raise Http404
        blocker = training.validation_blocker(run)
        if blocker:
            return _error(blocker)
        training.request_validation(run)
    return Response(run_json(_get_run(pk), detail=True))


@api_view(['POST'])
def run_register(request, pk):
    """Add the weights of a run to the Models page, so batches can use it for inference.

    Body: {"name", "version", "description", "weights": "best" | "last"}.
    The file is copied, so the model stays when the run is deleted later.
    """
    denied = _forbidden(request)
    if denied:
        return denied
    run = _get_run(pk)
    if run.status in TrainingRun.ACTIVE_STATUSES:
        return _error('This run is still going. Wait until it ends, or stop it first.')
    name = str(request.data.get('name') or '').strip()
    version = str(request.data.get('version') or '').strip()
    description = str(request.data.get('description') or '').strip()
    which = 'last' if request.data.get('weights') == 'last' else 'best'
    if not name or not version:
        return _error('Give the model a name and a version.')
    if len(name) > 255 or len(version) > 50:
        return _error('The name can have 255 characters and the version 50.')
    if YOLOModel.objects.filter(name=name, version=version).exists():
        return _error(f'The model "{name}" already has a version {version}. Choose another version.')
    source = _run_file(run, f'train/weights/{which}.pt')
    if source is None:
        return _error(f'This run has no {which}.pt file.')

    models_dir = Path(settings.MEDIA_ROOT) / 'yolo_models'
    models_dir.mkdir(parents=True, exist_ok=True)
    safe = lambda text: re.sub(r'[^a-zA-Z0-9_.-]', '_', text)
    file_name = f'{safe(name)}_v{safe(version)}.pt'
    counter = 1
    while (models_dir / file_name).exists():
        file_name = f'{safe(name)}_v{safe(version)}_{counter}.pt'
        counter += 1
    target = models_dir / file_name
    try:
        shutil.copyfile(source, target)
    except OSError as e:
        return _error(f'The file could not be copied: {e}', status=500)

    classes = [c.get('name') for c in (run.snapshot or {}).get('classes') or [] if c.get('name')]
    model = YOLOModel.objects.create(
        name=name, version=version, description=description, file_path=str(target), file_name=file_name,
        file_size=target.stat().st_size, model_type='pt', uploaded_by=request.user, is_active=True,
        class_names=classes, source_run=run, task=training.task_of_config(run.config),
    )
    return Response({'id': model.id, 'name': model.name, 'version': model.version,
                     'is_active': model.is_active, 'file_name': model.file_name}, status=201)


@api_view(['GET'])
def run_files(request, pk):
    denied = _forbidden(request)
    if denied:
        return denied
    run = _get_run(pk)
    files = []
    base = Path(run.run_dir) if run.run_dir else None
    if base and base.is_dir():
        for root, dirs, names in os.walk(base):
            dirs[:] = [d for d in dirs if not (Path(root) == base and d in HIDDEN_DIRS)]
            for name in names:
                path = Path(root) / name
                try:
                    stat = path.stat()
                except OSError:
                    continue
                files.append({'path': str(path.relative_to(base)), 'size': stat.st_size,
                              'modified_at': dt.datetime.fromtimestamp(stat.st_mtime, dt.timezone.utc)})
    files.sort(key=lambda f: f['path'])
    return Response(files)


@api_view(['GET'])
def run_file(request, pk, path):
    denied = _forbidden(request)
    if denied:
        return denied
    run = _get_run(pk)
    target = _run_file(run, path)
    if target is None:
        raise Http404
    inline = target.suffix.lower() in ('.png', '.jpg', '.jpeg', '.csv', '.yaml', '.json', '.log', '.txt')
    return FileResponse(open(target, 'rb'), as_attachment=not inline, filename=target.name)


# ---------------------------------------------------------------- compute

@api_view(['GET'])
def compute(request):
    denied = _forbidden(request)
    if denied:
        return denied
    now = timezone.now()
    beat = training.read_heartbeat() or {}
    alive = False
    if beat.get('time'):
        try:
            age = (now - dt.datetime.fromisoformat(beat['time'])).total_seconds()
            alive = age < TRAINER_STALE_SECONDS
        except (TypeError, ValueError):
            alive = False
    since = now - dt.timedelta(hours=24)
    active = TrainingRun.objects.filter(status__in=['running', 'stopping']).select_related('job', 'created_by')
    recent = (TrainingRun.objects.filter(status__in=TrainingRun.FINISHED_STATUSES, finished_at__gte=since,
                                         started_at__isnull=False)
              .select_related('job', 'created_by'))
    queue = (TrainingRun.objects.filter(status='queued').select_related('job', 'created_by')
             .order_by('-priority', 'queued_at', 'id'))
    groups = ProjectGroups()
    response = Response({
        'server_time': now,
        'trainer': {'alive': alive, 'time': beat.get('time'), 'started_at': beat.get('started_at')},
        'gpus': beat.get('gpus', []) if alive else [],
        'allowed_gpus': beat.get('allowed_gpus', []),
        'cpu_only': bool(beat.get('cpu_only')),
        'no_gpu': alive and bool(beat.get('no_gpu')),
        'running': [run_json(r, groups=groups) for r in active],
        'recent': [run_json(r, groups=groups) for r in recent],
        'queue': [run_json(r, groups=groups) for r in queue],
    })
    response['Cache-Control'] = 'no-store'
    return response
