"""Sign-in for the MCP server: OAuth 2.1 with the normal Drishti login.

How it goes:

1. The client (Claude) registers itself at /register. Only redirect addresses from the
   allow list are accepted (see allowed_redirect).
2. It sends the user to /authorize. We keep the request and send the browser to /login.
3. /login shows a Drishti login form. A correct username and password of an admin (super
   admin, ML engineer or data admin) makes a "grant" and a one-time code, and the browser
   goes back to the client with the code.
4. The client trades the code for an access token (1 hour) and a refresh token (30 days,
   new one at each use) at /token.

Only the SHA-256 of a code or token is stored. Revoking a grant (Settings page or /revoke)
ends all its tokens at once. A refresh token that is used twice also revokes its grant,
because that means it was copied.
"""
import hashlib
import html
import os
import secrets
import time
from collections import defaultdict, deque
from datetime import timedelta
from urllib.parse import urlparse

from asgiref.sync import sync_to_async
from django.contrib.auth import authenticate
from django.db import close_old_connections, transaction
from django.utils import timezone
from mcp.server.auth.provider import (
    AccessToken,
    AuthorizationCode,
    AuthorizationParams,
    RefreshToken,
    RegistrationError,
    TokenError,
    construct_redirect_uri,
)
from mcp.shared.auth import OAuthClientInformationFull, OAuthToken
from starlette.requests import Request
from starlette.responses import HTMLResponse, RedirectResponse, Response

from core.models import McpClient, McpGrant, McpToken, User

ROLES = {'super_admin', 'ml_engineer', 'data_admin'}
SCOPE = 'drishti'

REQUEST_SECONDS = 10 * 60
CODE_SECONDS = 5 * 60
ACCESS_SECONDS = 60 * 60
REFRESH_SECONDS = 30 * 24 * 60 * 60

# Registration is open (Claude needs that), so the table must not grow without end.
MAX_CLIENTS = 500

# Failed logins: at most this many per window, per address and per username.
LOGIN_WINDOW_SECONDS = 15 * 60
LOGIN_FAILS_PER_IP = 20
LOGIN_FAILS_PER_USER = 8

# The redirect addresses of Claude's apps. More can be added with MCP_REDIRECT_URIS.
DEFAULT_REDIRECTS = (
    'https://claude.ai/api/mcp/auth_callback',
    'https://claude.com/api/mcp/auth_callback',
)


def public_url():
    """The address of this server as clients see it, without a slash at the end."""
    return os.environ.get('MCP_PUBLIC_URL', 'http://localhost:8010').rstrip('/')


def issuer_url():
    """The address of the sign-in pages (/authorize, /token, /register, /revoke, /login).
    MCP_AUTH_PREFIX puts them under a path, for example "/mcp" when the server shares the web
    app's host name: the web app's own /login stays free, and its proxy strips the prefix."""
    prefix = os.environ.get('MCP_AUTH_PREFIX', '').strip().rstrip('/')
    if prefix and not prefix.startswith('/'):
        prefix = '/' + prefix
    return public_url() + prefix


def db(fn):
    """Run a database step from async code. This process lives for days, so a connection
    that died (for example after a database restart) is replaced first."""
    def run(*args, **kwargs):
        close_old_connections()
        return fn(*args, **kwargs)
    return sync_to_async(run)


def _hash(raw):
    return hashlib.sha256(raw.encode()).hexdigest()


def _new_secret():
    # 256 bits. OAuth asks for at least 128.
    return secrets.token_urlsafe(32)


def allowed_redirect(uri):
    """True for Claude's callback addresses, extra ones from MCP_REDIRECT_URIS, and (for
    Claude Code and other local tools) http on localhost when MCP_ALLOW_LOCALHOST is on."""
    uri = str(uri)
    extra = [u.strip() for u in os.environ.get('MCP_REDIRECT_URIS', '').split(',') if u.strip()]
    if uri in DEFAULT_REDIRECTS or uri in extra:
        return True
    if os.environ.get('MCP_ALLOW_LOCALHOST', '1') == '1':
        try:
            parts = urlparse(uri)
            return parts.scheme == 'http' and parts.hostname in ('localhost', '127.0.0.1') and parts.port is not None
        except ValueError:
            return False
    return False


def user_allowed(user):
    return user is not None and user.is_active and user.role in ROLES


