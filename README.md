# Drishti

Drishti is an AI-assisted YOLO annotation platform for teams shipping production computer vision models. It combines model-assisted labeling, team workflow management, automated quality assurance, and cloud storage in a single web app — taking raw images or videos and producing training-ready YOLO datasets.

![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![Django](https://img.shields.io/badge/Django-5.2-092e20?logo=django&logoColor=white)
![PyTorch](https://img.shields.io/badge/PyTorch-2.9-ee4c2c?logo=pytorch&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue)

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Installation](#installation)
- [Usage](#usage)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [User Roles](#user-roles)
- [Documentation](#documentation)
- [Project Structure](#project-structure)
- [Contributing](#contributing)
- [License](https://github.com/NotShrirang/drishti-annotation-tool/blob/main/LICENSE)

## Overview

Drishti is a full-stack annotation platform built for computer vision teams that run their own YOLO pipelines. It handles the end-to-end workflow: import images or videos, run your own YOLO model to pre-annotate, assign work across a team, validate quality automatically, verify annotations, and export YOLO / COCO / Pascal VOC datasets.

The stack is React 19 on the frontend, Django 5 + DRF on the backend, PostgreSQL for data, Celery + RabbitMQ for async inference and video processing, and optional Cloudflare R2 for image storage. GPU inference works out of the box via the NVIDIA Container Toolkit.

## Features

- **Model-assisted labeling** — upload your own YOLO models (`.pt`, `.onnx`) with versioning and run them as batch pre-annotators.
- **Video pipeline** — import raw videos, extract frames at a configurable stride, and run background inference to populate initial bounding boxes.
- **Team workflow** — four roles (Super Admin, ML Engineer, Data Admin, Data Annotator), smart assignment with load balancing, and a dedicated "My Work" dashboard.
- **Automated QA** — blur, pixelation, and small-object detection with per-class thresholds, suppression with audit log, and per-annotator QA stats.
- **Verification flow** — pending → verified → flagged → rectified, with reasons and timestamps.
- **Flexible export** — download all, annotated, verified, filtered, or manually selected images with YOLO-format labels, zipped server-side with progress tracking.
- **Analytics** — per-annotator performance (sec/frame, boxes/sec), class distribution, and quality breakdown, with 24h / 7d / 4w / 1y / custom time ranges.
- **Cloud storage** — Cloudflare R2 via presigned URLs for fast browser delivery; falls back to local filesystem when unconfigured.
- **PWA** — installable, offline-capable, Workbox-cached, mobile-responsive canvas with touch support and a dark mode.
- **Keyboard-first** — every common action has a shortcut.

## Tech Stack

| Layer      | Technology                                                     |
| ---------- | -------------------------------------------------------------- |
| Frontend   | React 19, Vite 5, TailwindCSS 3.4, Zustand 5, Plotly.js, Lucide |
| Backend    | Django 5.2, Django REST Framework 3.16, PyJWT, Gunicorn        |
| Data       | PostgreSQL 14 (SQLite fallback for dev)                        |
| Async      | Celery 5.4, RabbitMQ 3.7, Flower                               |
| ML         | Ultralytics 8.3, PyTorch 2.9, TorchVision 0.24, OpenCV 4.12    |
| Storage    | Cloudflare R2 (S3-compatible) via boto3                        |
| Infra      | Docker Compose, NVIDIA Container Toolkit, CUDA 12.8            |

## Desktop App for Annotators

`desktop/` has a native Linux app (Rust) for annotators. It has the same look and controls as the old PyQt Drishti tool, uses this backend's APIs, works offline and updates itself from the server. See [desktop/README.md](desktop/README.md). To release a new version, see [RELEASING_DESKTOP.md](RELEASING_DESKTOP.md).

## Installation

### Using Docker (recommended)

Docker Compose brings up the frontend, backend, Postgres, RabbitMQ, a Celery worker, and pgAdmin with a single command.

1. Clone the repo:

```sh
git clone https://github.com/NotShrirang/drishti-annotation-tool.git
```

2. Change into the project directory:

```sh
cd drishti-annotation-tool
```

3. Copy the example environment file:

```sh
cp backend/.env.example backend/.env
```

4. Start the stack:

```sh
docker compose up -d
```

5. Open http://localhost:3000 and sign in with `admin` / `admin123`.

### Manual Setup

Backend:

```sh
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver 0.0.0.0:8000
```

In a second terminal, start the Celery worker:

```sh
source backend/.venv/bin/activate
celery -A drishti worker -l INFO
```

Frontend:

```sh
cd frontend
npm install
npm run dev
```

The frontend expects the API at `http://localhost:8000`. Override with `VITE_API_URL` in `frontend/.env.local`.

## Usage

1. **Create a batch** — open **Batches → New Batch**, paste a Google Drive folder link, or upload a zip of images, or paste a link to a folder of raw videos. For videos, choose a YOLO model and a frame stride.
2. **Wait for processing** — Drishti downloads, extracts frames if needed, runs inference in the background, and marks the batch **Ready** when done.
3. **Assign work** — open the batch, click **Assign**, pick annotators, and choose an assignment strategy (even split, by count, or load-balanced).
4. **Annotate** — annotators open **My Work** and step through assigned images. Drawing, editing, undo/redo, and autosave all run on the canvas with keyboard shortcuts.
5. **Verify** — admins open annotated images and press `V` to verify and move on, or **Flag** an image with a reason.
6. **Validate quality** — run **Validate Annotations** on the batch to flag blurry, pixelated, or tiny bboxes. Suppress false positives with a note.
7. **Export** — from the batch page, choose **Download → Export YOLO Zip**. Filter by class, verification status, or quality, and track zip progress server-side.

## Keyboard Shortcuts

| Key      | Action                      |
| -------- | --------------------------- |
| `A`      | Previous image              |
| `D`      | Next image                  |
| `B`      | Box tool                    |
| `V`      | Select / verify and next    |
| `Delete` | Delete selected box         |
| `Ctrl+S` | Save annotations            |
| `Ctrl+Z` | Undo                        |
| `Ctrl+Y` | Redo                        |
| `Ctrl+H` | Hide labels and boxes       |
| `Ctrl+A` | Show labels and boxes       |
| `Escape` | Deselect / cancel           |
| `Space`  | Pan the canvas              |

## User Roles

| Role            | Capabilities                                                               |
| --------------- | -------------------------------------------------------------------------- |
| Super Admin     | Full system access — users, models, batches, analytics, trash.             |
| ML Engineer     | Manage YOLO models, create batches, assign work, run inference, analytics. |
| Data Admin      | Create batches, assign work, run validation, view analytics.               |
| Data Annotator  | Annotate assigned images, flag issues, view personal progress.             |

## Documentation

Full docs live in [`docs/`](docs/):

- [Getting Started](docs/getting-started.md) — local setup, first batch, troubleshooting.
- [Architecture](docs/architecture.md) — system diagram, request lifecycle, async flow.
- [User Guide](docs/user-guide.md) — role-by-role workflows and the annotate view.
- [Data Model](docs/data-model.md) — every Django model and status machine.
- [Quality Assurance](docs/quality-assurance.md) — detectors, thresholds, tuning.
- [Cloud Storage](docs/cloud-storage.md) — Cloudflare R2 and local fallback.
- [Deployment](docs/deployment.md) — Docker Compose, GPU, production checklist.
- [Development](docs/development.md) — repo layout, code style, PR conventions.
- [API Reference](docs/API_Reference.md) — every REST endpoint with examples.

For version pinning and deeper architectural detail, see [TECHNICAL.md](TECHNICAL.md). Release notes are in [CHANGELOG/](CHANGELOG/).

## Project Structure

```
drishti-annotation-tool/
├── backend/
│   ├── core/              # Django app (models, views, serializers, utils)
│   ├── drishti/           # Project settings, URL router, Celery config
│   ├── requirements.txt
│   └── Dockerfile.dev
├── frontend/
│   ├── src/
│   │   ├── pages/         # Route-level components
│   │   ├── components/    # Reusable UI (Layout, ThemeToggle, …)
│   │   ├── stores/        # Zustand stores (auth, annotation, theme)
│   │   ├── services/      # Axios client + prefetch cache
│   │   └── hooks/
│   ├── vite.config.js
│   └── package.json
├── docs/                  # Full documentation
├── CHANGELOG/             # Day-by-day release notes
├── docker-compose.yml     # Dev stack
├── docker-compose.prod.yml
├── TECHNICAL.md
└── README.md
```

## Contributing

Contributions are welcome. See [docs/development.md](docs/development.md) for the local dev loop, code layout, linting rules, and PR conventions.

## License

MIT — see [LICENSE](LICENSE).
