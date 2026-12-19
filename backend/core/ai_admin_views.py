"""API of the "AI Verification" page. For super admins, ML engineers and data admins.

GET   /api/ai-admin/status/            the judge model, the worker, GPUs, counters, projects, alerts
POST  /api/ai-admin/judge/             {"on": true | false}  the on/off switch of the judge model
PATCH /api/ai-admin/projects/{id}/     {"mode": ..., "rules": "...", "resume": true}  "mode" sets all its batches
PATCH /api/ai-admin/batches/{id}/      {"mode": "off" | "shadow" | "live", "rules": "..."}  the switch of one batch
GET   /api/ai-admin/live/              what the AI admin does right now (?after=<last event id>)
GET   /api/ai-admin/presence/          the image the AI admin is on right now, per work place (?batch=)
GET   /api/ai-admin/decisions/         the decisions, newest first (?project= ?batch= ?verdict= ?mode= ?page=)
GET   /api/ai-admin/decisions/{id}/    one decision with its checks and the steps of the judge
GET   /api/ai-admin/frames/            the frames around an image, with their verdicts (?image=)
POST  /api/ai-admin/undo/              take back live decisions ({"project", "from", "to", "dry_run"})
GET   /api/ai-admin/compare/           AI decisions against what people decided (?project=)

The worker does the work. See core/ai_admin/ and core/management/commands/ai_admin.py.
"""
import datetime as dt

from django.core.cache import cache
from django.db.models import Count, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .ai_admin import review, store
from .models import (AIAdminEvent, AIAdminState, AITicket, Batch, BoxFix, FrameNode, Image, Notification, Project,
                     ReviewDecision)

ADMIN_ROLES = {'super_admin', 'ml_engineer', 'data_admin'}
# The worker writes its heartbeat every 5 seconds.
WORKER_STALE_SECONDS = 30
PAGE_SIZE = 30
MODES = {'off', 'shadow', 'live'}
# The judge reads the first 3000 characters of the rules (see judge.py). More is not saved.
RULES_MAX = 3000


def _forbidden(request):
    if getattr(request.user, 'role', None) not in ADMIN_ROLES:
        return Response({'error': 'Only admins can use the AI admin.'}, status=403)
    return None


def _error(message, status=400):
    return Response({'error': message}, status=status)


def _image_url(image):
    """A direct link to a picture in R2, or None. Without it the page uses /images/{id}/serve/."""
    if image is not None and image.s3_key:
        from core.storage import r2_storage
        return r2_storage.generate_presigned_url(image.s3_key)
    return None


def _label(verdict, source):
    """The name of a decision for people. A copied "verified" has its own name."""
    if source == 'similarity':
        return 'Verified by similarity' if verdict == 'verified' else 'Flagged by similarity'
    return {'verified': 'Verified by AI', 'flagged': 'Flagged by AI', 'unsure': 'Recheck asked by AI',
            'needs_human': 'Needs a human'}.get(verdict, verdict)


def decision_json(decision, detail=False):
    out = {
        'id': decision.id, 'image': decision.image_id, 'filename': decision.image.filename,
        'batch': decision.batch_id, 'batch_name': decision.batch.name,
        'project': decision.project_id, 'mode': decision.mode,
        'verdict': decision.verdict, 'source': decision.source, 'label': _label(decision.verdict, decision.source),
        'reason': decision.reason, 'round': decision.round, 'applied': decision.applied,
        'reverted': decision.reverted_at is not None, 'audit': decision.audit, 'audit_agrees': decision.audit_agrees,
        'key_frame': decision.key_frame_id, 'seconds': decision.seconds, 'created_at': decision.created_at,
        'ai_status': decision.image.ai_status,
    }
    if detail:
        image = decision.image
        states, current = review.box_states(decision)
        fixes = decision.fixes.select_related('annotator', 'applied_by')
        tickets = image.ai_tickets.select_related('image', 'raised_by', 'resolved_by', 'fix')
        out.update({
            # One entry per box with its colour group, and what was accepted so far.
            'box_states': states, 'current': current,
            'fixes': [review.fix_json(f) for f in fixes],
            'tickets': [review.ticket_json(t) for t in tickets[:20]],
            'missed': (decision.checks.get('judge') or {}).get('missed_objects') or [],
            'ai_status': image.ai_status, 'ai_tag': store.ai_tag(image),
            'annotator': image.annotated_by.username if image.annotated_by_id else '',
            'applied_by': decision.applied_by.username if decision.applied_by_id else '',
            'can_decide': image.status == 'annotated' and image.verification_status in ('pending', 'rectified'),
            'checks': decision.checks, 'trace': decision.trace, 'model': decision.model,
            'image_url': _image_url(image), 'width': image.width, 'height': image.height,
            'status': image.status, 'verification_status': image.verification_status,
            'boxes': _boxes(image.id),
            'boxes_changed': store.boxes_hash(store.load_boxes([image.id])[image.id]) != decision.boxes_hash,
            'key_frame_name': decision.key_frame.filename if decision.key_frame_id and decision.key_frame else '',
        })
    return out


