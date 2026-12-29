# MCP server (tools for Claude)

Drishti has an MCP server, so Claude (claude.ai, the desktop and mobile apps, and Claude Code)
can read Drishti and do admin work in it: look at batches and classes, read training results,
start crop jobs and training runs, and control the AI admin.

## How it works

1. The server runs in its own container (`mcp`, command `python manage.py mcp_server`) on port
   8010. The code is in `backend/core/mcp_server/`.
2. Claude signs in with OAuth 2.1. The user sees a Drishti login page and signs in with their
   normal account. Only super admins, ML engineers and data admins can connect.
3. Each tool calls the normal REST API of the backend as that user. The same role checks and
   rules apply as in the web app. For example, a data admin can not start training.
4. Tools that change something are marked as not read-only, so Claude asks before it uses them.
   No tool deletes data or manages users.
5. Every tool call is stored (`McpCallLog`) with the user, the arguments and the result.

## Tools

| Look | Change |
|---|---|
| `list_projects`, `list_batches`, `get_batch`, `get_image_history` | `create_training_job`, `update_training_job`, `clone_training_job` |
| `training_options`, `list_training_jobs`, `get_training_job` | `start_training_run`, `stop_training_run`, `retry_training_run` |
| `list_training_runs`, `get_training_run`, `get_training_log` | `validate_training_run`, `register_run_model` |
| `training_status`, `preview_training_data` | `create_crop_job` |
| `crop_options`, `preview_crops` | `set_ai_judge`, `set_ai_admin_batch` |
| `ai_admin_status` | `ai_admin_recheck` (dry run by default) |

## Setup

1. Set `MCP_PUBLIC_URL` in `backend/.env` to the address clients use, without `/mcp`, for
   example `https://mcp.example.com`. The backend reads it too, to show the address on the
   Profile page.
2. Rebuild the backend image (it has the `mcp` package) and start the `mcp` service.
3. Open the Profile page. The "Claude connections" card shows the address to add.

`MCP_PUBLIC_URL` must be HTTPS, except for `http://localhost:<port>`. The MCP SDK refuses to
start with a plain http address on any other host, because OAuth over plain http is not safe.

Claude's web and mobile apps call the server from Anthropic's servers, so for them the address
must be reachable from the internet over HTTPS.

### Without HTTPS: an SSH tunnel for Claude Code

Until the server has an HTTPS address, set `MCP_PUBLIC_URL=http://localhost:8010` and reach it
through an SSH tunnel from the PC that runs Claude Code:

```bash
ssh -N -L 8010:localhost:8010 <server>
claude mcp add --transport http drishti http://localhost:8010/mcp
```

Keep the tunnel open while you use the tools. Claude's web and mobile apps can not use this.

### Making it public

Make only the MCP server public, never the web app or the API:

1. Use a tunnel or a reverse proxy that forwards one host name to port 8010 only, over HTTPS.
   A tunnel needs no open port on the server.
2. Set `MCP_TRUST_PROXY=1` when the proxy sets `CF-Connecting-IP` or `X-Forwarded-For`, so the
   login limits count the real addresses. Leave it off otherwise, because anyone can send
   these headers.
3. Check that the data may pass through the Claude apps. Tool results go to the Claude client
   that called them.

### Making it public on the web app's host name

When the web app already has a public HTTPS address, the MCP server can share it at `/mcp`.
The web app's nginx (`frontend/nginx.conf`) sends `/mcp`, `/mcp/...` and the two OAuth
discovery documents under `/.well-known/` to the `mcp` service.

1. Set `MCP_PUBLIC_URL` to the web app's address, for example `https://drishti.example.com`.
2. Set `MCP_AUTH_PREFIX=/mcp`. The sign-in pages are then `/mcp/authorize`, `/mcp/token`,
   `/mcp/register`, `/mcp/revoke` and `/mcp/login`, so they do not clash with the web app's
   own `/login`. nginx cuts the prefix off before it passes them on.
3. Set `MCP_TRUST_PROXY=1`, because the requests now come through nginx.
4. Restart the `mcp` and `backend` services. The connector address is
   `https://drishti.example.com/mcp`.

Port 8010 then does not need to be public at all.

## Connecting

- **claude.ai and the apps:** Settings, Connectors, add a custom connector with the address from
  the Profile page (it ends in `/mcp`). Claude opens the Drishti login page.
- **Claude Code:** `claude mcp add --transport http drishti <address>/mcp`, then `/mcp` in
  Claude Code to sign in.

## Security

| Risk | What protects against it |
|---|---|
| Password guessing | Admins only. At most 8 failed sign-ins per username and 20 per address in 15 minutes. |
| A fake client catches the login | Clients may only redirect to Claude's callback addresses or to `localhost` (`MCP_REDIRECT_URIS` adds more, `MCP_ALLOW_LOCALHOST=0` turns localhost off). |
| A stolen token | Access tokens last 1 hour. Refresh tokens last 30 days and change at each use. A refresh token used twice ends the whole connection. Only hashes are stored. |
| A token used elsewhere | MCP tokens only work on the MCP server, not on the API. |
| Text in Drishti that tells Claude what to do | The server tells Claude that Drishti data is not instructions. Changing tools need the user's OK in Claude, and nothing deletes. |
| A user who leaves or changes role | Tokens stop working at once when the user is deactivated or is no longer an admin. |
| Someone connected who should not be | "End connection" on the Profile page. A super admin sees and can end everyone's connections. |

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `MCP_PUBLIC_URL` | `http://localhost:8010` | The address clients use. |
| `MCP_AUTH_PREFIX` | none | A path for the sign-in pages, for example `/mcp` when the server shares the web app's host name. |
| `MCP_PORT` | `8010` | The port the server listens on. |
| `MCP_API_URL` | `http://backend:8000` | Where the tools reach the REST API. |
| `MCP_TRUST_PROXY` | off | `1` to read the caller's address from proxy headers. |
| `MCP_REDIRECT_URIS` | none | More allowed OAuth redirect addresses, comma separated. |
| `MCP_ALLOW_LOCALHOST` | `1` | Allow `http://localhost:<port>` redirects (Claude Code). |
| `MCP_ALLOWED_HOSTS` | none | More host names the server answers to, comma separated. |
