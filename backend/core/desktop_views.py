"""Auto update files for the Drishti Desktop annotator app (desktop/ in this repo).

The release files live in settings.DESKTOP_RELEASES_DIR. desktop/packaging/build.sh makes them:

    latest.json                         {"version", "file", "signature", "notes", ...}
    drishti-desktop-<version>.gz        the gzipped binary that latest.json points to
    drishti-desktop_<version>_amd64.deb and the .tar.gz, for first installs (optional)

Both endpoints are public, so the app can also update from the login screen. The app trusts
an update only if its ed25519 signature matches the key baked into the app, so serving these
files without a login is safe.
"""
import json
import re
from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404, JsonResponse
from django.views.decorators.http import require_GET

SAFE_NAME = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]*$')


def _releases_dir():
    return Path(settings.DESKTOP_RELEASES_DIR)


@require_GET
def desktop_latest(request):
    """GET /api/desktop/latest/  ->  contents of latest.json, or 404 if nothing is published."""
    path = _releases_dir() / 'latest.json'
    try:
        data = json.loads(path.read_text())
    except FileNotFoundError:
        return JsonResponse({'error': 'No desktop release published'}, status=404)
    except (OSError, ValueError):
        return JsonResponse({'error': 'latest.json is not valid JSON'}, status=500)
    response = JsonResponse(data)
    response['Cache-Control'] = 'no-cache'
    return response


@require_GET
def desktop_file(request, name):
    """GET /api/desktop/files/<name>  ->  one file from the releases folder."""
    if not SAFE_NAME.match(name) or name == 'latest.json':
        raise Http404
    path = _releases_dir() / name
    if not path.is_file():
        raise Http404
    return FileResponse(open(path, 'rb'), as_attachment=True, filename=name)
