"""Run the MCP server (tools for Claude). See core/mcp_server/ and docs/mcp.md."""
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = 'Run the MCP server for Claude on MCP_PORT (default 8010).'

    def handle(self, *args, **options):
        from core.mcp_server.app import build, port, transport_security
        from core.mcp_server.oauth import public_url

        self.stdout.write(f'MCP server on port {port()}, public address {public_url()}')
        build().run('streamable-http', host='0.0.0.0', port=port(), transport_security=transport_security())
