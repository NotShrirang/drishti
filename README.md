# Drishti - YOLO Annotation Tool

A web-based YOLO data annotation tool with user management and batch processing capabilities.

## Features

- **Data Upload**: Import data from Google Drive links
- **Batch Management**: Organize images into batches with metadata
- **Annotation Interface**: Drag-and-drop bounding box creation with keyboard shortcuts
- **User Management**: Three roles - ML Engineers, Data Admins, Data Annotators
- **Progress Tracking**: Track annotation progress per user and per batch
- **Auto-save**: Automatic saving of annotations

## Tech Stack

- **Frontend**: React, TailwindCSS, Zustand (state management)
- **Backend**: Django REST Framework, SQLite3

## Quick Start

### Backend Setup

```bash
cd backend
source .venv/bin/activate
python manage.py runserver
```

### Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

### Default Credentials

- **Username**: admin
- **Password**: admin123
- **Role**: ML Engineer (full access)

## Keyboard Shortcuts (Annotation Page)

| Key | Action |
|-----|--------|
| A | Previous image |
| D | Next image |
| Delete | Delete selected box |
| Ctrl+S | Save annotations |
| Ctrl+H | Hide labels and boxes |
| Ctrl+A | Show labels and boxes |
| Escape | Deselect / Cancel |

## User Roles

1. **ML Engineer**: Super admin access - can do everything
2. **Data Admin**: Can manage batches, assign images, view all data
3. **Data Annotator**: Can only annotate assigned images

## Image Status Flow

```
Inferred → Being Annotated → Annotated → Verified → Completed
```

## API Endpoints

- `POST /api/auth/login/` - User login
- `GET /api/batches/` - List all batches
- `POST /api/batches/` - Create new batch from GDrive link
- `GET /api/images/` - List images
- `POST /api/images/{id}/save_annotations/` - Save annotations
- `GET /api/users/annotators/` - Get annotator stats

## Project Structure

```
DrishtiV2/
├── backend/
│   ├── core/           # Django app with models, views, serializers
│   ├── drishti/        # Django project settings
│   ├── media/          # Uploaded batches stored here
│   └── db.sqlite3      # SQLite database
├── frontend/
│   ├── src/
│   │   ├── components/ # React components
│   │   ├── pages/      # Page components
│   │   ├── services/   # API service
│   │   └── stores/     # Zustand stores
│   └── index.html
└── README.md
```