def _boxes(image_id):
    return [{'id': b.id, 'class_name': b.class_name, 'corners': b.corners()}
            for b in store.load_boxes([image_id])[image_id]]


# ---------------------------------------------------------------- status and switches

def _counters(since):
    rows = (ReviewDecision.objects.filter(created_at__gte=since)
            .values('verdict', 'source').annotate(n=Count('id')))
    out = {'checked': 0, 'verified': 0, 'flagged': 0, 'unsure': 0, 'needs_human': 0, 'similar': 0}
    for row in rows:
        out['checked'] += row['n']
        out[row['verdict']] = out.get(row['verdict'], 0) + row['n']
        if row['source'] == 'similarity':
            out['similar'] += row['n']
    flags = out['flagged'] + out['unsure'] + out['needs_human']
    out['flag_rate'] = round(flags / out['checked'], 4) if out['checked'] else None
    return out


def _waiting(batch):
    """How many images of a batch wait. Counted at most every 10 seconds per batch: the
    page asks every few seconds, and this count reads many rows."""
    key = f'ai_admin_waiting:{batch.id}:{batch.ai_review_mode}'
    waiting = cache.get(key)
    if waiting is None:
        waiting = store.candidates(batch, batch.ai_review_mode).count()
        cache.set(key, waiting, 10)
    return waiting


def _batch_row(batch):
    return {'id': batch.id, 'name': batch.name, 'mode': batch.ai_review_mode, 'rules': batch.ai_review_rules,
            'images': batch.total_images,
            'waiting': _waiting(batch) if batch.ai_review_mode != 'off' else None}


def _project_row(project, batches):
    """A project on the page, with its batches. "mode" is the mode of its batches, or 'mixed'."""
    rows = [_batch_row(batch) for batch in batches]
    modes = {row['mode'] for row in rows}
    on = [row for row in rows if row['mode'] != 'off']
    return {'id': project.id, 'name': project.name,
            'mode': 'mixed' if len(modes) > 1 else (modes.pop() if modes else 'off'),
            'rules': project.ai_review_rules, 'paused': project.ai_review_paused,
            'waiting': sum(row['waiting'] or 0 for row in on) if on else None,
            'batches': rows}


@api_view(['GET'])
def status(request):
    denied = _forbidden(request)
    if denied:
        return denied
    return Response(_status())


