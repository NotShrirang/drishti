"""The tools of the MCP server.

Every tool calls the normal REST API with a short token of the signed-in user. So the
same role checks and rules apply as in the web app: a data admin can not start training,
a run that is running can not be started twice, and so on.

Tools that change something have read_only_hint=False, so clients ask before they use
them. Nothing here deletes data or manages users. Every call is written to McpCallLog.
"""
import asyncio
import functools
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

from core.models import McpCallLog
from .oauth import db, mint_api_token

API_TIMEOUT_SECONDS = 60
# What a log row keeps of the arguments.
LOG_ARGS_CHARS = 4000

READ = ToolAnnotations(read_only_hint=True, destructive_hint=False, open_world_hint=False)
CHANGE = ToolAnnotations(read_only_hint=False, destructive_hint=False, open_world_hint=False)
# Changes that throw something away (for example old AI admin results).
RISKY = ToolAnnotations(read_only_hint=False, destructive_hint=True, open_world_hint=False)


def api_base():
    return os.environ.get('MCP_API_URL', 'http://backend:8000').rstrip('/')


def _request(token, method, path, body=None, query=None):
    """One call to the REST API. Runs in a worker thread: it has no database access."""
    url = f'{api_base()}{path}'
    if query:
        url += '?' + urllib.parse.urlencode({k: v for k, v in query.items() if v is not None})
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        'Authorization': f'Bearer {token}', 'Content-Type': 'application/json', 'Accept': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=API_TIMEOUT_SECONDS) as resp:
            raw = resp.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        try:
            detail = json.loads(e.read() or b'{}')
        except ValueError:
            detail = {}
        message = detail.get('error') or detail.get('detail') if isinstance(detail, dict) else None
        if not message:
            message = json.dumps(detail)[:500] if detail else e.reason
        raise ToolError(f'Drishti said no ({e.code}): {message}')
    except urllib.error.URLError as e:
        raise ToolError(f'Drishti API not reachable: {e.reason}')


class Caller:
    """The signed-in user of the current tool call."""

    def __init__(self):
        token = get_access_token()
        if token is None or not token.subject:
            raise ToolError('Not signed in.')
        self.user_id = int(token.subject)
        self.grant_id = (token.claims or {}).get('grant')

    async def _token(self):
        token, _ = await db(mint_api_token)(self.user_id)
        return token

    async def get(self, path, **query):
        return await asyncio.to_thread(_request, await self._token(), 'GET', path, None, query)

    async def send(self, method, path, body):
        return await asyncio.to_thread(_request, await self._token(), method, path, body)


def logged(fn):
    """Write each call to McpCallLog, with its time and its error if any."""
    @functools.wraps(fn)
    async def wrapper(*args, **kwargs):
        started = time.monotonic()
        token = get_access_token()
        ok, error = True, ''
        try:
            return await fn(*args, **kwargs)
        except Exception as e:
            ok, error = False, str(e)[:2000]
            raise
        finally:
            args_text = json.dumps(kwargs, default=str)
            if len(args_text) > LOG_ARGS_CHARS:
                logged_args = {'truncated': args_text[:LOG_ARGS_CHARS]}
            else:
                logged_args = json.loads(args_text)
            await db(McpCallLog.objects.create)(
                user_id=int(token.subject) if token and token.subject else None,
                grant_id=(token.claims or {}).get('grant') if token else None,
                tool=fn.__name__, arguments=logged_args, ok=ok, error=error,
                duration_ms=int((time.monotonic() - started) * 1000))
    return wrapper


def dump(value):
    return json.dumps(value, default=str, separators=(',', ':'))


def _pick(row, keys):
    return {k: row.get(k) for k in keys if k in row}


def _merge(base, changes):
    """Deep merge of dicts: values in "changes" win, nested dicts are merged."""
    out = dict(base or {})
    for key, value in (changes or {}).items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = _merge(out[key], value)
        else:
            out[key] = value
    return out


RUN_KEYS = ('id', 'job', 'job_name', 'number', 'status', 'stop_requested', 'gpu_ids', 'epoch', 'epochs',
            'best', 'error_message', 'created_by_name', 'queued_at', 'started_at', 'finished_at',
            'duration_seconds', 'task')


