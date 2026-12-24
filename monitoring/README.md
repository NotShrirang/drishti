# Monitoring

Dashboards that show how much load the backend gets, where it comes from, how well the
server copes, and what takes long. Built with Grafana, Loki and Prometheus.

## How it works

1. The backend prints one JSON line per request to its container log: endpoint, user,
   client (desktop, web or mobile), status, duration, number of SQL statements and SQL
   time. The code is `RequestTimingMiddleware` in `backend/core/middleware.py`.
2. **Alloy** reads the logs of all Drishti containers from Docker and sends them to Loki.
3. **Loki** stores the logs for 30 days.
4. **node-exporter** reads CPU, memory and disk of the server. **Prometheus** stores them
   for 30 days.
5. **Grafana** draws the dashboards. It reads Loki, Prometheus, and the app database (with
   a read-only user) for the database numbers.

The monitoring stack is separate from the app stack. The app runs fine without it.

## Dashboards

| Dashboard | What it answers |
| --- | --- |
| Drishti - Load overview | How much load, from which client and user, response times, how full the workers are, which endpoints use the most time |
| Drishti - Slow requests and errors | The requests that took 1 second or more (with their slowest SQL), server errors, client errors, bot traffic, and a search over all container logs |
| Drishti - Image changes and sync | Who changed which image from which app, classes that were cleared, images that went back and forth, and the changes the server refused (retries, late copies, changes made on an old view). Search by image id or user |
| Drishti - Database | Connections in use, statements running now, lock waits, the most expensive SQL statements, table sizes |
| Drishti - Server | CPU, memory, disk space and disk activity of the whole machine |

The dashboards are files in `monitoring/grafana/dashboards/`. Grafana loads them when it
starts. A change made in the Grafana UI is not saved to the files. To keep one, export the
dashboard as JSON and replace the file.

## Setup

Run these from the repo root. The app stack must be running first, because the
monitoring stack joins its Docker network.

1. Make the settings file and fill in the two passwords.

   ```sh
   cp monitoring/.env.example monitoring/.env
   ```

2. Make the read-only database user. Use the same password as `GRAFANA_DB_PASSWORD`.

   ```sh
   docker exec -i drishti-db psql -U postgres -d postgres \
     -v grafana_password='THE_PASSWORD' < monitoring/init-db.sql
   ```

   The last line of the script turns on `pg_stat_statements`. It needs the database
   server option that `docker-compose.prod.yml` sets. With the dev compose file the two
   "SQL statements" panels stay empty, and everything else works.

3. Start the stack.

   ```sh
   docker compose --env-file monitoring/.env -f docker-compose.monitoring.yml up -d
   ```

4. Open Grafana and log in as `admin` with `GRAFANA_ADMIN_PASSWORD`.
   - On the machine itself: http://localhost:3001
   - Through the app's nginx (production): `https://<domain>/grafana/`. For this, set
     `GRAFANA_ROOT_URL` and `GRAFANA_SERVE_FROM_SUB_PATH=true` in `monitoring/.env`.

## Things to know

- **Loki needs a disk that is less than 90% full.** Above that it stops taking new logs.
  On a server with a full system disk, put the `drishti-loki` volume on another disk.
- **The first start prints some errors.** Alloy also sends the old lines of the container
  logs, and Loki refuses lines older than a week. This happens once and is harmless.
- **Requests without a route.** A request that no endpoint matches (a 404, or a request
  rejected for a missing login) is logged with the route `(no route)`. Bots that scan the
  public site show up there, and not as hundreds of separate endpoints.
- **No user data in the logs.** The request line has the SQL text of slow statements but
  never their values, and it has no request bodies.
- **The "Server" dashboard is the whole machine.** Other programs on it count too.
- **Stop it** with the same command and `down`. Add `-v` to also delete the stored logs
  and numbers.