def _status():
    now = timezone.now()
    state = AIAdminState.get()
    alive = bool(state.worker_seen_at and (now - state.worker_seen_at).total_seconds() < WORKER_STALE_SECONDS)
    info = state.worker_info or {}
    day = _counters(now - dt.timedelta(hours=24))
    hour = _counters(now - dt.timedelta(hours=1))
    recent = ReviewDecision.objects.filter(created_at__gte=now - dt.timedelta(minutes=10)).count()

    projects, alerts = [], []
    by_project = {}
    for batch in Batch.objects.filter(is_deleted=False, project__is_deleted=False,
                                      project__task_type='detection').order_by('name'):
        by_project.setdefault(batch.project_id, []).append(batch)
    for project in Project.objects.filter(is_deleted=False, task_type='detection').order_by('name'):
        if project.ai_review_paused:
            alerts.append({'level': 'error', 'text': f'{project.name}: {project.ai_review_paused}'})
        projects.append(_project_row(project, by_project.get(project.id, [])))

    if not alive:
        alerts.append({'level': 'error', 'text': 'The AI admin worker is not running. Nothing is checked.'})
    # A jump of the flag rate: the last hour against the last day.
    if hour['checked'] >= 50 and day['flag_rate'] is not None and hour['flag_rate'] is not None \
            and hour['flag_rate'] > max(0.15, 2 * day['flag_rate']):
        alerts.append({'level': 'warning',
                       'text': f"The flag rate jumped: {round(hour['flag_rate'] * 100)}% in the last hour, "
                               f"{round(day['flag_rate'] * 100)}% over the last day."})
    audits = ReviewDecision.objects.filter(audit=True, audit_agrees__isnull=False).aggregate(
        total=Count('id'), wrong=Count('id', filter=Q(audit_agrees=False)))
    if audits['total'] >= 20 and audits['wrong'] / audits['total'] > 0.1:
        alerts.append({'level': 'warning',
                       'text': f"Copying verdicts to similar frames is wrong too often: {audits['wrong']} of "
                               f"{audits['total']} audited copies disagree with the judge."})

    return {
        'server_time': now,
        'judge': {'wanted': state.judge_wanted, 'status': state.judge_status, 'message': state.judge_message,
                  'gpu_index': state.gpu_index, 'gpu_mode': state.gpu_mode, 'started_at': state.judge_started_at},
        'worker': {'alive': alive, 'seen_at': state.worker_seen_at, 'slots': info.get('slots'),
                   'group': info.get('group') if alive else None, 'started_at': info.get('started_at')},
        'gpus': info.get('gpus', []) if alive else [],
        'queue': sum(p['waiting'] or 0 for p in projects),
        'last_day': day, 'last_hour': hour, 'per_minute': round(recent / 10, 1),
        'audits': audits, 'projects': projects, 'alerts': alerts,
        'tickets_open': AITicket.objects.filter(status='open').count(),
    }


@api_view(['POST'])
def judge(request):
    denied = _forbidden(request)
    if denied:
        return denied
    on = bool(request.data.get('on'))
    state = AIAdminState.get()
    fields = {'judge_wanted': on}
    # A failed start stays failed until someone uses the switch. Any use clears it.
    if state.judge_status == 'failed':
        fields.update(judge_status='off', judge_message='')
    AIAdminState.objects.filter(pk=1).update(**fields)
    return Response(_status())


@api_view(['PATCH'])
def project(request, pk):
    denied = _forbidden(request)
    if denied:
        return denied
    row = Project.objects.filter(pk=pk, is_deleted=False).first()
    if row is None:
        return _error('Project not found.', 404)
    if row.task_type != 'detection':
        return _error('The AI admin only checks detection projects for now.')
    fields = []
    if 'mode' in request.data:
        # The mode lives on the batches. Here it is set for all batches of the project at once.
        mode = request.data['mode']
        if mode not in MODES:
            return _error('The mode must be off, shadow or live.')
        Batch.objects.filter(project=row, is_deleted=False).update(ai_review_mode=mode)
        row.ai_review_paused = ''
        fields.append('ai_review_paused')
    if 'rules' in request.data:
        row.ai_review_rules = str(request.data['rules'] or '')[:RULES_MAX]
        fields.append('ai_review_rules')
    if request.data.get('resume'):
        row.ai_review_paused = ''
        fields.append('ai_review_paused')
    if fields:
        # "updated_at" also moves: the guardrail counts only decisions made after it.
        row.save(update_fields=list(set(fields)) + ['updated_at'])
    return Response({'id': row.id, 'mode': store.project_mode(row), 'rules': row.ai_review_rules,
                     'paused': row.ai_review_paused})


@api_view(['PATCH'])
def batch(request, pk):
    """Set what the AI admin does in one batch. Body: {"mode": off | shadow | live, "rules": text}, both optional."""
    denied = _forbidden(request)
    if denied:
        return denied
    row = Batch.objects.filter(pk=pk, is_deleted=False, project__is_deleted=False).select_related('project').first()
    if row is None:
        return _error('Batch not found.', 404)
    if row.project.task_type != 'detection':
        return _error('The AI admin only checks detection projects for now.')
    fields = []
    if 'mode' in request.data:
        mode = request.data['mode']
        if mode not in MODES:
            return _error('The mode must be off, shadow or live.')
        row.ai_review_mode = mode
        fields.append('ai_review_mode')
        if mode == 'live':
            # A fresh start for the guardrail of the project, like "resume".
            row.project.ai_review_paused = ''
            row.project.save(update_fields=['ai_review_paused', 'updated_at'])
    if 'rules' in request.data:
        row.ai_review_rules = str(request.data['rules'] or '')[:RULES_MAX]
        fields.append('ai_review_rules')
    if fields:
        row.save(update_fields=fields)
    return Response({'id': row.id, 'mode': row.ai_review_mode, 'rules': row.ai_review_rules})


