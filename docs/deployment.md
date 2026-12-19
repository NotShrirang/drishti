# Deployment

This guide covers production deploys of Drishti using Docker Compose. The compose file `docker-compose.prod.yml` lives at the repo root and is the source of truth — this doc explains how to use it safely.

## Target topology

The production stack is similar to dev with a few substitutions:

| Service     | Dev                               | Prod                                              |
| ----------- | --------------------------------- | ------------------------------------------------- |
| Frontend    | Vite dev server + HMR (port 3000) | Nginx serving static build (port 80)              |
| Backend     | `runserver` (dev-only)            | Gunicorn behind the reverse proxy                 |
| DB          | Postgres 14                       | Postgres 14 with persistent volume and backups    |
| Broker      | RabbitMQ 3.7                      | RabbitMQ 3.7                                      |
| Worker      | `celery -l INFO`                  | `celery -l WARNING` with autoscaling              |
| Storage     | Local filesystem                  | Cloudflare R2 (presigned URLs)                    |
| TLS         | None                              | Terminated at the reverse proxy or edge           |

## Prerequisites

- Linux host with Docker 24.x and Compose v2
- 16 GB RAM, 4 vCPUs minimum (8+ cores if inference runs here)
- NVIDIA driver 535+ and the NVIDIA Container Toolkit (only if GPU inference runs here)
- A domain pointed at the host with HTTPS terminated via your reverse proxy of choice (Caddy, Traefik, nginx)
- A Cloudflare R2 bucket — see [Cloud Storage](cloud-storage.md)

## Configure

1. Clone and enter the repo on the host.

2. Create `backend/.env` from the example and set every secret:

```env
SECRET_KEY=<long random string>
DEBUG=False
ALLOWED_HOSTS=drishti.yourdomain.com
CSRF_TRUSTED_ORIGINS=https://drishti.yourdomain.com

DB_NAME=drishti
DB_USER=drishti
DB_PASS=<strong password>
DB_HOST=db
DB_PORT=5432

CELERY_BROKER_URL=amqp://admin:<strong password>@rabbit-mq:5672//

R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET_NAME=drishti-prod
R2_ENDPOINT=https://<account>.r2.cloudflarestorage.com
R2_PRESIGNED_URL_EXPIRY=14400
```

3. Review `docker-compose.prod.yml` and adjust:
   - Image tags (pin to released versions, not `latest`)
   - Postgres password (must match `DB_PASS`)
   - RabbitMQ credentials
   - Exposed ports (only the reverse proxy should be on :80/:443)
   - Volume mounts for media, model files, and DB data

## Build and run

```sh
docker compose -f docker-compose.prod.yml build
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml logs -f backend
```

Apply migrations (only needed on fresh installs — they also run on container start):

```sh
docker compose -f docker-compose.prod.yml exec backend python manage.py migrate
docker compose -f docker-compose.prod.yml exec backend python manage.py createsuperuser
```

## GPU support

The compose file already declares GPU reservations for the `backend` and `celery` services:

```yaml
deploy:
  resources:
    reservations:
      devices:
        - driver: nvidia
          count: all
          capabilities: [gpu]
```

Confirm the host exposes GPUs to Docker:

```sh
docker run --rm --gpus all nvidia/cuda:12.8.0-base-ubuntu22.04 nvidia-smi
```

If this fails, install the NVIDIA Container Toolkit and restart the Docker daemon.

## Reverse proxy

Terminate TLS at your proxy. A minimal Caddyfile:

```
drishti.yourdomain.com {
    encode zstd gzip
    reverse_proxy localhost:80
}
```

Nginx config equivalent: proxy to `backend:8000` for `/api/*` and `frontend:80` for everything else. The shipped `frontend/nginx.conf` handles SPA fallback and long-cache headers for static assets.

## Scaling

- **Celery workers** — scale with `docker compose up -d --scale celery=4`. Each worker claims one GPU if present, so size to GPU count.
- **Gunicorn workers** — tune `GUNICORN_WORKERS` (default is `2 * CPU + 1`). Watch memory — each Django worker holds its own connection pool.
- **Postgres** — tune `shared_buffers`, `work_mem`, `effective_cache_size` in `postgresql.conf`. The app's hot path is read-heavy; add read replicas before vertical scaling.

## Backups

The `db-backup` container makes a compressed dump of the database every hour (`scripts/db-backup.sh`). It starts with the rest of the stack.

| Folder | What | Kept |
|---|---|---|
| `hourly/` | every dump | 48 (two days) |
| `daily/` | the first dump of each day | 14 |
| `weekly/` | the first dump of each week | 8 |

- The same file sits in several folders as hard links, so it uses the disk once.
- Each dump is checked with `pg_restore --list` before it is kept.
- `status.json` in the folder says when the last dump worked, and the last error.
- No dump is made when the disk has less than 20 GB free (`MIN_FREE_GB`).
- Set `DB_BACKUP_DIR` to a folder on another disk than the database. On ml3 it is `/home/mlvm/drishti-backups` (root disk), while the database is on `/mnt/sdc_data`.
- The counts can be changed with `KEEP_HOURLY`, `KEEP_DAILY`, `KEEP_WEEKLY` and `BACKUP_EVERY_SECONDS`.

Check that a dump can be restored, without touching the live database:

```sh
scripts/db-restore-test.sh                     # the newest dump
scripts/db-restore-test.sh /path/to/file.dump  # a given one
```

Restore for real (this replaces the live data, so stop the app first):

```sh
C="docker compose -p drishti-prod -f docker-compose.prod.yml -f docker-compose.ml3.yml"
$C stop backend celery trainer ai-admin db-backup
docker cp /home/mlvm/drishti-backups/daily/<file>.dump drishti-db:/tmp/restore.dump
docker exec drishti-db pg_restore -U postgres -d postgres --clean --if-exists --no-owner /tmp/restore.dump
$C start backend celery trainer ai-admin db-backup
```

Media (if local, not R2):

```sh
rsync -a --delete ./backend/media/ backups/media/
```

R2 buckets are geo-replicated by Cloudflare — versioning and lifecycle rules live in the Cloudflare dashboard.

## Monitoring

- **Flower** (Celery) — the prod compose mounts it on a private port; proxy it at `/flower` behind auth.
- **RabbitMQ management** — `:15672` (behind auth).
- **Django logs** — `docker compose logs backend` streams JSON logs you can ship to Loki / CloudWatch.
- **pgAdmin** — useful during incidents; do not expose it to the public internet.

## Zero-downtime deploys

Drishti uses standard stateless containers, so:

1. Build the new image on the host or in CI and tag it.
2. `docker compose pull` to fetch.
3. Roll services one by one: `docker compose up -d --no-deps backend` then `celery` then `frontend`.
4. Migrations are backward-compatible within a release — never ship a migration that breaks the previous version in the same deploy.

## Production checklist

- [ ] `DEBUG=False`, `ALLOWED_HOSTS` pinned
- [ ] `SECRET_KEY` rotated and stored in a secret manager
- [ ] HTTPS terminated with a real certificate; HSTS enabled at the proxy
- [ ] Postgres password is not `postgres`
- [ ] RabbitMQ default credentials changed
- [ ] R2 credentials set and bucket CORS configured
- [ ] Admin user password rotated from `admin123`
- [ ] Backups running on a schedule and restore has been tested at least once
- [ ] Celery worker concurrency matches available GPU count
- [ ] `PYTHONDONTWRITEBYTECODE=1` and `PYTHONUNBUFFERED=1` set
- [ ] Log shipping configured
- [ ] Monitoring alerts on: queue depth, worker failures, 5xx rate, disk usage