def register(server):
    """Add all tools to the MCPServer."""

    # ------------------------------------------------------------ data

    @server.tool(annotations=READ)
    @logged
    async def list_projects() -> str:
        """All projects with their task type (detection or classification), number of batches and image counts."""
        rows = await Caller().get('/api/projects/')
        return dump([_pick(r, ('id', 'name', 'task_type', 'batch_count', 'total_images', 'annotated_images',
                               'verified_images', 'progress_percentage')) for r in rows])

    @server.tool(annotations=READ)
    @logged
    async def list_batches(project_id: int | None = None) -> str:
        """Batches with their status and image counts. Give project_id to see only the batches of one project."""
        rows = await Caller().get('/api/batches/')
        if isinstance(rows, dict):
            rows = rows.get('results', [])
        if project_id is not None:
            rows = [r for r in rows if r.get('project') == project_id]
        return dump([_pick(r, ('id', 'name', 'project', 'project_name', 'task_type', 'status', 'total_images',
                               'annotated_images', 'verified_images', 'qa_issues', 'batch_type')) for r in rows])

    @server.tool(annotations=READ)
    @logged
    async def get_batch(batch_id: int) -> str:
        """One batch: image counts per status, and per class the number of boxes (instances) and images."""
        stats = await Caller().get(f'/api/batches/{batch_id}/stats/')
        batch = stats.get('batch', {})
        quality = stats.get('quality_stats') or {}
        return dump({
            'batch': _pick(batch, ('id', 'name', 'project', 'project_name', 'task_type', 'status', 'total_images',
                                   'annotated_images', 'verified_images', 'batch_type', 'created_at')),
            'statuses': stats.get('status_distribution'),
            'classes': stats.get('class_distribution'),
            'quality': _pick(quality, ('total_annotations', 'total_issues', 'issue_rate', 'blurry', 'pixelated',
                                       'small_object')),
        })

    @server.tool(annotations=READ)
    @logged
    async def get_image_history(image_id: int) -> str:
        """Every change to one image, newest first: who, from which app and device, the action,
        the status / review / class / boxes before and after, and the outcome. Outcomes other
        than "applied" are changes the server refused: duplicate (a retry), stale (a late copy
        of an older change), overtaken (made on an old view after someone else changed the
        image) and ignored (a status move the rules do not allow)."""
        return dump(await Caller().get(f'/api/images/{image_id}/history/'))

    # ------------------------------------------------------------ training: look

    @server.tool(annotations=READ)
    @logged
    async def training_options(template: str = 'yolo_detect') -> str:
        """What a training job can use: templates, parameters, the default config, start models, and the
        projects and batches with data. template is "yolo_detect" for box models or "yolo_classify" for classifiers.
        Read this before create_training_job."""
        return dump(await Caller().get('/api/training/options/', template=template))

    @server.tool(annotations=READ)
    @logged
    async def list_training_jobs() -> str:
        """All training jobs (saved recipes) with their latest runs."""
        rows = await Caller().get('/api/training/jobs/')
        return dump([_pick(r, ('id', 'name', 'group', 'task', 'template', 'gpu_count', 'priority', 'description',
                               'recent_runs', 'last_run_at')) for r in rows])

    @server.tool(annotations=READ)
    @logged
    async def get_training_job(job_id: int) -> str:
        """One training job with its full config and all its runs."""
        job = await Caller().get(f'/api/training/jobs/{job_id}/')
        job['runs'] = [_pick(r, RUN_KEYS) for r in job.get('runs', [])]
        return dump(job)

    @server.tool(annotations=READ)
    @logged
    async def list_training_runs(job_id: int | None = None, status: str | None = None) -> str:
        """Training runs, newest first (at most 200). Filter by job_id, and by status: queued, running,
        stopping, succeeded, failed, stopped (several with commas)."""
        rows = await Caller().get('/api/training/runs/', job=job_id, status=status)
        return dump([_pick(r, RUN_KEYS) for r in rows])

    @server.tool(annotations=READ)
    @logged
    async def get_training_run(run_id: int, all_epochs: bool = False) -> str:
        """One run: status, config, data snapshot (images per class), the numbers of the last epochs
        (all of them with all_epochs), and the validation of the best weights: totals, per class
        precision, recall, F1 or mAP, and the confusion matrix (rows are the predicted class, columns
        the true class)."""
        run = await Caller().get(f'/api/training/runs/{run_id}/')
        metrics = run.get('metrics') or []
        validation = run.get('validation') or {}
        validation.pop('curves', None)
        out = _pick(run, RUN_KEYS + ('config', 'steps', 'has_weights', 'can_resume', 'can_validate', 'models'))
        out['snapshot'] = run.get('snapshot')
        out['metrics'] = metrics if all_epochs else metrics[-5:]
        out['epochs_logged'] = len(metrics)
        out['validation'] = validation
        return dump(out)

    @server.tool(annotations=READ)
    @logged
    async def get_training_log(run_id: int, last_chars: int = 6000) -> str:
        """The end of a run's training log, for example to see why it failed."""
        log = await Caller().get(f'/api/training/runs/{run_id}/logs/')
        text = log.get('text', '')
        return text[-max(200, min(last_chars, 60000)):]

    @server.tool(annotations=READ)
    @logged
    async def training_status() -> str:
        """The trainer: whether it is on, each GPU's memory and use, and the runs that are running, queued
        or finished in the last 24 hours."""
        data = await Caller().get('/api/training/compute/')
        for key in ('running', 'recent', 'queue'):
            data[key] = [_pick(r, RUN_KEYS) for r in data.get(key, [])]
        return dump(data)

    @server.tool(annotations=READ)
    @logged
    async def preview_training_data(data: dict[str, Any]) -> str:
        """How many images and boxes per class a training job would get, without saving anything. "data" is
        the "data" part of a job config (see training_options for its fields). For a classifier it must
        have "task": "classify"."""
        return dump(await Caller().send('POST', '/api/training/preview/', {'data': data}))

    # ------------------------------------------------------------ training: change

    @server.tool(annotations=CHANGE)
    @logged
    async def create_training_job(name: str, template: str, config: dict[str, Any], gpu_count: int = 1,
                                  priority: int = 0, description: str = '') -> str:
        """Save a new training job. It does not start a run: use start_training_run for that.
        template is "yolo_detect" or "yolo_classify". config has "data", "model" and "params"; start from
        default_config of training_options."""
        job = await Caller().send('POST', '/api/training/jobs/', {
            'name': name, 'template': template, 'config': config, 'gpu_count': gpu_count,
            'priority': priority, 'description': description})
        return dump(_pick(job, ('id', 'name', 'task', 'gpu_count', 'priority', 'config')))

    @server.tool(annotations=CHANGE)
    @logged
    async def update_training_job(job_id: int, config_changes: dict[str, Any] | None = None, name: str | None = None,
                                  description: str | None = None, gpu_count: int | None = None,
                                  priority: int | None = None) -> str:
        """Change a training job. config_changes is merged into the current config, so give only what
        changes, for example {"data": {"batch_ids": [1, 2]}, "params": {"epochs": 80}}. Lists are replaced
        as a whole. Runs that already ran keep their own config."""
        caller = Caller()
        body = {}
        if config_changes:
            job = await caller.get(f'/api/training/jobs/{job_id}/')
            body['config'] = _merge(job.get('config'), config_changes)
        for key, value in (('name', name), ('description', description), ('gpu_count', gpu_count),
                           ('priority', priority)):
            if value is not None:
                body[key] = value
        if not body:
            raise ToolError('Nothing to change.')
        job = await caller.send('PATCH', f'/api/training/jobs/{job_id}/', body)
        return dump(_pick(job, ('id', 'name', 'gpu_count', 'priority', 'description', 'config')))

    @server.tool(annotations=CHANGE)
    @logged
    async def clone_training_job(job_id: int, name: str) -> str:
        """Copy a training job under a new name, to try changes without touching the old one."""
        job = await Caller().send('POST', f'/api/training/jobs/{job_id}/clone/', {'name': name})
        return dump(_pick(job, ('id', 'name', 'config')))

    @server.tool(annotations=CHANGE)
    @logged
    async def start_training_run(job_id: int, config_changes: dict[str, Any] | None = None,
                                 gpu_count: int | None = None, priority: int | None = None) -> str:
        """Queue a new run of a job. The trainer starts it when enough GPUs are free. config_changes apply
        to this run only, not to the job."""
        body = {'config': config_changes or {}}
        if gpu_count is not None:
            body['gpu_count'] = gpu_count
        if priority is not None:
            body['priority'] = priority
        run = await Caller().send('POST', f'/api/training/jobs/{job_id}/run/', body)
        return dump(_pick(run, RUN_KEYS))

    @server.tool(annotations=CHANGE)
    @logged
    async def stop_training_run(run_id: int) -> str:
        """Stop a queued or running run. Its last checkpoint is kept, so it can be resumed later."""
        run = await Caller().send('POST', f'/api/training/runs/{run_id}/stop/', {})
        return dump(_pick(run, RUN_KEYS))

    @server.tool(annotations=CHANGE)
    @logged
    async def retry_training_run(run_id: int, resume: bool = False, same_data: bool = False) -> str:
        """Run a finished run again as a new run. resume continues from its last checkpoint. same_data uses
        its data snapshot again instead of reading the batches again."""
        run = await Caller().send('POST', f'/api/training/runs/{run_id}/retry/',
                                  {'resume': resume, 'same_data': same_data})
        return dump(_pick(run, RUN_KEYS))

    @server.tool(annotations=CHANGE)
    @logged
    async def validate_training_run(run_id: int) -> str:
        """Check the best weights of a finished run on its validation images again. The trainer does it on a
        free GPU. Read the result later with get_training_run."""
        run = await Caller().send('POST', f'/api/training/runs/{run_id}/validate/', {})
        return dump(_pick(run, RUN_KEYS + ('can_validate',)))

    @server.tool(annotations=CHANGE)
    @logged
    async def register_run_model(run_id: int, name: str, version: str, description: str = '',
                                 weights: str = 'best') -> str:
        """Put the weights of a finished run on the Models page, so auto annotation and crops can use them.
        weights is "best" or "last"."""
        return dump(await Caller().send('POST', f'/api/training/runs/{run_id}/register/', {
            'name': name, 'version': version, 'description': description, 'weights': weights}))

    # ------------------------------------------------------------ crops

    @server.tool(annotations=READ)
    @logged
    async def crop_options() -> str:
        """What a crop job can use: crop styles, image statuses, detection models, the detection batches to
        read and the classification projects to save into."""
        return dump(await Caller().get('/api/crops/options/'))

    @server.tool(annotations=READ)
    @logged
    async def preview_crops(options: dict[str, Any]) -> str:
        """How many crops per class a crop job would make, without making them. options: batch_ids,
        statuses, source ("annotations" or "model"), model_id, confidence, style, padding, size, min_side,
        skip_classes, label_state. See crop_options."""
        result = await Caller().send('POST', '/api/crops/preview/', {'options': options, 'samples': False})
        result.pop('samples', None)
        return dump(result)

    @server.tool(annotations=CHANGE)
    @logged
    async def create_crop_job(options: dict[str, Any], batch_name: str, project_id: int | None = None,
                              project_name: str | None = None) -> str:
        """Cut the boxes of detection batches into a new batch of a classification project. Give project_id
        of an existing classification project, or project_name for a new one. The work runs in the
        background: watch the new batch with get_batch. Run preview_crops first."""
        return dump(await Caller().send('POST', '/api/crops/', {
            'options': options, 'batch_name': batch_name, 'project_id': project_id, 'project_name': project_name}))

    # ------------------------------------------------------------ AI admin

    @server.tool(annotations=READ)
    @logged
    async def ai_admin_status() -> str:
        """The AI admin: whether the judge model runs and on which GPU, the queue, what it decided in the last
        hour and day, open tickets, and the mode and rules of each project and batch."""
        return dump(await Caller().get('/api/ai-admin/status/'))

    @server.tool(annotations=CHANGE)
    @logged
    async def set_ai_judge(on: bool) -> str:
        """Turn the judge model of the AI admin on or off. On, it takes a GPU share while it runs."""
        status = await Caller().send('POST', '/api/ai-admin/judge/', {'on': on})
        return dump(status.get('judge', status))

    @server.tool(annotations=CHANGE)
    @logged
    async def set_ai_admin_batch(batch_id: int, mode: str | None = None, rules: str | None = None) -> str:
        """Set what the AI admin does in one detection batch. mode: "off", "shadow" (only records what it
        would do) or "live" (verifies and flags images). rules: extra checking rules for the judge, as text."""
        body = {}
        if mode is not None:
            body['mode'] = mode
        if rules is not None:
            body['rules'] = rules
        if not body:
            raise ToolError('Give a mode or rules.')
        return dump(await Caller().send('PATCH', f'/api/ai-admin/batches/{batch_id}/', body))

    @server.tool(annotations=RISKY)
    @logged
    async def ai_admin_recheck(project_id: int, batch_id: int | None = None, dry_run: bool = True) -> str:
        """Make the AI admin check the images of a project (or one batch) again. With dry_run (the default)
        it only counts. Without it, its live changes on these images are taken back and its old results
        removed, then it checks them again."""
        return dump(await Caller().send('POST', '/api/ai-admin/recheck/', {
            'project': project_id, 'batch': batch_id, 'dry_run': dry_run}))