# ---------------------------------------------------------------- live view

@api_view(['GET'])
def live(request):
    """The steps of the AI admin since event "after". Without "after": the last 80 steps."""
    denied = _forbidden(request)
    if denied:
        return denied
    try:
        after = int(request.query_params.get('after', 0))
    except ValueError:
        after = 0
    if after > 0:
        events = list(AIAdminEvent.objects.filter(id__gt=after).order_by('id')[:400])
    else:
        events = list(AIAdminEvent.objects.order_by('-id')[:80])[::-1]
    opened = {e.image_id for e in events if e.kind == 'open' and e.image_id}
    keys = dict(Image.objects.filter(id__in=opened).exclude(s3_key__isnull=True).exclude(s3_key='')
                .values_list('id', 's3_key')) if opened else {}
    out = []
    for event in events:
        data = dict(event.data or {})
        if event.kind == 'open' and event.image_id in keys:
            from core.storage import r2_storage
            data['image_url'] = r2_storage.generate_presigned_url(keys[event.image_id])
        out.append({'id': event.id, 'slot': event.slot, 'kind': event.kind, 'image': event.image_id,
                    'batch': event.batch_id, 'data': data, 'at': event.created_at})
    return Response({'events': out, 'last': events[-1].id if events else after, 'server_time': timezone.now()})


@api_view(['GET'])
def presence(request):
    """Which image the AI admin is on right now, per work place. For the markers on other pages."""
    denied = _forbidden(request)
    if denied:
        return denied
    events = AIAdminEvent.objects.filter(created_at__gte=timezone.now() - dt.timedelta(seconds=20),
                                         image_id__isnull=False)
    if request.query_params.get('batch'):
        events = events.filter(batch_id=request.query_params['batch'])
    latest = {}
    for event in events.order_by('id').only('slot', 'image_id', 'batch_id', 'kind'):
        latest[event.slot] = event
    return Response({'slots': [{'slot': slot, 'image': e.image_id, 'batch': e.batch_id}
                               for slot, e in sorted(latest.items())]})


@api_view(['GET'])
def frames(request):
    """The frames around one image in its sequence, for the filmstrip."""
    denied = _forbidden(request)
    if denied:
        return denied
    node = FrameNode.objects.filter(image_id=request.query_params.get('image') or 0).first()
    if node is None:
        return Response({'frames': []})
    try:
        around = min(40, max(1, int(request.query_params.get('around', 12))))
    except ValueError:
        around = 12
    nodes = list(FrameNode.objects.filter(
        batch_id=node.batch_id, sequence=node.sequence,
        position__gte=node.position - around, position__lte=node.position + around,
    ).select_related('image').order_by('position', 'image_id'))
    latest = {}
    for decision in ReviewDecision.objects.filter(image_id__in=[n.image_id for n in nodes]).order_by('id'):
        latest[decision.image_id] = decision
    out = []
    for n in nodes:
        decision = latest.get(n.image_id)
        out.append({
            'image': n.image_id, 'filename': n.image.filename, 'position': n.position,
            'image_url': _image_url(n.image), 'status': n.image.status,
            'verification_status': n.image.verification_status,
            'verdict': decision.verdict if decision else None, 'source': decision.source if decision else None,
            'decision': decision.id if decision else None,
        })
    return Response({'frames': out, 'sequence': node.sequence, 'batch': node.batch_id})


# ---------------------------------------------------------------- decisions

def _filtered(params):
    decisions = ReviewDecision.objects.all()
    if params.get('project'):
        decisions = decisions.filter(project_id=params['project'])
    if params.get('batch'):
        decisions = decisions.filter(batch_id=params['batch'])
    if params.get('mode') in ('shadow', 'live'):
        decisions = decisions.filter(mode=params['mode'])
    verdict = params.get('verdict')
    if verdict == 'similar':
        decisions = decisions.filter(source='similarity')
    elif verdict:
        decisions = decisions.filter(verdict__in=verdict.split(','))
    return decisions


