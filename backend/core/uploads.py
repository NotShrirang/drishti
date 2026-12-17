"""Upload of one big file in pieces. Admins only.

A browser cannot send a 50 GB file in one request: every proxy on the way has a size limit
(Cloudflare stops at 100 MB) and one lost connection would restart the whole upload.
So the web app cuts the file into pieces and sends them one after the other.

POST   /api/uploads/                 {"filename", "size"}  ->  {"id", "received", "piece_size"}
GET    /api/uploads/<id>/            {"id", "size", "received"}  (used to continue after an error)
PUT    /api/uploads/<id>/?offset=N   the body is the raw bytes that start at byte N
DELETE /api/uploads/<id>/            cancel and remove the file

A piece may be sent again (a retry). It is written at its offset, so the result is the same.
A piece may not leave a hole: its offset can not be past the bytes received so far.

When the file is complete, a batch endpoint takes it with take(): for example
POST /api/batches/create_from_file/ with "upload_id" in place of "file".
Several files (images, label files, videos, zips) go the same way, one upload each, and the
batch endpoint gets "upload_ids": a list. It takes them with take_many().

The files are in MEDIA_ROOT/uploads/<id>/. That is the same disk as the batches, so take()
is a rename and does not copy the file.
"""
import json
import os
import re
import shutil
import time
import uuid

from django.conf import settings
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import BaseParser, JSONParser
from rest_framework.response import Response

ADMIN_ROLES = ['data_admin', 'ml_engineer', 'super_admin']
MAX_SIZE = 60 * 1024 ** 3          # 60 GB
PIECE_SIZE = 32 * 1024 ** 2        # the size the web app starts with
MAX_PIECE = 512 * 1024 ** 2
MAX_FILES = 5000                   # files in one batch request. More than that: use a zip.
STALE_SECONDS = 3 * 24 * 3600      # an upload nobody finished or took
READ_BLOCK = 1024 * 1024
ID_PATTERN = re.compile(r'^[0-9a-f]{32}$')
_last_cleanup = 0.0


class UploadError(Exception):
    """The upload can not be used. The message is safe to show to the user."""


class RawParser(BaseParser):
    """Accepts any body and does not read it. The view reads the stream itself, in blocks,
    so a piece is never held in memory as a whole."""
    media_type = '*/*'

    def parse(self, stream, media_type=None, parser_context=None):
        return None


def _root():
    return os.path.join(str(settings.MEDIA_ROOT), 'uploads')


def _folder(upload_id):
    if not ID_PATTERN.match(str(upload_id or '')):
        raise UploadError('Unknown upload')
    return os.path.join(_root(), str(upload_id))


def _meta(upload_id, user):
    """The upload's details. Only the user who started it can use it."""
    folder = _folder(upload_id)
    try:
        with open(os.path.join(folder, 'meta.json')) as f:
            meta = json.load(f)
    except (OSError, ValueError):
        raise UploadError('Unknown upload. It may have been cancelled or it is too old.')
    if meta.get('user_id') != getattr(user, 'id', None):
        raise UploadError('Unknown upload')
    meta['folder'] = folder
    meta['data'] = os.path.join(folder, 'data')
    meta['received'] = os.path.getsize(meta['data']) if os.path.exists(meta['data']) else 0
    return meta


def _remove_stale():
    """Remove uploads that were started long ago and never used."""
    # At most every 10 minutes per server process: a batch of 1,000 loose images starts
    # 1,000 uploads, and each of them should not read the whole folder.
    global _last_cleanup
    if time.time() - _last_cleanup < 600:
        return
    _last_cleanup = time.time()
    root = _root()
    try:
        names = os.listdir(root)
    except OSError:
        return
    now = time.time()
    for name in names:
        path = os.path.join(root, name)
        if not ID_PATTERN.match(name):
            continue
        try:
            newest = max(os.path.getmtime(os.path.join(path, f)) for f in os.listdir(path))
        except (OSError, ValueError):
            newest = 0
        if now - newest > STALE_SECONDS:
            shutil.rmtree(path, ignore_errors=True)


def check(upload_id, user):
    """The details of a complete upload: {"filename", "size", ...}. Raises UploadError."""
    meta = _meta(upload_id, user)
    if meta['received'] != meta['size']:
        raise UploadError(
            f"The upload is not complete: {meta['received']} of {meta['size']} bytes arrived."
        )
    return meta


def take(upload_id, user, destination):
    """Move a complete upload to `destination` and forget the upload. Raises UploadError."""
    meta = check(upload_id, user)
    os.makedirs(os.path.dirname(destination), exist_ok=True)
    try:
        os.replace(meta['data'], destination)
    except OSError:
        # Another disk: copy, then remove.
        shutil.move(meta['data'], destination)
    shutil.rmtree(meta['folder'], ignore_errors=True)
    return meta


