"""What people do with the results of the AI admin: look at them per box, accept them,
take them back, and dispute them.

The AI admin never edits a box by itself. An admin accepts a fix with a click, and the edit
is then saved under the name of the AI admin. Every accepted change keeps what was there
before, so it can be taken back.

Box ids are not stable: every save of an image deletes its boxes and makes new ones. The
per-box results of a decision are only valid while the hash of the boxes is the same as
when the AI admin last touched the image. A fix moves that hash along.
"""
from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone

from core.models import (AITicket, Annotation, BoxFix, ClassLabel, Image, Notification,
                         ReviewDecision, User)

from core import image_events

from . import store
from .frames import boxes_hash

ADMIN_ROLES = ('super_admin', 'ml_engineer', 'data_admin')
WRONG = ('wrong_class', 'bad_box', 'not_an_object')
VERDICT_WORDS = {
    'correct': 'Correct',
    'wrong_class': 'Wrong class',
    'bad_box': 'The box is in the wrong place or has the wrong size',
    'not_an_object': 'Not an object',
    'unsure': 'Not sure',
}


class ReviewError(Exception):
    """Something a person asked for cannot be done. The text is shown to them."""


def current_hash(image_id):
    return boxes_hash(store.load_boxes([image_id])[image_id])


def is_current(decision):
    """Are the boxes still the ones the per-box results of this decision are about?"""
    return current_hash(decision.image_id) == decision.boxes_hash


# ---------------------------------------------------------------- per box results

def _suggested_label(batch_id, name):
    name = (name or '').strip()
    if not name:
        return None
    return ClassLabel.objects.filter(batch_id=batch_id, name__iexact=name).first()


def box_states(decision):
    """One entry per box of the image, with what the AI admin thinks of it.

    'state' is the colour group: 'good', 'wrong', 'unsure', or '' when there is no result
    for the box. 'fix' says which fix an admin can accept: 'class', 'delete' or ''.
    """
    boxes = store.load_boxes([decision.image_id])[decision.image_id]
    current = boxes_hash(boxes) == decision.boxes_hash
    checks = decision.checks or {}
    judged = {b.get('box_id'): b for b in (checks.get('judge') or {}).get('boxes') or []}
    rules = {}
    for issue in checks.get('rules') or []:
        if issue.get('box'):
            rules.setdefault(issue['box'], []).append(issue.get('text') or '')
    doubts = {}
    for issue in checks.get('tracks') or []:
        if issue.get('box'):
            doubts.setdefault(issue['box'], []).append(issue.get('text') or '')
    ignored = set(checks.get('ignored') or [])
    fixed = {f.annotation_id: f for f in decision.fixes.filter(reverted_at__isnull=True, kind='class')}
    out = []
    for number, box in enumerate(boxes, start=1):
        entry = {'id': box.id, 'number': number, 'class_name': box.class_name, 'corners': box.corners(),
                 'verdict': '', 'state': '', 'note': '', 'suggested_class': '', 'fix': '', 'fixed': None,
                 'ignored': box.id in ignored}
        if current:
            judge = judged.get(box.id)
            notes = []
            if box.id in fixed:
                fix = fixed[box.id]
                entry.update(verdict='correct', state='good',
                             fixed={'id': fix.id, 'from': fix.before.get('class_name', ''),
                                    'to': fix.after.get('class_name', '')})
                notes.append(fix.note)
            elif box.id in rules:
                entry.update(verdict='bad_box', state='wrong')
                notes += rules[box.id]
            elif judge:
                verdict = judge.get('verdict') or ''
                entry['verdict'] = verdict
                entry['state'] = 'good' if verdict == 'correct' else 'wrong' if verdict in WRONG else ''
                entry['suggested_class'] = judge.get('suggested_class') or ''
                notes.append(judge.get('note') or '')
                if verdict == 'not_an_object':
                    entry['fix'] = 'delete'
                elif verdict == 'wrong_class' and _suggested_label(decision.batch_id, entry['suggested_class']):
                    entry['fix'] = 'class'
            elif decision.verdict == 'verified':
                # Verified without a result per box, for example copied from a similar frame.
                entry.update(verdict='correct', state='good')
            if box.id in doubts and entry['state'] != 'wrong' and box.id not in fixed:
                entry.update(verdict='unsure', state='unsure')
                notes += doubts[box.id]
            if not entry['state'] and decision.verdict in ('unsure', 'needs_human'):
                entry.update(verdict='unsure', state='unsure')
            entry['note'] = ' '.join(n for n in notes if n)
        entry['verdict_text'] = VERDICT_WORDS.get(entry['verdict'], '')
        out.append(entry)
    return out, current


