# Load and chaos tests

Tests the backend with made-up annotators who behave like real ones, and breaks things on
purpose while they work (Netflix "chaos monkey" style). Use it to find what is slow before
the annotators do, and to check that no saved work is lost when something fails.

## How it works

1. `docker-compose.yml` starts a **separate** copy of the backend and Postgres (project
   `drishti-loadtest`, port 8100, its own database and log folder, no R2 keys). Your real
   stack is not touched. The backend runs the production gunicorn command.
2. `seed_loadtest` (a Django command) fills it with made-up data shaped like the real
   database: one batch of 18k images, 5 classes, most images with 0 boxes, a few with 100+.
   Each annotator gets an equal slice. It only runs when `DRISHTI_LOADTEST=1` is set.
3. `locustfile.py` simulates the clients request for request:
   - **DesktopAnnotator** (default): update check, My Work, pages of 100, per image detail +
     file, prefetch 1 ahead and 1 behind, autosaves with status "annotated".
     Optionally "Download for offline" at start (`--offline-download`).
   - **WebAnnotator**: the webapp. Prefetch 5 ahead and 5 behind, "being_annotated" on open,
     500 ms debounced saves.
   - **Admin**: dashboard, batch list, batch page with filters, stats.
   Time per image comes from the real database (`profile.json`, median 19 s).
4. `chaos_monkey.py` attacks the stack during a run: kills gunicorn workers, restarts the
   backend, cuts or freezes the database, and turns on injected latency and errors through
   `backend/core/chaos.py`. It only touches containers of the `drishti-loadtest` project.
5. `run.sh` ties it together and writes `results/<time>-<name>/summary.md`: speed per
   request, failures, CPU and memory, chaos recovery times, the slowest SQL, and a **data
   check** (every save the server answered 200 to must be in the database).

## Run it

```bash
cd loadtest
uv venv .venv && source .venv/bin/activate && uv pip install locust psycopg2-binary
docker compose up -d
docker compose exec backend python manage.py migrate
docker compose exec db psql -U postgres -d drishti_loadtest -c "create extension if not exists pg_stat_statements"

./run.sh desktop25-real   --users 25 --time 10m --pace 1 --reset-data
./run.sh desktop25-stress --users 25 --time 5m  --pace 0 --reset-data
./run.sh desktop25-rush   --users 25 --time 5m  --offline-download 0.5 --reset-data
./run.sh desktop25-chaos  --users 25 --time 10m --pace 0.25 --chaos --reset-data

docker compose down        # stop. Add -v to delete the test database too.
```

Options of `run.sh`:

| Option | Meaning |
|---|---|
| `--users 25` | annotators at the same time (admins come on top) |
| `--admins 2` | admins at the same time |
| `--clients desktop` | `desktop`, `web` or `mix` |
| `--pace 1` | 1 = real speed, 0.25 = 4x faster, 0 = no waiting (stress) |
| `--offline-download 0.5` | share of desktop users who download their batch at start |
| `--chaos` | run the chaos monkey too |
| `--reset-data` | reseed first, so runs are comparable |

Try other server settings with variables in `loadtest/.env`, for example
`LT_GUNICORN_WORKERS=4`, `LT_GUNICORN_THREADS=16`, `LT_GUNICORN_RELOAD=` (no --reload),
`LT_BACKEND_CPUS=4`. Then `docker compose up -d` again.

The test users are `lt_annotator_001` and up, and `lt_admin`. All use the password `loadtest`.

## Better numbers from production

`profile.json` was measured on the laptop DB, which has little history. On the server:

```bash
python calibrate.py "host=127.0.0.1 port=5432 user=postgres dbname=<db>" > profile.json
```

It only reads.
