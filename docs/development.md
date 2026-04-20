# Development

How to hack on Drishti.

## Dev loop

The fastest loop is Docker Compose with source volumes mounted:

```sh
docker compose up -d
docker compose logs -f backend
```

The frontend container runs Vite with HMR; the backend runs Django's `runserver`. Edits to Python or JSX hot-reload.

For heavier Python work (profiling, debugger) you'll want a native venv:

```sh
cd backend
uv venv .venv
source .venv/bin/activate
uv pip install -r requirements.txt
python manage.py runserver
```

And run Postgres + RabbitMQ from Compose:

```sh
docker compose up -d db rabbit-mq
```

## Repository layout

```
backend/
├── core/              # The Django app — everything lives here
│   ├── models.py      # 8 Django models
│   ├── views.py       # DRF ViewSets (this is the biggest file)
│   ├── serializers.py # DRF serializers
│   ├── storage.py     # R2 client + local fallback
│   ├── utils.py       # Video split, YOLO inference, QA detectors
│   ├── middleware.py  # JWT auth
│   ├── urls.py
│   └── migrations/
└── drishti/           # Project: settings, Celery, URL router

frontend/
├── src/
│   ├── pages/         # Route-level components (one per URL)
│   ├── components/    # Reusable UI
│   ├── stores/        # Zustand stores
│   ├── services/      # Axios + prefetch cache
│   ├── hooks/
│   ├── index.css      # Tailwind directives + bespoke CSS animations
│   └── main.jsx
├── public/            # Static assets served as-is
├── tailwind.config.js
└── vite.config.js
```

## Code style

### Python

- Follow `PEP 8` / `black` defaults (88-char lines).
- Don't add type hints retroactively; do add them to new signatures.
- Keep views thin — push business logic into `utils.py` or model methods.
- Celery tasks go in `core/utils.py` next to the helpers they call.
- Prefer `select_related` / `prefetch_related` over N+1 queries. Use `django-debug-toolbar` locally.

### JavaScript / React

- Functional components only. Hooks for state.
- Stores (`stores/`) own cross-component state; colocate component-local state in the component.
- Tailwind for styling — avoid one-off CSS files. Shared animations go in `src/index.css`.
- Zustand selectors: return scalars, not new objects, or use `shallow` to avoid render loops.
- File names: `PascalCase.jsx` for components, `camelCase.js` for everything else.

### Commits

Short, present-tense commit subjects grouped by type:

```
feat: smart-assign strategy respecting prior load
fix: prevent double-count when rectifying flagged images
docs: flesh out quality-assurance thresholds
refactor: extract R2 presigner into storage.py
```

See `CHANGELOG/` for recent examples.

## Linting

### Frontend

```sh
cd frontend
npm run lint
```

ESLint config is flat (`eslint.config.js`); rules come from `@eslint/js` + `eslint-plugin-react-hooks` + `eslint-plugin-react-refresh`.

### Backend

Drishti doesn't pin a Python linter today. If you want one locally:

```sh
uv pip install ruff
ruff check backend/
```

## Tests

Tests are sparse today (`backend/core/tests.py` is a stub). Before shipping substantive backend changes, add a `TestCase` that exercises the happy path and at least one failure mode:

```sh
cd backend
python manage.py test core
```

Frontend tests are not set up yet. If you add them, prefer Vitest + React Testing Library and keep tests colocated (`Component.jsx` + `Component.test.jsx`).

## Database migrations

Any change to `backend/core/models.py` requires a migration:

```sh
python manage.py makemigrations core
python manage.py migrate
```

Keep migrations backward-compatible with the previous deploy — see the rule in [Deployment](deployment.md).

## Adding a YOLO detector

The three QA detectors live in `core/utils.py`. To add a fourth:

1. Implement `def validate_<name>(image, annotation) -> tuple[bool, float]:` returning `(flag, score)`.
2. Add a `quality_status` choice on `Annotation` in `models.py` and create a migration.
3. Call the detector from `validate_annotation(...)` and write the result to `annotation.quality_status` / `quality_score`.
4. Surface the new status on the frontend filter drop-down in `BatchDetail.jsx` and the per-annotation badge in `Annotate.jsx`.
5. Update the docs at [Quality Assurance](quality-assurance.md).

## Adding an API endpoint

1. Add a method to the relevant `ViewSet` in `core/views.py` and decorate with `@action(detail=…, methods=[…])`.
2. Add a serializer in `core/serializers.py` if the response shape is new.
3. Wire permissions via DRF `permission_classes`.
4. Hit the endpoint from the frontend in `src/services/api.js`.
5. Document it in [API Reference](API_Reference.md).

## Adding a frontend page

1. Create `src/pages/YourPage.jsx`.
2. Register the route in `src/App.jsx`.
3. If it's admin-only, wrap in `<PrivateRoute allowedRoles={[…]}>`.
4. Add nav entry in `src/components/Layout.jsx`.

## PR checklist

Before you open a PR:

- [ ] Linter is clean (`npm run lint` and `ruff check backend/`)
- [ ] Manual smoke test of the changed workflow
- [ ] New Python code has at least one test
- [ ] Migrations are backward-compatible
- [ ] Docs updated (this folder, README, or `TECHNICAL.md`)
- [ ] Commit messages follow the style above
- [ ] Screenshots for UI changes
