# Getting Started

This guide walks you from a fresh clone to a running Drishti instance with one annotated image.

## Prerequisites

| Requirement      | Minimum                | Notes                                         |
| ---------------- | ---------------------- | --------------------------------------------- |
| Docker Engine    | 24.x                   | Includes Compose v2                           |
| NVIDIA drivers   | 535+                   | Only if you want GPU-accelerated inference    |
| NVIDIA Container Toolkit | Installed      | Required by `docker-compose.yml`              |
| Disk             | 20 GB free             | Model weights + Docker images + media         |
| RAM              | 8 GB                   | 16 GB recommended when running inference      |

For native (non-Docker) development:

| Requirement | Minimum | Notes                                        |
| ----------- | ------- | -------------------------------------------- |
| Python      | 3.11    | Use `uv` or `venv` — do not use system Python |
| Node        | 20.x    | LTS recommended                              |
| PostgreSQL  | 14+     | SQLite works for dev but is not tested in CI |

## 1. Clone and configure

```bash
git clone https://github.com/your-org/drishti-annotation-tool.git
cd drishti-annotation-tool
cp backend/.env.example backend/.env
```

Open `backend/.env` and fill in at minimum:

```env
SECRET_KEY=generate-a-long-random-string
DB_NAME=drishti
DB_USER=postgres
DB_PASS=postgres
DB_HOST=db
DB_PORT=5432
```

R2 credentials are optional. If omitted, Drishti falls back to the local filesystem — see [Cloud Storage](cloud-storage.md).

## 2. Start the stack (Docker)

```bash
docker compose up -d
docker compose logs -f backend    # watch migrations and first-run seeding
```

Compose brings up seven services:

| Service    | Port   | Role                                    |
| ---------- | ------ | --------------------------------------- |
| `frontend` | 3000   | React dev server (Vite + HMR)           |
| `backend`  | 8000   | Django REST API                         |
| `db`       | 5432   | PostgreSQL 14                           |
| `celery`   | —      | Background worker (inference, video)    |
| `rabbit-mq`| 5672 / 15672 | Broker + management UI            |
| `pgadmin`  | 5050   | DB browser (admin@admin.com / root)     |

## 3. Create the first admin user

The default credentials baked into the compose flow are:

```
Username: admin
Password: admin123
Role:     ML Engineer (full access)
```

> Change the password in **Profile → Change Password** immediately after first login.

To create additional users through the UI: **Users → New User** (Super Admin / ML Engineer only).

## 4. Label your first image

1. **Import** — Dashboard → Batches → **New Batch** → paste a Google Drive folder or zip link, or upload a local zip.
2. **Wait** — Drishti downloads, extracts, and optionally runs a selected YOLO model. Progress streams into the batch card.
3. **Assign** — open the batch → **Assign** → pick annotators and a distribution strategy.
4. **Annotate** — from the annotator's "My Work" view, open the first image and press `B` to draw a box. `Ctrl+S` saves, `D` advances.
5. **Verify** — an admin opens the batch and presses `V` to verify images one by one, or **Flag** with a reason.
6. **Export** — batch page → **Download → Export YOLO Zip** → optionally filter by class, quality, or verification state.

## 5. Native (non-Docker) setup

### Backend

```bash
cd backend
uv venv .venv
source .venv/bin/activate
uv pip install -r requirements.txt
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver 0.0.0.0:8000
```

Start a Celery worker in a second shell:

```bash
source .venv/bin/activate
celery -A drishti worker -l INFO
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

The frontend expects the API at `http://localhost:8000` — override with `VITE_API_URL` in a `.env.local`.

## Troubleshooting

| Symptom                            | Likely cause                                            | Fix                                                     |
| ---------------------------------- | ------------------------------------------------------- | ------------------------------------------------------- |
| `CUDA error: no kernel image`      | Driver / CUDA / PyTorch mismatch                        | Update NVIDIA drivers to 535+; rebuild the backend image |
| Images never leave "Inferred"      | Celery worker down                                      | `docker compose logs celery`                            |
| 401 on every request               | JWT cookie blocked by browser                           | Ensure API and UI share the same origin or configure CORS |
| Postgres migrations fail           | Stale volume from prior run                             | `docker compose down -v` (drops data)                   |
| R2 upload "Access Denied"          | Bucket CORS or wrong endpoint                           | See [Cloud Storage](cloud-storage.md)                   |

## Next steps

- Tune QA thresholds → [Quality Assurance](quality-assurance.md)
- Wire R2 → [Cloud Storage](cloud-storage.md)
- Ship it → [Deployment](deployment.md)