@api_view(['GET'])
def decisions(request):
    denied = _forbidden(request)
    if denied:
        return denied
    try:
        page = max(1, int(request.query_params.get('page', 1)))
    except ValueError:
        page = 1
    rows = _filtered(request.query_params).select_related('image', 'batch')
    start = (page - 1) * PAGE_SIZE
    items = list(rows[start:start + PAGE_SIZE + 1])
    # How many images have each result, for the buttons above the list. The chosen result
    # is left out of this filter, so the other buttons keep their numbers.
    wide = request.query_params.copy()
    wide.pop('verdict', None)
    counts = {'total': 0}
    for row in _filtered(wide).order_by().values('verdict').annotate(n=Count('id')):
        counts[row['verdict']] = row['n']
        counts['total'] += row['n']
    return Response({'results': [decision_json(d) for d in items[:PAGE_SIZE]],
                     'page': page, 'has_more': len(items) > PAGE_SIZE, 'counts': counts})


@api_view(['GET'])
def decision_detail(request, pk):
    denied = _forbidden(request)
    if denied:
        return denied
    decision = ReviewDecision.objects.select_related('image', 'batch', 'key_frame').filter(pk=pk).first()
    if decision is None:
        return _error('Decision not found.', 404)
    return Response(decision_json(decision, detail=True))


@api_view(['POST'])
def undo(request):
    """Put images back to how they were before the AI admin changed them.

    Body: {"decision": id} for one image, or {"project": id} with optional "batch", "from"
    and "to" for many. "dry_run" only counts.
    """
    denied = _forbidden(request)
    if denied:
        return denied
    rows = ReviewDecision.objects.all()
    try:
        if request.data.get('decision'):
            rows = rows.filter(pk=int(request.data['decision']))
        elif request.data.get('project'):
            rows = rows.filter(project_id=int(request.data['project']))
            if request.data.get('batch'):
                rows = rows.filter(batch_id=int(request.data['batch']))
        else:
            return _error('Choose a project.')
    except (TypeError, ValueError):
        return _error('The project, batch and decision must be numbers.')
    for key, lookup in (('from', 'created_at__gte'), ('to', 'created_at__lte')):
        value = request.data.get(key)
        if value:
            when = parse_datetime(str(value))
            if when is None:
                return _error(f'"{key}" is not a date and time.')
            if timezone.is_naive(when):
                when = timezone.make_aware(when)
            rows = rows.filter(**{lookup: when})
    # What was accepted: a verify or flag of the image, and box fixes.
    applied = rows.filter(applied=True, reverted_at__isnull=True)
    fixes = BoxFix.objects.filter(decision__in=rows, reverted_at__isnull=True)
    if request.data.get('dry_run'):
        images = set(applied.values_list('image_id', flat=True)) | set(fixes.values_list('image_id', flat=True))
        return Response({'would_undo': len(images), 'fixes': fixes.count()})
    undone, fixes_done, skipped = review.revert_many(rows, request.user)
    return Response({'undone': undone, 'fixes': fixes_done, 'skipped': skipped})


def _detail(decision):
    return Response(decision_json(ReviewDecision.objects.select_related('image', 'batch', 'key_frame')
                                  .get(pk=decision.pk), detail=True))


@api_view(['POST'])
def decision_action(request, pk):
    """Accept or take back a result of the AI admin for one image.

    Body: {"action": ...}
      "fix" with "box":         accept the fix for one box (a new class, or the box is deleted)
      "fix_all":                accept every fix of the image
      "ignore" / "unignore" with "box": the result for this box is (not) a mistake
      "revert_fix" with "fix":  take one accepted fix back
      "verify":                 verify the image, under the name of the AI admin
      "flag" with "reason":     send the image to the annotator
      "revert":                 take back everything that was accepted for this image
    Answers the decision with all its details, as GET does.
    """
    denied = _forbidden(request)
    if denied:
        return denied
    decision = ReviewDecision.objects.select_related('image', 'batch').filter(pk=pk).first()
    if decision is None:
        return _error('Decision not found.', 404)
    action = request.data.get('action')
    try:
        if action in ('fix', 'ignore', 'unignore'):
            box = int(request.data.get('box') or 0)
            if action == 'fix':
                review.apply_fix(decision, box, request.user)
            else:
                review.ignore_box(decision, box, on=action == 'ignore')
        elif action == 'fix_all':
            review.apply_all_fixes(decision, request.user)
        elif action == 'revert_fix':
            fix = BoxFix.objects.filter(pk=int(request.data.get('fix') or 0), decision=decision).first()
            if fix is None:
                return _error('Fix not found.', 404)
            review.revert_fix(fix, request.user)
        elif action in ('verify', 'flag'):
            review.apply_verdict(decision, action, request.user, str(request.data.get('reason') or ''))
        elif action == 'revert':
            review.revert_many(ReviewDecision.objects.filter(pk=decision.pk), request.user)
        else:
            return _error('Unknown action.')
    except (TypeError, ValueError):
        return _error('The box and fix must be numbers.')
    except review.ReviewError as e:
        return _error(str(e))
    return _detail(decision)


