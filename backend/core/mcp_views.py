"""Claude connections (the MCP server) on the Profile page: who is connected, what the
tools did, and a button to end a connection. See core/mcp_server/ and docs/mcp.md."""
import os

from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import McpCallLog, McpGrant

ADMIN_ROLES = {'super_admin', 'ml_engineer', 'data_admin'}
CALLS_SHOWN = 40


def _forbidden(request):
    if getattr(request.user, 'role', None) in ADMIN_ROLES:
        return None
    return Response({'error': 'Only admins can connect Claude.'}, status=403)


def _mine(request, rows):
    """A super admin sees everyone's rows, the others only their own."""
    if request.user.role == 'super_admin':
        return rows
    return rows.filter(user=request.user)


@api_view(['GET'])
def connections(request):
    denied = _forbidden(request)
    if denied:
        return denied
    url = os.environ.get('MCP_PUBLIC_URL', '').rstrip('/')
    grants = _mine(request, McpGrant.objects.select_related('user')).filter(revoked_at__isnull=True)[:100]
    calls = _mine(request, McpCallLog.objects.select_related('user'))[:CALLS_SHOWN]
    return Response({
        'connect_url': f'{url}/mcp' if url else None,
        'connections': [{
            'id': g.id, 'client': g.client_name, 'user': g.user.username, 'mine': g.user_id == request.user.id,
            'created_at': g.created_at, 'last_used_at': g.last_used_at,
        } for g in grants],
        'calls': [{
            'id': c.id, 'tool': c.tool, 'user': c.user.username if c.user else None, 'ok': c.ok,
            'error': c.error, 'arguments': c.arguments, 'duration_ms': c.duration_ms, 'created_at': c.created_at,
        } for c in calls],
    })


@api_view(['POST'])
def revoke(request, pk):
    denied = _forbidden(request)
    if denied:
        return denied
    grant = _mine(request, McpGrant.objects.all()).filter(pk=pk).first()
    if grant is None:
        return Response({'error': 'Connection not found.'}, status=404)
    if grant.revoked_at is None:
        grant.revoked_at = timezone.now()
        grant.save(update_fields=['revoked_at'])
    return Response({'id': grant.id, 'revoked_at': grant.revoked_at})
