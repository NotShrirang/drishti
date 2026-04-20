# Architecture

Drishti is a conventional four-tier web app (React SPA → Django REST API → Postgres + async workers → object storage) with a Celery pipeline on the side for anything that needs GPU or takes longer than a request.

## System diagram

```
┌──────────────────────────────────────────────────────────────┐
│                         Browser (PWA)                         │
│   React 19  ·  Zustand  ·  React Router  ·  Workbox cache     │
└──────────────────────────────────────────────────────────────┘
                   │ HTTPS (JWT in Authorization header)
                   ▼
┌──────────────────────────────────────────────────────────────┐
│                       Django REST API                         │
│   JWT middleware  ·  DRF ViewSets  ·  Role permissions        │
└──────────────────────────────────────────────────────────────┘
     │                 │                       │
     ▼                 ▼                       ▼
┌───────────┐   ┌────────────┐   ┌────────────────────────────┐
│ Postgres  │   │  RabbitMQ  │   │   Cloudflare R2 (S3)       │
│  (data)   │   │  (broker)  │   │   (images + model files)   │
└───────────┘   └─────┬──────┘   └────────────────────────────┘
                      ▼
              ┌───────────────────────┐
              │    Celery worker      │
              │   (GPU, PyTorch,      │
              │   OpenCV, gdown)      │
              └───────────────────────┘
```

## Request lifecycle

1. The SPA calls the API with a JWT in `Authorization: Bearer …`.
2. `core.middleware.JWTAuthenticationMiddleware` decodes the token and sets `request.user`.
3. DRF permission classes enforce role gates (`IsMLEngineer`, `IsDataAdmin`, etc.).
4. ViewSets in `core.views` read/write through the ORM and return JSON via `core.serializers`.
5. Long-running work (video split, inference, QA validation, zip export) is dispatched to Celery via `celery.delay()` and tracked via fields on the `Batch` / `Image` model.
6. The frontend polls batch / download status endpoints for progress.

## Async pipeline

```
GDrive link ─▶ download ─▶ (if video) split frames ─▶ YOLO inference
                                                          │
                                                          ▼
                                                   write annotations
                                                   upload to R2
                                                   mark images "inferred"
```

Each step writes incremental progress onto `Batch.processing_progress` (a JSON column) so the UI can render ETAs and per-stage counters.

## Frontend layout

```
frontend/src/
├── pages/           # Route-level components (Dashboard, Annotate, …)
├── components/      # Reusable UI (Layout, ThemeToggle, …)
├── stores/          # Zustand stores (auth, annotation, theme)
├── services/        # Axios API client + prefetch cache
├── hooks/           # Custom hooks (useAuthImage, …)
└── index.css        # Tailwind + bespoke animations
```

Key stores:

| Store               | Responsibilities                                        |
| ------------------- | ------------------------------------------------------- |
| `authStore`         | Login, JWT persistence, role helpers, user refresh      |
| `annotationStore`   | Active image, bboxes, undo/redo, autosave, selection    |
| `themeStore`        | Light / dark / system mode, localStorage, `<html>.dark` |

## Backend layout

```
backend/
├── drishti/        # Django project (settings, urls, celery)
└── core/           # Main app
    ├── models.py        # 8 models (User, Batch, Image, Annotation, …)
    ├── views.py         # DRF ViewSets — one per resource
    ├── serializers.py
    ├── storage.py       # R2 client + local fallback
    ├── utils.py         # Video split, inference, QA detectors
    └── middleware.py    # JWT auth
```

## Cross-cutting concerns

- **Authentication** — JWTs signed with `SECRET_KEY`, 24h expiry, stored in `localStorage`. Refresh is implicit via `GET /api/auth/me/`.
- **Authorization** — four roles with a hierarchical permission model. See [User Guide](user-guide.md#roles).
- **Image delivery** — for R2-backed images the API returns a 302 to a presigned URL (default 4h TTL). Local images stream through the API.
- **Soft delete** — `Batch.is_deleted` and `Image.is_active` flags drive the Trash page; no cascading deletes until explicit purge.
- **PWA** — `vite-plugin-pwa` generates a service worker that caches shell + API responses with Workbox strategies.

## Further reading

- [Data Model](data-model.md) — every table and status flow
- [Quality Assurance](quality-assurance.md) — detector internals
- [Cloud Storage](cloud-storage.md) — R2 and local-fallback details