# ---------------------------------------------------------------- login limits

class LoginLimiter:
    """Counts failed logins in memory. The server is one process, so this is enough."""

    def __init__(self):
        self.fails = defaultdict(deque)

    def _recent(self, key):
        q = self.fails[key]
        cutoff = time.monotonic() - LOGIN_WINDOW_SECONDS
        while q and q[0] < cutoff:
            q.popleft()
        return q

    def blocked(self, ip, username):
        return (len(self._recent(f'ip:{ip}')) >= LOGIN_FAILS_PER_IP
                or len(self._recent(f'user:{username.lower()}')) >= LOGIN_FAILS_PER_USER)

    def fail(self, ip, username):
        now = time.monotonic()
        self.fails[f'ip:{ip}'].append(now)
        self.fails[f'user:{username.lower()}'].append(now)

    def success(self, username):
        self.fails.pop(f'user:{username.lower()}', None)


limiter = LoginLimiter()


def client_ip(request):
    """The caller's address. Proxy headers count only when MCP_TRUST_PROXY is on, because
    anyone can send them."""
    if os.environ.get('MCP_TRUST_PROXY') == '1':
        forwarded = request.headers.get('cf-connecting-ip') or request.headers.get('x-forwarded-for', '')
        if forwarded:
            return forwarded.split(',')[0].strip()
    return request.client.host if request.client else 'unknown'


# ---------------------------------------------------------------- database steps (sync)

def _cleanup():
    """Drop codes and tokens that ended more than a day ago."""
    McpToken.objects.filter(expires_at__lt=timezone.now() - timedelta(days=1)).delete()


def _save_token(kind, raw, client_id, seconds, grant=None, data=None):
    McpToken.objects.create(kind=kind, token_hash=_hash(raw), client_id=client_id, grant=grant,
                            data=data or {}, expires_at=timezone.now() + timedelta(seconds=seconds))


def _live_row(kind, raw, client_id=None):
    """The row of a code or token that is not used, not expired and not revoked."""
    row = (McpToken.objects.select_related('grant', 'grant__user')
           .filter(kind=kind, token_hash=_hash(raw)).first())
    if row is None or row.expires_at <= timezone.now():
        return None
    if client_id is not None and row.client_id != client_id:
        return None
    if row.grant is not None and (row.grant.revoked_at or not user_allowed(row.grant.user)):
        return None
    return row


def _issue(grant, client_id, scopes, resource):
    """A new access token and refresh token for a grant."""
    _cleanup()
    access, refresh = _new_secret(), _new_secret()
    data = {'scopes': scopes, 'resource': resource}
    _save_token('access', access, client_id, ACCESS_SECONDS, grant, data)
    _save_token('refresh', refresh, client_id, REFRESH_SECONDS, grant, data)
    return OAuthToken(access_token=access, expires_in=ACCESS_SECONDS, scope=' '.join(scopes),
                      refresh_token=refresh)


def _use_once(row):
    """Mark a request, code or refresh token as used. False when it was used already."""
    return McpToken.objects.filter(pk=row.pk, used_at__isnull=True).update(used_at=timezone.now()) == 1


