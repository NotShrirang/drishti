import time
import logging

import jwt
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import connection, reset_queries
from django.http import JsonResponse

User = get_user_model()
timing_logger = logging.getLogger('core.middleware.timing')


class JWTAuthenticationMiddleware:
    """Middleware for JWT authentication"""
    
    # Paths that don't require authentication
    PUBLIC_PATHS = [
        '/api/auth/login/',
        '/api/desktop/',  # desktop app updates, checked by signature in the app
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


class RequestTimingMiddleware:
    """Logs per-request performance metrics: duration, query count, user."""

    SKIP_PREFIXES = ('/silk/', '/__debug__/', '/static/', '/media/')

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        # Skip profiling infrastructure routes
        if any(request.path.startswith(p) for p in self.SKIP_PREFIXES):
            return self.get_response(request)

        # Reset query log so we get an accurate count for this request only
        reset_queries()
        start = time.monotonic()

        response = self.get_response(request)

        duration_ms = (time.monotonic() - start) * 1000
        query_count = len(connection.queries)
        total_query_ms = sum(float(q.get('time', 0)) for q in connection.queries) * 1000

        user = getattr(request, 'user', None)
        username = getattr(user, 'username', 'anon') if user else 'anon'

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

        # Add timing headers so frontend can also see them
        response['X-Request-Duration-Ms'] = f"{duration_ms:.0f}"
        response['X-Query-Count'] = str(query_count)

        return response