def fix_json(fix):
    b = fix.before
    x, y, w, h = b.get('x_center', 0), b.get('y_center', 0), b.get('width', 0), b.get('height', 0)
    return {
        'id': fix.id, 'kind': fix.kind, 'annotation': fix.annotation_id,
        'from': b.get('class_name', ''), 'to': fix.after.get('class_name', ''),
        'corners': [round(x - w / 2, 4), round(y - h / 2, 4), round(x + w / 2, 4), round(y + h / 2, 4)],
        'note': fix.note, 'reverted': fix.reverted_at is not None,
        'annotator': fix.annotator.username if fix.annotator else '',
        'applied_by': fix.applied_by.username if fix.applied_by else '',
        'created_at': fix.created_at,
    }


def fix_text(fix):
    if fix.kind == 'delete':
        return f'removed a box labelled "{fix.before.get("class_name", "")}"'
    return f'changed a box from "{fix.before.get("class_name", "")}" to "{fix.after.get("class_name", "")}"'


# ---------------------------------------------------------------- small helpers

def notify(user, kind, text, image=None):
    if user is None:
        return
    Notification.objects.create(user=user, kind=kind, text=text[:1000], image=image,
                                batch_id=image.batch_id if image else None)


def refresh_ai_status(image):
    """'disputed' while a ticket is open, else 'fixed' while a fix stands, else nothing."""
    if AITicket.objects.filter(image=image, status='open').exists():
        status = 'disputed'
    elif BoxFix.objects.filter(image=image, reverted_at__isnull=True).exists():
        status = 'fixed'
    else:
        status = ''
    if image.ai_status != status:
        image.ai_status = status
        Image.objects.filter(pk=image.pk).update(ai_status=status)


def _remap(checks, old_id, new_id):
    """A box that is put back gets a new id. Point the stored results at it."""
    for item in (checks.get('judge') or {}).get('boxes') or []:
        if item.get('box_id') == old_id:
            item['box_id'] = new_id
    for key in ('rules', 'tracks'):
        for issue in checks.get(key) or []:
            if issue.get('box') == old_id:
                issue['box'] = new_id
    if old_id in (checks.get('ignored') or []):
        checks['ignored'] = [new_id if i == old_id else i for i in checks['ignored']]


def _event(image, user, action, before, note=''):
    """Write the change to the image's history and raise its version (core/image_events.py)."""
    after = image_events.snapshot(image, boxes='boxes' in before)
    if after != before:
        image_events.record(image, user=user, action=action, before=before, after=after,
                            source='ai_admin', note=note)


def _locked(decision):
    """The image of a decision, locked, after a check that its boxes are still the same."""
    image = Image.objects.select_for_update().filter(pk=decision.image_id, is_active=True).first()
    if image is None:
        raise ReviewError('The image is gone.')
    if current_hash(image.id) != decision.boxes_hash:
        raise ReviewError('The boxes of this image were changed after the AI admin checked it. '
                          'Use "Check again" to get a new result.')
    return image


# ---------------------------------------------------------------- box fixes

