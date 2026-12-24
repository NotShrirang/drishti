"""Safe changes to images on a bad network, and the history of every change.

Every endpoint that changes an image's status, review state, class or boxes runs the change
through `Change`:

    with transaction.atomic():
        image = Image.objects.select_for_update().get(pk=pk)    # lock the row first
        change = Change(request, image, 'verify', check_base=True)
        refused = change.refused()
        if refused:
            return refused
        ... change and save the image ...
        change.done()

What it does:

1. Idempotency and order. An app may send a device id and a sequence number that only goes
   up (X-Drishti-Device, X-Drishti-Seq). A change whose number is not higher than the last
   one applied for this image from this device is a retry or a late copy. It is not applied
   again, and the answer is the image as it is now.
2. Versions. Every applied change raises Image.version by one. An app may send the version
   it saw (X-Drishti-Base-Version). If someone else (another person, another device or the
   AI admin) changed the image after that, a change with check_base=True is refused with
   409 "overtaken", and the answer carries the image as it is now.
3. History. Every applied or refused change is stored as an ImageEvent and written as one
   JSON log line (t="image_event"), which Loki keeps and Grafana can search by image or user.

Apps that send none of the headers work as before, and their changes are still recorded.
"""
import json
import logging

from django.db.models import F
from django.utils import timezone
from rest_framework import status as http
from rest_framework.response import Response

from .models import Annotation, Image, ImageEvent

log = logging.getLogger('drishti.request')

ACTION_WORDS = {
    'save': 'saved the boxes',
    'classify': 'set the class',
    'status': 'changed the status',
    'verify': 'verified it',
    'flag': 'flagged it',
    'skip': 'skipped it',
    'unskip': 'unskipped it',
    'rectify': 'marked it as fixed',
    'bulk_classify': 'set the class',
    'ai_verify': 'verified it (AI admin)',
    'ai_flag': 'flagged it (AI admin)',
    'ai_undo': 'undid an AI admin decision',
}


def _int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _client(request):
    from .middleware import _client_of  # the middleware imports models, not this module
    return _client_of(request)


def boxes_state(image):
    """How many boxes the image has, and their fingerprint."""
    from .box_hash import boxes_hash
    rows = list(Annotation.objects.filter(image_id=image.pk)
                .values_list('class_label_id', 'x_center', 'y_center', 'width', 'height'))
    return {'n': len(rows), 'hash': boxes_hash(rows)}


def snapshot(image, boxes=False):
    state = {'status': image.status, 'review': image.verification_status, 'class': image.class_label_id}
    if boxes:
        state['boxes'] = boxes_state(image)
    return state


def image_detail(pk):
    """The image as the apps get it, read fresh from the database."""
    from .serializers import ImageDetailSerializer
    fresh = Image.objects.select_related(
        'batch__project', 'assigned_to', 'annotated_by', 'verified_by', 'flagged_by', 'rectified_by', 'class_label'
    ).prefetch_related('annotations__class_label', 'batch__class_labels').get(pk=pk)
    return ImageDetailSerializer(fresh).data


def _name(user):
    if user is None:
        return 'someone'
    return getattr(user, 'username', '') or 'someone'


def record(image, *, user, action, before, after, outcome='applied', source='', device='',
           seq=None, base=None, note='', request=None):
    """Store one event and write its log line. An applied change raises the image version."""
    if outcome == 'applied':
        Image.objects.filter(pk=image.pk).update(version=F('version') + 1)
        image.version = Image.objects.filter(pk=image.pk).values_list('version', flat=True).get()
    event = ImageEvent.objects.create(
        image_id=image.pk, user=user if getattr(user, 'pk', None) else None, action=action,
        outcome=outcome, source=source, device=device, seq=seq, base_version=base,
        version_after=image.version, before=before, after=after, note=note[:300],
    )
    entry = {
        't': 'image_event', 'image_id': image.pk, 'batch_id': image.batch_id,
        'user': _name(user), 'user_id': getattr(user, 'pk', None), 'action': action,
        'outcome': outcome, 'source': source, 'device': device, 'seq': seq, 'base': base,
        'version': image.version, 'before': before, 'after': after,
    }
    if note:
        entry['note'] = note[:300]
    try:
        log.info(json.dumps(entry, separators=(',', ':'), default=str))
    except Exception:
        pass  # Logging must never break a change.
    if request is not None:
        # The request log line (core/middleware.py) says what happened to the change.
        raw = getattr(request, '_request', request)
        raw.drishti_change = {'action': action, 'outcome': outcome}
    return event


class Change:
    """One change to one image, by a person through the API. Lock the image row first."""

    def __init__(self, request, image, action, boxes=False, check_base=False):
        self.request = request
        self.image = image
        self.action = action
        self.boxes = boxes
        self.check_base = check_base
        headers = request.headers
        self.device = (headers.get('X-Drishti-Device') or '').strip()[:64]
        self.seq = _int(headers.get('X-Drishti-Seq')) if self.device else None
        self.base = _int(headers.get('X-Drishti-Base-Version'))
        self.source = _client(request)
        self.before = snapshot(image, boxes)

    def _record(self, outcome, after, note=''):
        return record(
            self.image, user=self.request.user, action=self.action, before=self.before, after=after,
            outcome=outcome, source=self.source, device=self.device, seq=self.seq, base=self.base,
            note=note, request=self.request,
        )

    def refused(self):
        """A Response to send instead of making the change, or None to go ahead."""
        if self.seq is not None:
            last = (ImageEvent.objects
                    .filter(image_id=self.image.pk, device=self.device, outcome='applied', seq__isnull=False)
                    .order_by('-seq').values_list('seq', flat=True).first())
            if last is not None and self.seq <= last:
                outcome = 'duplicate' if self.seq == last else 'stale'
                self._record(outcome, self.before, note=f'last applied seq {last}')
                return Response(image_detail(self.image.pk), headers={'X-Drishti-Outcome': outcome})

        if self.check_base and self.base is not None and self.image.version > self.base:
            others = ImageEvent.objects.filter(
                image_id=self.image.pk, outcome='applied', version_after__gt=self.base)
            if self.device:
                others = others.exclude(device=self.device)
            first = others.select_related('user').order_by('id').first()
            if first is not None:
                who = 'The AI admin' if first.source == 'ai_admin' else _name(first.user)
                what = ACTION_WORDS.get(first.action, 'changed it')
                when = timezone.localtime(first.created_at).strftime('%d %b %H:%M')
                self._record('overtaken', self.before, note=f'{who} {what} first (v{first.version_after})')
                return Response({
                    'error': 'overtaken',
                    'detail': f'{who} {what} at {when}, after you opened this image. '
                              f'Your change was not applied. The image now shows their change.',
                    'by': who,
                    'image': image_detail(self.image.pk),
                }, status=http.HTTP_409_CONFLICT)
        return None

    def ignored(self, note):
        """The change is not allowed in the image's state. Records it and answers 200 with the image."""
        self._record('ignored', self.before, note=note)
        return Response(image_detail(self.image.pk), headers={'X-Drishti-Outcome': 'ignored'})

    def done(self, note=''):
        """Call after the change is saved, inside the same transaction."""
        after = snapshot(self.image, self.boxes)
        if after == self.before:
            raw = getattr(self.request, '_request', self.request)
            raw.drishti_change = {'action': self.action, 'outcome': 'unchanged'}
            return None
        return self._record('applied', after, note=note)
