"""Auto update files for the Drishti Desktop annotator app (desktop/ in this repo).

The release files live in settings.DESKTOP_RELEASES_DIR. desktop/packaging/build.sh makes them:

    latest.json                         {"version", "file", "signature", "notes", ...}
    drishti-desktop-<version>.gz        the gzipped binary that latest.json points to
    drishti-desktop_<version>_amd64.deb and the .tar.gz, for first installs (optional)
    drishti-desktop-<version>-windows-x64-setup.exe and the .zip, for Windows (optional)
    drishti-mobile-<version>.apk        the Android app, put there by mobile/packaging/publish.sh

The web app's Downloads page lists the installers through /api/downloads/.

All endpoints are public, so the app can also update from the login screen. The app trusts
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


def _version_key(version):
    """'0.10.2' -> (0, 10, 2), so that 0.10.0 sorts above 0.9.0."""
    return tuple(int(part) for part in re.findall(r'\d+', version))


def _file_entry(folder, name, **extra):
    """One downloadable file, or None if it is not in the releases folder."""
    path = folder / name
    if not path.is_file():
        return None
    return {'name': name, 'size': path.stat().st_size, 'url': f'/api/desktop/files/{name}', **extra}


ANDROID_APK = re.compile(r'^drishti-mobile-(\d+(?:\.\d+)*)\.apk$')

# The installers that desktop/packaging/build.sh makes for one version. {v} is the version.
DESKTOP_INSTALLERS = [
    ('drishti-desktop_{v}_amd64.deb', {'os': 'linux', 'kind': 'deb'}),
    ('drishti-desktop-{v}-linux-x86_64.tar.gz', {'os': 'linux', 'kind': 'tar'}),
    ('drishti-desktop-{v}-windows-x64-setup.exe', {'os': 'windows', 'kind': 'setup'}),
    ('drishti-desktop-{v}-windows-x64.zip', {'os': 'windows', 'kind': 'zip'}),
]


@require_GET
def downloads(request):
    """GET /api/downloads/  ->  the installers the web app offers on its Downloads page.

    Desktop: the installers of the version in latest.json. Android: the newest
    drishti-mobile-<version>.apk in the same folder (mobile/packaging/publish.sh puts it there).
    A part that is not published is null, so the page can say so.
    """
    folder = _releases_dir()

    desktop = None
    try:
        latest = json.loads((folder / 'latest.json').read_text())
        version = str(latest['version'])
    except (OSError, ValueError, KeyError, TypeError):
        latest = None
    if latest and SAFE_NAME.match(version):
        files = [_file_entry(folder, name.format(v=version), **extra) for name, extra in DESKTOP_INSTALLERS]
        files = [f for f in files if f]
        if files:
            desktop = {
                'version': version,
                'released': latest.get('released'),
                'notes': latest.get('notes', ''),
                'files': files,
            }

    android = None
    try:
        apks = [m for m in (ANDROID_APK.match(p.name) for p in folder.iterdir()) if m]
    except OSError:
        apks = []
    if apks:
        newest = max(apks, key=lambda m: _version_key(m.group(1)))
        android = {'version': newest.group(1), 'file': _file_entry(folder, newest.group(0))}

    response = JsonResponse({'desktop': desktop, 'android': android})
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