def apply_fix(decision, box_id, user):
    """Accept the fix of the AI admin for one box. Returns the BoxFix."""
    with transaction.atomic():
        image = _locked(decision)
        old = image_events.snapshot(image, boxes=True)
        states, _ = box_states(decision)
        state = next((s for s in states if s['id'] == box_id), None)
        if state is None:
            raise ReviewError('This box does not exist any more.')
        if not state['fix']:
            raise ReviewError('The AI admin has no fix for this box. Send the image to the annotator.')
        annotation = Annotation.objects.select_related('class_label').get(pk=box_id)
        before = {'annotation_id': annotation.id, 'class_label_id': annotation.class_label_id, 'class_name': annotation.class_label.name,
                  'x_center': annotation.x_center, 'y_center': annotation.y_center,
                  'width': annotation.width, 'height': annotation.height,
                  'created_by_id': annotation.created_by_id}
        fix = BoxFix(decision=decision, image=image, batch_id=decision.batch_id, project_id=decision.project_id,
                     kind=state['fix'], before=before, note=state['note'], applied_by=user,
                     annotator_id=annotation.created_by_id or image.annotated_by_id)
        if state['fix'] == 'class':
            label = _suggested_label(decision.batch_id, state['suggested_class'])
            annotation.class_label = label
            annotation.save(update_fields=['class_label', 'updated_at'])
            fix.after = {'class_label_id': label.id, 'class_name': label.name}
            fix.annotation_id = annotation.id
        else:
            annotation.delete()
        fix.save()
        decision.boxes_hash = current_hash(image.id)
        decision.save(update_fields=['boxes_hash'])
        refresh_ai_status(image)
        _event(image, user, 'ai_fix', old, note=fix_text(fix)[:200])
    if fix.annotator_id and fix.annotator_id != store.ai_user().id:
        notify(fix.annotator, 'ai_fix',
               f'AI Admin {fix_text(fix)} on {image.filename}. {fix.note}'.strip(), image)
    return fix


def apply_all_fixes(decision, user):
    """Accept every fix the AI admin has for an image. Returns how many."""
    done = 0
    while True:
        states, current = box_states(decision)
        todo = [s for s in states if s['fix'] and not s['ignored']] if current else []
        if not todo:
            return done
        apply_fix(decision, todo[0]['id'], user)
        done += 1


def revert_fix(fix, user, strict=True):
    """Take one accepted fix back. Returns False when a person changed the boxes since
    (with strict=False), so the fix is left as it is."""
    with transaction.atomic():
        decision = ReviewDecision.objects.select_for_update().get(pk=fix.decision_id)
        if fix.reverted_at is not None:
            return True
        image = Image.objects.select_for_update().filter(pk=fix.image_id).first()
        if image is None or current_hash(image.id) != decision.boxes_hash:
            if strict:
                raise ReviewError('A person changed the boxes of this image after the fix. '
                                  'It is left as it is.')
            return False
        old = image_events.snapshot(image, boxes=True)
        before = fix.before
        if fix.kind == 'class':
            Annotation.objects.filter(pk=fix.annotation_id).update(class_label_id=before['class_label_id'])
        else:
            annotation = Annotation.objects.create(
                image=image, class_label_id=before['class_label_id'], x_center=before['x_center'],
                y_center=before['y_center'], width=before['width'], height=before['height'],
                created_by_id=before.get('created_by_id'))
            # The stored results still name the deleted box. Point them at the new one.
            checks = decision.checks or {}
            _remap(checks, before.get('annotation_id'), annotation.id)
            decision.checks = checks
            fix.annotation_id = annotation.id
        fix.reverted_at = timezone.now()
        fix.reverted_by = user
        fix.save(update_fields=['reverted_at', 'reverted_by', 'annotation_id'])
        decision.boxes_hash = current_hash(image.id)
        decision.save(update_fields=['boxes_hash', 'checks'])
        refresh_ai_status(image)
        _event(image, user, 'ai_fix_revert', old)
    return True


def ignore_box(decision, box_id, on=True):
    """Mark the result for one box as "not a mistake" (or take that mark away)."""
    checks = decision.checks or {}
    ignored = [i for i in checks.get('ignored') or [] if i != box_id]
    if on:
        ignored.append(box_id)
    checks['ignored'] = ignored
    decision.checks = checks
    decision.save(update_fields=['checks'])