class DrishtiOAuthProvider:
    """The OAuthAuthorizationServerProvider of the MCP SDK, with the Drishti database."""

    async def get_client(self, client_id):
        row = await db(McpClient.objects.filter(client_id=client_id).first)()
        return OAuthClientInformationFull.model_validate(row.info) if row else None

    async def register_client(self, client_info: OAuthClientInformationFull):
        bad = [str(u) for u in client_info.redirect_uris or [] if not allowed_redirect(u)]
        if bad or not client_info.redirect_uris:
            raise RegistrationError(
                error='invalid_redirect_uri',
                error_description='This server only signs in to Claude and to local tools. '
                                  f'Redirect address not allowed: {", ".join(bad) or "none given"}.')
        if await db(McpClient.objects.count)() >= MAX_CLIENTS:
            raise RegistrationError(error='invalid_client_metadata',
                                    error_description='Too many clients are registered. Ask an admin.')
        client_info.scope = SCOPE
        await db(McpClient.objects.create)(client_id=client_info.client_id,
                                           info=client_info.model_dump(mode='json'))

    async def authorize(self, client, params: AuthorizationParams):
        raw = _new_secret()
        data = {
            'state': params.state,
            'scopes': params.scopes or [SCOPE],
            'code_challenge': params.code_challenge,
            'redirect_uri': str(params.redirect_uri),
            'redirect_uri_provided_explicitly': params.redirect_uri_provided_explicitly,
            'resource': params.resource,
            'client_name': client.client_name or 'An MCP client',
        }
        await db(_save_token)('request', raw, client.client_id, REQUEST_SECONDS, None, data)
        return f'{issuer_url()}/login?request={raw}'

    async def load_authorization_code(self, client, authorization_code):
        row = await db(_live_row)('code', authorization_code, client.client_id)
        if row is None or row.used_at:
            return None
        d = row.data
        return AuthorizationCode(
            code=authorization_code, scopes=d['scopes'], expires_at=row.expires_at.timestamp(),
            client_id=row.client_id, code_challenge=d['code_challenge'], redirect_uri=d['redirect_uri'],
            redirect_uri_provided_explicitly=d['redirect_uri_provided_explicitly'],
            resource=d.get('resource'), subject=str(row.grant.user_id))

    async def exchange_authorization_code(self, client, authorization_code):
        def run():
            row = _live_row('code', authorization_code.code, client.client_id)
            if row is None or not _use_once(row):
                raise TokenError(error='invalid_grant', error_description='The code is not valid any more.')
            return _issue(row.grant, client.client_id, authorization_code.scopes, authorization_code.resource)
        return await db(run)()

    async def load_refresh_token(self, client, refresh_token):
        def run():
            row = _live_row('refresh', refresh_token, client.client_id)
            if row is None:
                return None
            if row.used_at:
                # A used refresh token came back: someone has a copy. End the whole grant.
                McpGrant.objects.filter(pk=row.grant_id).update(revoked_at=timezone.now())
                return None
            return RefreshToken(token=refresh_token, client_id=row.client_id, scopes=row.data['scopes'],
                                expires_at=int(row.expires_at.timestamp()), resource=row.data.get('resource'),
                                subject=str(row.grant.user_id))
        return await db(run)()

    async def exchange_refresh_token(self, client, refresh_token, scopes):
        def run():
            row = _live_row('refresh', refresh_token.token, client.client_id)
            if row is None or not _use_once(row):
                raise TokenError(error='invalid_grant', error_description='The refresh token is not valid any more.')
            # A client may ask for fewer scopes, never for more.
            wanted = [s for s in (scopes or refresh_token.scopes) if s in refresh_token.scopes]
            return _issue(row.grant, client.client_id, wanted or refresh_token.scopes, refresh_token.resource)
        return await db(run)()

    async def load_access_token(self, token):
        def run():
            row = _live_row('access', token)
            if row is None:
                return None
            grant = row.grant
            now = timezone.now()
            if grant.last_used_at is None or (now - grant.last_used_at).total_seconds() > 60:
                McpGrant.objects.filter(pk=grant.pk).update(last_used_at=now)
            return AccessToken(token=token, client_id=row.client_id, scopes=row.data['scopes'],
                               expires_at=int(row.expires_at.timestamp()), resource=row.data.get('resource'),
                               subject=str(grant.user_id), claims={'grant': grant.pk})
        return await db(run)()

    async def revoke_token(self, token):
        def run():
            row = McpToken.objects.filter(token_hash=_hash(token.token)).first()
            if row is not None and row.grant_id:
                McpGrant.objects.filter(pk=row.grant_id, revoked_at__isnull=True).update(revoked_at=timezone.now())
        await db(run)()


# ---------------------------------------------------------------- login page

PAGE_HEADERS = {
    # Nobody may show this page inside a frame (clickjacking), and it loads nothing.
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
}

PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in to Drishti</title>
<style>
body {{ font-family: system-ui, sans-serif; background: #f1f5f9; color: #0f172a; margin: 0; }}
main {{ max-width: 420px; margin: 8vh auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; }}
h1 {{ font-size: 20px; margin: 0 0 6px; }}
p, li {{ font-size: 14px; line-height: 1.5; color: #334155; }}
label {{ display: block; font-size: 14px; margin-top: 14px; }}
input {{ width: 100%; box-sizing: border-box; padding: 9px 10px; margin-top: 4px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 15px; }}
.row {{ display: flex; gap: 10px; margin-top: 20px; }}
button {{ flex: 1; padding: 10px; border-radius: 8px; border: 1px solid #1d4ed8; background: #1d4ed8; color: #fff; font-size: 15px; cursor: pointer; }}
button.cancel {{ background: #fff; color: #334155; border-color: #cbd5e1; }}
.error {{ background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 8px 10px; border-radius: 8px; font-size: 14px; }}
</style></head><body><main>
<h1>Sign in to Drishti</h1>
<p><b>{client}</b> wants to use Drishti as you. With your role it can:</p>
<ul><li>read projects, batches, classes, training runs and their results</li>
<li>start crop jobs, create and change training jobs, start and stop runs, and control the AI admin</li></ul>
<p>It can not delete anything or manage users. You can end this access any time on your Drishti Profile page.</p>
{error}
<form method="post" action="login">
<input type="hidden" name="request" value="{request}">
<label>Username<input name="username" autocomplete="username" required autofocus value="{username}"></label>
<label>Password<input name="password" type="password" autocomplete="current-password" required></label>
<div class="row"><button class="cancel" name="action" value="cancel" formnovalidate>Cancel</button>
<button name="action" value="allow">Sign in and allow</button></div>
</form></main></body></html>"""


def _page(request_raw, client, error='', username='', status=200):
    body = PAGE.format(client=html.escape(client), request=html.escape(request_raw),
                       username=html.escape(username),
                       error=f'<p class="error">{html.escape(error)}</p>' if error else '')
    return HTMLResponse(body, status_code=status, headers=PAGE_HEADERS)


def _gone():
    return HTMLResponse('<!doctype html><title>Sign-in ended</title><p>This sign-in link is not valid any more. '
                        'Start the connection again from Claude.</p>', status_code=400, headers=PAGE_HEADERS)


def _finish(row, user):
    """The user said yes: a grant and a one-time code. Returns the address to go back to."""
    d = row.data
    with transaction.atomic():
        if not _use_once(row):
            return None
        grant = McpGrant.objects.create(user=user, client_id=row.client_id, client_name=d.get('client_name', '')[:200],
                                        scopes=d['scopes'])
        code = _new_secret()
        _save_token('code', code, row.client_id, CODE_SECONDS, grant, {
            k: d[k] for k in ('scopes', 'code_challenge', 'redirect_uri', 'redirect_uri_provided_explicitly', 'resource')})
    return construct_redirect_uri(d['redirect_uri'], code=code, state=d.get('state'))


async def login_page(request: Request) -> Response:
    if request.method == 'GET':
        raw = request.query_params.get('request', '')
        row = await db(_live_row)('request', raw)
        if row is None or row.used_at:
            return _gone()
        return _page(raw, row.data.get('client_name', ''))

    form = await request.form()
    raw = str(form.get('request', ''))
    row = await db(_live_row)('request', raw)
    if row is None or row.used_at:
        return _gone()
    client = row.data.get('client_name', '')
    if form.get('action') == 'cancel':
        if not await db(_use_once)(row):
            return _gone()
        return RedirectResponse(construct_redirect_uri(row.data['redirect_uri'], error='access_denied',
                                                       state=row.data.get('state')), status_code=302)

    username = str(form.get('username', '')).strip()[:150]
    password = str(form.get('password', ''))
    ip = client_ip(request)
    if limiter.blocked(ip, username):
        return _page(raw, client, 'Too many failed sign-ins. Wait 15 minutes and try again.', username, 429)
    user = await db(authenticate)(username=username, password=password)
    if user is None:
        limiter.fail(ip, username)
        return _page(raw, client, 'Wrong username or password.', username, 401)
    if not user_allowed(user):
        return _page(raw, client, 'Only super admins, ML engineers and data admins can connect Claude.', username, 403)
    limiter.success(username)
    target = await db(_finish)(row, user)
    if target is None:
        return _gone()
    return RedirectResponse(target, status_code=302)


def mint_api_token(user_id):
    """A short JWT for the normal REST API, the same kind the web app gets at login."""
    import datetime as dt
    import jwt
    from django.conf import settings
    user = User.objects.get(pk=user_id)
    payload = {'user_id': user.id, 'username': user.username, 'role': user.role,
               'exp': dt.datetime.utcnow() + dt.timedelta(minutes=5)}
    return jwt.encode(payload, settings.SECRET_KEY, algorithm='HS256'), user
