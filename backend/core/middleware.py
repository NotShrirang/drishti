import json
import os
import threading
import time
import logging

import jwt
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import connection
from django.http import JsonResponse

User = get_user_model()
timing_logger = logging.getLogger('core.middleware.timing')
# One JSON line per request on stdout, for the monitoring stack (see monitoring/).
request_logger = logging.getLogger('drishti.request')


class JWTAuthenticationMiddleware:
    """Middleware for JWT authentication"""
    
    # Paths that don't require authentication
    PUBLIC_PATHS = [
        '/api/auth/login/',
        '/api/desktop/',  # desktop app updates, checked by signature in the app
        '/api/downloads/',  # installer list for the Downloads page, shown before login too
        '/admin/',
    ]
    
    def __init__(self, get_response):
        self.get_response = get_response
    
    def __call__(self, request):
        # Skip non-API paths (admin, static, media, etc.)
        if not request.path.startswith('/api/'):
            return self.get_response(request)
        
        # Check if path is public
        for path in self.PUBLIC_PATHS:
            if request.path.startswith(path):
                return self.get_response(request)
        
        # Get token from header, or from query param for file download endpoints
        auth_header = request.headers.get('Authorization', '')

        if auth_header and auth_header.startswith('Bearer '):
            token = auth_header[7:]  # Remove 'Bearer ' prefix
        elif '/download_zip/' in request.path and request.GET.get('token'):
            token = request.GET['token']
        else:
            return JsonResponse(
                {'error': 'Authentication required'},
                status=401
            )
        
        if not token:
            return JsonResponse(
                {'error': 'Token not provided'},
                status=401
            )
        
        try:
            payload = jwt.decode(token, settings.SECRET_KEY, algorithms=['HS256'])
            user = User.objects.get(id=payload['user_id'])
            # A deactivated user may still hold a token (it lives 7 days). It stops
            # working at once.
            if not user.is_active:
                return JsonResponse(
                    {'error': 'This account is deactivated. Ask an admin.'},
                    status=401
                )
            request.user = user
            request._force_auth_user = user  # For DRF compatibility
        except jwt.ExpiredSignatureError:
            return JsonResponse(
                {'error': 'Token expired'},
                status=401
            )
        except jwt.InvalidTokenError:
            return JsonResponse(
                {'error': 'Invalid token'},
                status=401
            )
        except User.DoesNotExist:
            return JsonResponse(
                {'error': 'User not found'},
                status=401
            )
        except Exception as e:
            return JsonResponse(
                {'error': f'Authentication error: {str(e)}'},
                status=401
            )

        return self.get_response(request)


class _SqlTimer:
    """Counts and times the SQL statements of one request.

    Django only keeps a query log when DEBUG is on. This wrapper works with DEBUG off too,
    and it is cheap: one clock read before and after each statement.
    """

    KEEP_SLOWEST = 3

    def __init__(self):
        self.count = 0
        self.total_ms = 0.0
        self.slowest = []  # (ms, sql text), longest first

    def __call__(self, execute, sql, params, many, context):
        start = time.monotonic()
        try:
            return execute(sql, params, many, context)
        finally:
            ms = (time.monotonic() - start) * 1000
            self.count += 1
            self.total_ms += ms
            if len(self.slowest) < self.KEEP_SLOWEST or ms > self.slowest[-1][0]:
                # Only the SQL text is kept, never the values, so no user data gets logged.
                self.slowest.append((ms, str(sql)[:300]))
                self.slowest.sort(key=lambda item: item[0], reverse=True)
                del self.slowest[self.KEEP_SLOWEST:]


def _client_of(request):
    """Which app sent the request. The desktop and mobile apps send their own User-Agent."""
    agent = request.headers.get('User-Agent', '')
    if agent.startswith('drishti-desktop'):
        return 'desktop'
    # The mobile app loads images with Flutter's own HTTP client, which sends "Dart/...".
    if agent.startswith('drishti-mobile') or agent.startswith('Dart/'):
        return 'mobile'
    if 'Mozilla' in agent:
        return 'web'
    return 'other'


def _route_of(request):
    """The URL with its ids replaced by names, so all images count as one endpoint.

    /api/images/123/serve/ becomes /api/images/<pk>/serve/.
    """
    match = getattr(request, 'resolver_match', None)
    if match is None:
        # No view matched (a 404, or a request answered by a middleware). Random paths
        # from bots must not each become their own endpoint in the dashboard.
        return '(no route)'
    names = {str(value): name for name, value in match.kwargs.items()}
    parts = [f'<{names[part]}>' if part in names else part for part in request.path.split('/')]
    return '/'.join(parts)