# ---------------------------------------------------------------- the verdict for the image

def apply_verdict(decision, action, user, reason=''):
    """Accept a result for the whole image: 'verify' it, or 'flag' it to the annotator.

    The image is changed under the name of the AI admin, and "previous" keeps how it was.
    """
    ai = store.ai_user()
    with transaction.atomic():
        image = Image.objects.select_for_update().filter(pk=decision.image_id, is_active=True).first()
        if image is None:
            raise ReviewError('The image is gone.')
        if image.status != 'annotated' or image.verification_status not in ('pending', 'rectified'):
            raise ReviewError('This image is already reviewed. Revert that first if it was the AI admin.')
        old = image_events.snapshot(image)
        decision.previous = store._snapshot(image)
        now = timezone.now()
        if action == 'verify':
            image.status = 'verified'
            image.verification_status = 'verified'
            image.verified_by = ai
            image.verified_at = now
            image.flagged_by = None
            image.flagged_at = None
            image.flag_reason = ''
        elif action == 'flag':
            image.verification_status = 'flagged'
            image.flagged_by = ai
            image.flagged_at = now
            image.flag_reason = ('AI admin: ' + (reason.strip() or decision.reason))[:4000]
            image.rectified_by = None
            image.rectified_at = None
        else:
            raise ReviewError('Choose "verify" or "flag".')
        image.save()
        _event(image, user, 'ai_verify' if action == 'verify' else 'ai_flag', old)
        decision.applied = True
        decision.applied_by = user
        decision.reverted_at = None
        decision.reverted_by = None
        decision.save(update_fields=['previous', 'applied', 'applied_by', 'reverted_at', 'reverted_by'])
    if action == 'verify':
        store._update_batch_stats(decision.batch)
    return image


def apply_verified(project, batch_id=None, user=None, dry_run=False):
    """Accept every "verified" test run result of a project or batch in one go.

    Only results whose boxes did not change since, and images nobody reviewed yet.
    Returns {'images': how many, 'skipped': how many could not be applied}.
    """
    rows = ReviewDecision.objects.filter(
        project=project, verdict='verified', applied=False, image__is_active=True,
        image__status='annotated', image__verification_status__in=['pending', 'rectified'])
    if batch_id:
        rows = rows.filter(batch_id=batch_id)
    # The newest result of each image counts.
    latest = {}
    for decision in rows.order_by('id'):
        latest[decision.image_id] = decision
    newest = dict(ReviewDecision.objects.filter(image_id__in=list(latest)).order_by('image_id', 'id')
                  .values_list('image_id', 'id'))
    todo = [d for d in latest.values() if newest.get(d.image_id) == d.id]
    if dry_run:
        return {'images': len(todo), 'skipped': 0}
    done = skipped = 0
    for decision in todo:
        try:
            if not is_current(decision):
                raise ReviewError('changed')
            apply_verdict(decision, 'verify', user)
            done += 1
        except ReviewError:
            skipped += 1
    return {'images': done, 'skipped': skipped}


def revert_many(decisions, user):
    """Take back everything that was accepted for these decisions: box fixes first, then
    the verdict of the image. Returns (images put back, box fixes put back, skipped)."""
    fixes_done = skipped = 0
    for fix in BoxFix.objects.filter(decision__in=decisions, reverted_at__isnull=True).order_by('-id'):
        if revert_fix(fix, user, strict=False):
            fixes_done += 1
        else:
            skipped += 1
    undone, missed = store.undo(decisions, user)
    return undone, fixes_done, skipped + missed


# ---------------------------------------------------------------- tickets

def can_see(user, image):
    """May this user see what the AI admin did to this image?"""
    if getattr(user, 'role', None) in ADMIN_ROLES:
        return True
    return user.id in (image.assigned_to_id, image.annotated_by_id)