@api_view(['POST'])
def apply_verified(request):
    """Accept every "verified" test run result of a project or one batch: the images are
    verified under the name of the AI admin. Body: {"project", "batch", "dry_run"}."""
    denied = _forbidden(request)
    if denied:
        return denied
    try:
        chosen = Project.objects.filter(pk=int(request.data.get('project') or 0)).first()
        batch_id = int(request.data['batch']) if request.data.get('batch') else None
    except (TypeError, ValueError):
        return _error('The project and batch must be numbers.')
    if chosen is None:
        return _error('Choose a project.')
    return Response(review.apply_verified(chosen, batch_id, request.user, dry_run=bool(request.data.get('dry_run'))))


# ---------------------------------------------------------------- tickets

@api_view(['GET', 'POST'])
def tickets(request):
    """GET: the tickets, for admins. ?status=open (default), closed or all, and ?project.
    POST: an annotator says the AI admin was wrong. Body: {"image", "box" or "fix", "reason"}.
    """
    if request.method == 'POST':
        try:
            image = Image.objects.select_related('batch').filter(pk=int(request.data.get('image') or 0)).first()
            box_id = int(request.data['box']) if request.data.get('box') else None
            fix_id = int(request.data['fix']) if request.data.get('fix') else None
        except (TypeError, ValueError):
            return _error('The image, box and fix must be numbers.')
        if image is None or not review.can_see(request.user, image):
            return _error('Image not found.', 404)
        try:
            ticket = review.raise_ticket(image, request.user, request.data.get('reason'), box_id, fix_id)
        except review.ReviewError as e:
            return _error(str(e))
        return Response(review.ticket_json(ticket), status=201)
    denied = _forbidden(request)
    if denied:
        return denied
    rows = AITicket.objects.select_related('image', 'raised_by', 'resolved_by', 'fix',
                                           'fix__annotator', 'fix__applied_by')
    wanted = request.query_params.get('status', 'open')
    if wanted == 'open':
        rows = rows.filter(status='open')
    elif wanted == 'closed':
        rows = rows.exclude(status='open')
    if request.query_params.get('project'):
        rows = rows.filter(project_id=request.query_params['project'])
    return Response({'results': [review.ticket_json(t) for t in rows[:200]],
                     'open': AITicket.objects.filter(status='open').count()})


@api_view(['POST'])
def ticket_resolve(request, pk):
    """A data admin closes a ticket. Body: {"annotator_right": true or false, "note"}."""
    denied = _forbidden(request)
    if denied:
        return denied
    ticket = AITicket.objects.select_related('image', 'raised_by', 'fix', 'decision').filter(pk=pk).first()
    if ticket is None:
        return _error('Ticket not found.', 404)
    try:
        review.resolve_ticket(ticket, request.user, bool(request.data.get('annotator_right')),
                              str(request.data.get('note') or ''))
    except review.ReviewError as e:
        return _error(str(e))
    return Response(review.ticket_json(ticket))


# ---------------------------------------------------------------- for every user

@api_view(['GET'])
def overlay(request):
    """What the AI admin did to one image, for the annotation screen. ?image=<id>.
    Admins see every result. An annotator sees the boxes only on an image sent back to them."""
    image = Image.objects.filter(pk=request.query_params.get('image') or 0, is_active=True).first()
    if image is None:
        return _error('Image not found.', 404)
    return Response(review.overlay(image, request.user))