class RequestTimingMiddleware:
    """Logs one line per request: endpoint, user, client, duration and SQL cost.

    Two lines are written. A text line goes to logs/api_timing.log, as before. A JSON line
    goes to stdout, where the monitoring stack (monitoring/, Grafana + Loki) picks it up.
    """

    SKIP_PREFIXES = ('/silk/', '/__debug__/', '/static/', '/media/')
    # A request slower than this also logs its slowest SQL statements.
    SLOW_MS = 1000

    # Requests running right now in this worker process. A worker has 8 threads, so 8 here
    # means this worker is full and new requests have to wait.
    _in_flight = 0
    _in_flight_lock = threading.Lock()

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        # Skip profiling infrastructure routes
        if any(request.path.startswith(p) for p in self.SKIP_PREFIXES):
            return self.get_response(request)

        cls = RequestTimingMiddleware
        with cls._in_flight_lock:
            cls._in_flight += 1
            in_flight = cls._in_flight

        sql = _SqlTimer()
        start = time.monotonic()
        try:
            with connection.execute_wrapper(sql):
                response = self.get_response(request)
        finally:
            with cls._in_flight_lock:
                cls._in_flight -= 1

        duration_ms = (time.monotonic() - start) * 1000
        query_count = sql.count
        total_query_ms = sql.total_ms

        user = getattr(request, 'user', None)
        username = (getattr(user, 'username', '') or 'anon') if user else 'anon'

        log_msg = (
            f"{request.method} {request.path} "
            f"user={username} "
            f"duration={duration_ms:.0f}ms "
            f"queries={query_count} "
            f"query_time={total_query_ms:.0f}ms "
            f"status={response.status_code}"
        )

        # Warn on slow requests (>500ms) or query-heavy requests (>20 queries)
        if duration_ms > 500 or query_count > 20:
            timing_logger.warning(f"SLOW {log_msg}")
        else:
            timing_logger.info(log_msg)

        try:
            self._log_json(request, response, username, duration_ms, sql, in_flight)
        except Exception:
            # Monitoring must never break a request.
            pass

        # Add timing headers so frontend can also see them
        response['X-Request-Duration-Ms'] = f"{duration_ms:.0f}"
        response['X-Query-Count'] = str(query_count)

        return response

    def _log_json(self, request, response, username, duration_ms, sql, in_flight):
        """Write the JSON line that the monitoring dashboards read."""
        forwarded = request.headers.get('X-Forwarded-For', '')
        entry = {
            't': 'req',
            'method': request.method,
            'route': _route_of(request),
            'status': response.status_code,
            'ms': round(duration_ms, 1),
            'sql_n': sql.count,
            'sql_ms': round(sql.total_ms, 1),
            'user': username,
            'client': _client_of(request),
            'agent': request.headers.get('User-Agent', '')[:60],
            'ip': request.headers.get('CF-Connecting-IP') or forwarded.split(',')[0].strip()
                  or request.META.get('REMOTE_ADDR', ''),
            'in_flight': in_flight,
            'pid': os.getpid(),
        }
        # For searching one image or one person in Grafana: {kind="req"} | json | image_id="123".
        user = getattr(request, 'user', None)
        if getattr(user, 'pk', None):
            entry['user_id'] = user.pk
        match = getattr(request, 'resolver_match', None)
        if match is not None and entry['route'].startswith('/api/images/<pk>/'):
            entry['image_id'] = match.kwargs.get('pk')
        device = request.headers.get('X-Drishti-Device')
        if device:
            entry['device'] = device[:64]
            entry['seq'] = request.headers.get('X-Drishti-Seq', '')[:20]
        change = getattr(request, 'drishti_change', None)
        if change:
            # What core/image_events.py did with the change: applied, unchanged, duplicate,
            # stale, overtaken or ignored.
            entry['change'] = change.get('outcome')
        if entry['route'] == '(no route)' or duration_ms >= self.SLOW_MS:
            entry['path'] = request.path[:200]
        if duration_ms >= self.SLOW_MS:
            entry['slow_sql'] = [
                {'ms': round(ms, 1), 'sql': text} for ms, text in sql.slowest
            ]
        request_logger.info(json.dumps(entry, separators=(',', ':')))