def raise_ticket(image, user, reason, box_id=None, fix_id=None):
    reason = (reason or '').strip()
    if not reason:
        raise ReviewError('Write why you think the AI admin is wrong.')
    decision = ReviewDecision.objects.filter(image=image).order_by('-id').first()
    fix = BoxFix.objects.filter(pk=fix_id, image=image).first() if fix_id else None
    box = {}
    if fix is not None:
        info = fix_json(fix)
        box = {'class_name': info['to'] or info['from'], 'corners': info['corners']}
        decision = fix.decision
    elif box_id:
        found = next((b for b in store.load_boxes([image.id])[image.id] if b.id == box_id), None)
        if found is not None:
            box = {'class_name': found.class_name, 'corners': found.corners()}
            fix = BoxFix.objects.filter(image=image, annotation_id=box_id, reverted_at__isnull=True).first()
    if AITicket.objects.filter(image=image, raised_by=user, status='open', box=box).exists():
        raise ReviewError('You already have an open ticket for this.')
    ticket = AITicket.objects.create(
        image=image, batch_id=image.batch_id, project_id=image.batch.project_id, decision=decision,
        fix=fix, box=box, raised_by=user, reason=reason[:2000])
    refresh_ai_status(image)
    return ticket


def resolve_ticket(ticket, user, annotator_right, note=''):
    """A data admin decides a ticket. When the annotator is right, what the AI admin did is
    taken back: the fix of the box, or else the flag on the image."""
    if ticket.status != 'open':
        raise ReviewError('This ticket is already closed.')
    undone = ''
    if annotator_right:
        if ticket.fix_id and ticket.fix.reverted_at is None:
            revert_fix(ticket.fix, user)
            undone = 'The fix was taken back.'
        elif ticket.decision_id and ticket.decision.applied and ticket.decision.reverted_at is None:
            done, _ = store.undo(ReviewDecision.objects.filter(pk=ticket.decision_id), user)
            undone = 'The flag was removed.' if done else ''
    ticket.status = 'annotator_right' if annotator_right else 'ai_right'
    ticket.note = (note or '').strip()[:2000]
    ticket.resolved_by = user
    ticket.resolved_at = timezone.now()
    ticket.save()
    refresh_ai_status(ticket.image)
    result = 'You were right.' if annotator_right else 'The AI admin was right.'
    notify(ticket.raised_by, 'ticket_resolved',
           f'Your ticket on {ticket.image.filename} is closed. {result} {undone} {ticket.note}'.strip(),
           ticket.image)
    return ticket


def ticket_json(ticket):
    return {
        'id': ticket.id, 'image': ticket.image_id, 'filename': ticket.image.filename,
        'batch': ticket.batch_id, 'project': ticket.project_id, 'decision': ticket.decision_id,
        'fix': fix_json(ticket.fix) if ticket.fix_id else None, 'box': ticket.box,
        'raised_by': ticket.raised_by.username, 'reason': ticket.reason, 'status': ticket.status,
        'note': ticket.note, 'resolved_by': ticket.resolved_by.username if ticket.resolved_by else '',
        'resolved_at': ticket.resolved_at, 'created_at': ticket.created_at,
    }


# ---------------------------------------------------------------- what the annotation screen shows