@api_view(['GET', 'POST'])
def notifications(request):
    """GET: the last notifications of the user and how many are unread.
    POST: mark as read. Body: {"ids": [...]} or {"all": true}."""
    mine = Notification.objects.filter(user=request.user)
    if request.method == 'POST':
        rows = mine.filter(read_at__isnull=True)
        if not request.data.get('all'):
            rows = rows.filter(pk__in=[i for i in request.data.get('ids') or [] if isinstance(i, int)])
        rows.update(read_at=timezone.now())
    return Response({
        'unread': mine.filter(read_at__isnull=True).count(),
        'results': [{'id': n.id, 'kind': n.kind, 'text': n.text, 'image': n.image_id, 'batch': n.batch_id,
                     'training_run': n.training_run_id,
                     'read': n.read_at is not None, 'created_at': n.created_at} for n in mine[:30]],
    })


@api_view(['GET'])
def stats(request):
    """Numbers of the AI admin and per annotator. An annotator only gets their own row."""
    data = review.stats(request.query_params.get('project') or None)
    if getattr(request.user, 'role', None) not in ADMIN_ROLES:
        mine = [a for a in data['annotators'] if a['user'] == request.user.id]
        return Response({'annotators': mine})
    return Response(data)


@api_view(['POST'])
def recheck(request):
    """Make the AI admin check the images of a project, or of one batch, again.

    Body: {"project": id} with optional "batch". "dry_run" only counts. Its live changes
    are taken back and its old results for these images are removed. The worker then picks
    the images up by itself, when the project is on and the judge model runs.
    """
    denied = _forbidden(request)
    if denied:
        return denied
    try:
        chosen = Project.objects.filter(pk=int(request.data.get('project') or 0)).first()
        batch_id = int(request.data['batch']) if request.data.get('batch') else None
    except (TypeError, ValueError):
        return _error('The project and batch must be numbers.')
    if chosen is None:
        return _error('Choose a project.')
    result = store.recheck(chosen, batch_id, request.user, dry_run=bool(request.data.get('dry_run')))
    # "off" tells the page that nothing will start by itself.
    modes = Batch.objects.filter(project=chosen, is_deleted=False)
    if batch_id:
        modes = modes.filter(pk=batch_id)
    modes = set(modes.values_list('ai_review_mode', flat=True)) - {'off'}
    result['mode'] = 'off' if not modes else ('live' if modes == {'live'} else 'shadow')
    return Response(result)


@api_view(['GET'])
def compare(request):
    """Shadow decisions of the AI admin against what people decided on the same images.

    "People verified" = verified by a person. "People flagged" = flagged by a person and not
    fixed yet. Only the latest shadow decision of an image counts, and only when the boxes
    did not change since.
    """
    denied = _forbidden(request)
    if denied:
        return denied
    ai = store.ai_user()
    rows = ReviewDecision.objects.filter(mode='shadow').select_related('image').order_by('image_id', '-id')
    if request.query_params.get('project'):
        rows = rows.filter(project_id=request.query_params['project'])
    table = {human: {'verified': 0, 'flagged': 0, 'unsure': 0} for human in ('verified', 'flagged')}
    seen, pending = set(), []
    for decision in rows.iterator(chunk_size=2000):
        if decision.image_id in seen:
            continue
        seen.add(decision.image_id)
        image = decision.image
        if image.status == 'verified' and image.verified_by_id and image.verified_by_id != ai.id:
            human = 'verified'
        elif image.verification_status == 'flagged' and image.flagged_by_id and image.flagged_by_id != ai.id:
            human = 'flagged'
        else:
            continue
        pending.append((decision, human))
    # Drop decisions made on boxes that changed since.
    hashes = {}
    ids = [d.image_id for d, _ in pending]
    for start in range(0, len(ids), 2000):
        chunk = ids[start:start + 2000]
        for image_id, boxes in store.load_boxes(chunk).items():
            hashes[image_id] = store.boxes_hash(boxes)
    stale = 0
    for decision, human in pending:
        if hashes.get(decision.image_id) != decision.boxes_hash:
            stale += 1
            continue
        verdict = decision.verdict if decision.verdict in ('verified', 'flagged') else 'unsure'
        table[human][verdict] += 1
    ai_verified = table['verified']['verified'] + table['flagged']['verified']
    human_flagged = sum(table['flagged'].values())
    return Response({
        'table': table, 'compared': sum(sum(row.values()) for row in table.values()), 'stale': stale,
        # Of the images the AI would verify, how many did people verify too.
        'verify_precision': round(table['verified']['verified'] / ai_verified, 4) if ai_verified else None,
        # Of the images people flagged, how many would the AI not let through.
        'flag_recall': round((human_flagged - table['flagged']['verified']) / human_flagged, 4) if human_flagged else None,
    })
