"""The MCP server: tools for Claude (web, desktop and mobile apps, Claude Code).

It runs in its own container ("python manage.py mcp_server"), on its own port and address.
See docs/mcp.md.

    oauth.py   sign-in: OAuth 2.1 with the normal Drishti login, tokens, the login page
    tools.py   the tools. Each one calls the normal REST API as the signed-in user, so
               the same role checks and rules apply as in the web app.
    app.py     puts the two together into one web app
"""