def overlay(image, user):
    """The results of the AI admin for one image, for the normal annotation screen.

    Admins get them for every checked image. An annotator gets the tag, and the boxes only
    for an image that was sent back to them: flagged by the AI admin, or fixed by it.
    """
    ai_id = store.ai_user().id
    admin = getattr(user, 'role', None) in ADMIN_ROLES
    tag = ''
    if image.verification_status == 'flagged' and image.flagged_by_id == ai_id:
        tag = 'flagged'
    elif image.status == 'verified' and image.verified_by_id == ai_id:
        tag = 'verified'
    out = {'tag': tag, 'ai_status': image.ai_status, 'decision': None, 'verdict': '', 'reason': '',
           'mode': '', 'boxes': [], 'fixes': [], 'tickets': [], 'current': False, 'can_ticket': False,
           # Admins can accept, ignore and take back the results right on the annotation screen.
           'can_decide': admin}
    if not can_see(user, image):
        return out
    sent_back = tag == 'flagged' or image.ai_status in ('fixed', 'disputed')
    out['can_ticket'] = not admin and sent_back
    tickets = AITicket.objects.filter(image=image).select_related('image', 'raised_by', 'resolved_by', 'fix')
    if not admin:
        tickets = tickets.filter(raised_by=user)
    out['tickets'] = [ticket_json(t) for t in tickets[:20]]
    decision = ReviewDecision.objects.filter(image=image).order_by('-id').first()
    if decision is None or not (admin or sent_back):
        return out
    states, current = box_states(decision)
    fixes = decision.fixes.filter(reverted_at__isnull=True).select_related('annotator', 'applied_by')
    out.update({'decision': decision.id, 'verdict': decision.verdict, 'reason': decision.reason,
                'mode': decision.mode, 'applied': decision.applied and decision.reverted_at is None,
                'boxes': states if current else [], 'current': current,
                'fixes': [fix_json(f) for f in fixes],
                'missed': (decision.checks.get('judge') or {}).get('missed_objects') or [],
                'summary': (decision.checks.get('judge') or {}).get('summary') or ''})
    return out


# ---------------------------------------------------------------- stats

def stats(project_id=None):
    """Numbers for the AI admin as a whole, and per annotator."""
    decisions = ReviewDecision.objects.all()
    fixes = BoxFix.objects.all()
    tickets = AITicket.objects.all()
    if project_id:
        decisions = decisions.filter(project_id=project_id)
        fixes = fixes.filter(project_id=project_id)
        tickets = tickets.filter(project_id=project_id)
    by_verdict = dict(decisions.values_list('verdict').annotate(n=Count('id')))
    ai = {
        'checked': sum(by_verdict.values()),
        'verified': by_verdict.get('verified', 0),
        'flagged': by_verdict.get('flagged', 0),
        'unsure': by_verdict.get('unsure', 0) + by_verdict.get('needs_human', 0),
        'applied': decisions.filter(applied=True, reverted_at__isnull=True).count(),
        'reverted': decisions.filter(reverted_at__isnull=False).count(),
        'boxes_fixed': fixes.filter(reverted_at__isnull=True).count(),
        'fixes_reverted': fixes.filter(reverted_at__isnull=False).count(),
        'tickets_open': tickets.filter(status='open').count(),
        'tickets_ai_wrong': tickets.filter(status='annotator_right').count(),
        'tickets_ai_right': tickets.filter(status='ai_right').count(),
    }
    people = {}

    def row(user_id):
        return people.setdefault(user_id, {'boxes_fixed': 0, 'images_flagged': 0, 'tickets': 0,
                                           'tickets_won': 0, 'tickets_lost': 0})

    for item in (fixes.filter(reverted_at__isnull=True, annotator__isnull=False)
                 .values('annotator').annotate(n=Count('id'))):
        row(item['annotator'])['boxes_fixed'] = item['n']
    flagged = (decisions.filter(applied=True, reverted_at__isnull=True, image__annotated_by__isnull=False)
               .exclude(verdict='verified').values('image__annotated_by').annotate(n=Count('image', distinct=True)))
    for item in flagged:
        row(item['image__annotated_by'])['images_flagged'] = item['n']
    for item in tickets.values('raised_by').annotate(
            n=Count('id'), won=Count('id', filter=Q(status='annotator_right')),
            lost=Count('id', filter=Q(status='ai_right'))):
        entry = row(item['raised_by'])
        entry.update(tickets=item['n'], tickets_won=item['won'], tickets_lost=item['lost'])
    names = dict(User.objects.filter(pk__in=list(people)).values_list('id', 'username'))
    annotators = [dict(entry, user=user_id, username=names.get(user_id, '')) for user_id, entry in people.items()]
    annotators.sort(key=lambda a: (-a['boxes_fixed'], -a['images_flagged'], a['username']))
    return {'ai': ai, 'annotators': annotators}