def ids_from(request):
    """The upload ids of a batch request: "upload_ids" (a list, or a JSON list in a form
    field) and the older single "upload_id"."""
    value = request.data.get('upload_ids')
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            value = [value]
    ids = [str(v) for v in value] if isinstance(value, (list, tuple)) else []
    single = request.data.get('upload_id')
    if single and str(single) not in ids:
        ids.append(str(single))
    return ids


def check_all(upload_ids, user):
    """The details of several complete uploads, in the same order. Raises UploadError."""
    if not upload_ids:
        raise UploadError('No file was uploaded.')
    if len(upload_ids) > MAX_FILES:
        raise UploadError(f'Too many files: the limit is {MAX_FILES}. Put them in a zip.')
    return [check(upload_id, user) for upload_id in upload_ids]


def take_many(upload_ids, user, folder):
    """Move complete uploads into `folder`, each under its own file name.

    Nothing moves unless every upload is complete. Two files with the same name both stay:
    the second one gets "_2" before its extension. Returns the new paths.
    """
    metas = check_all(upload_ids, user)
    os.makedirs(folder, exist_ok=True)
    used = set()
    paths = []
    for upload_id, meta in zip(upload_ids, metas):
        # The name came from the browser. Keep only harmless characters.
        name = re.sub(r'[^\w.\-() ]', '_', meta['filename']).lstrip('.') or 'file'
        stem, ext = os.path.splitext(name)
        number = 1
        while name.lower() in used:
            number += 1
            name = f'{stem}_{number}{ext}'
        used.add(name.lower())
        path = os.path.join(folder, name)
        take(upload_id, user, path)
        paths.append(path)
    return paths


def _forbidden(request):
    if getattr(request.user, 'role', None) not in ADMIN_ROLES:
        return Response({'error': 'Only admins can upload data.'}, status=403)
    return None


def _error(message, status=400):
    return Response({'error': message}, status=status)


@api_view(['POST'])
@parser_classes([JSONParser])
def start(request):
    denied = _forbidden(request)
    if denied:
        return denied
    filename = os.path.basename(str(request.data.get('filename') or '').replace('\\', '/'))[:255]
    try:
        size = int(request.data.get('size'))
    except (TypeError, ValueError):
        return _error('The file size is missing.')
    if not filename:
        return _error('The file name is missing.')
    if size <= 0:
        return _error('The file is empty.')
    if size > MAX_SIZE:
        return _error(f'The file is too big. The limit is {MAX_SIZE // 1024 ** 3} GB.')

    os.makedirs(_root(), exist_ok=True)
    _remove_stale()
    # A zip is unpacked next to itself, so the disk needs room for about two times its size.
    free = shutil.disk_usage(_root()).free
    if free < size * 2:
        return _error(
            f'Not enough disk space on the server: {free // 1024 ** 3} GB free, '
            f'about {size * 2 // 1024 ** 3 + 1} GB needed.',
            status=507,
        )

    upload_id = uuid.uuid4().hex
    folder = os.path.join(_root(), upload_id)
    os.makedirs(folder)
    with open(os.path.join(folder, 'data'), 'wb'):
        pass
    with open(os.path.join(folder, 'meta.json'), 'w') as f:
        json.dump({'user_id': request.user.id, 'filename': filename, 'size': size}, f)
    return Response({'id': upload_id, 'size': size, 'received': 0, 'piece_size': PIECE_SIZE}, status=201)


@api_view(['GET', 'PUT', 'DELETE'])
@parser_classes([RawParser])
def detail(request, upload_id):
    denied = _forbidden(request)
    if denied:
        return denied
    try:
        meta = _meta(upload_id, request.user)
    except UploadError as e:
        return _error(str(e), status=404)

    if request.method == 'DELETE':
        shutil.rmtree(meta['folder'], ignore_errors=True)
        return Response(status=204)

    if request.method == 'PUT':
        try:
            offset = int(request.query_params.get('offset'))
            length = int(request.META.get('CONTENT_LENGTH') or 0)
        except (TypeError, ValueError):
            return _error('The offset is missing.')
        if offset < 0 or offset > meta['received']:
            # The web app asks where to continue (GET) and sends from there.
            return Response(
                {'error': 'This piece does not follow the bytes received so far.',
                 'received': meta['received']},
                status=409,
            )
        if length <= 0:
            return _error('The piece is empty.')
        if length > MAX_PIECE or offset + length > meta['size']:
            return _error('The piece is too big.', status=413)

        # Django's request object. It reads the body from the socket in blocks.
        stream = request._request
        written = 0
        with open(meta['data'], 'r+b') as f:
            f.seek(offset)
            while written < length:
                block = stream.read(min(READ_BLOCK, length - written))
                if not block:
                    break
                f.write(block)
                written += len(block)
        if written != length:
            # The connection broke in the middle. What arrived stays; the web app sends the
            # piece again from the byte the server reports.
            return _error('The piece arrived incomplete.')
        meta['received'] = max(meta['received'], offset + written)

    return Response({'id': upload_id, 'size': meta['size'], 'received': meta['received']})
