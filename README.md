# Drishti - YOLO Annotation Tool

A web-based YOLO data annotation tool with user management and batch processing capabilities.

## Features

### 🛠️ Annotation & Data Management

- **Data Upload**: Import data from Google Drive links (Folders, Zip files, or Raw Videos).
- **Batch Management**: Organize images into batches with metadata and progress tracking.
- **Advanced Annotation Interface**: Drag-and-drop bounding box creation with intelligent resizing and keyboard shortcuts.
- **Auto-save**: Real-time automatic saving of annotations to prevent data loss.
- **Class Management**: Support for custom class labels with color coding, including `classes.txt` import.

### 🤖 AI-Powered Workflow

- **YOLO Model Management**: Upload and version your own YOLO models (`.pt`, `.onnx`).
- **Video Processing Pipeline**: Automatically split raw videos into frames and run background YOLO inference to pre-populate annotations.
- **Model-Assisted Labeling**: Use active models to generate initial bounding boxes for faster annotation.

### 👥 Team & Work Management

- **User Management**: Multi-role system (ML Engineers, Data Admins, Data Annotators).
- **My Work Dashboard**: Dedicated view for annotators to track their assigned tasks and personal progress.
- **Progress Analytics**: Track annotation progress per user, per batch, and overall project status.

### 📱 Modern Web Capabilities

- **Progressive Web App (PWA)**: Install Drishti as a desktop or mobile app with offline support and fast loading.
- **Mobile Responsive Design**: Fully optimized UI for tablets and mobile devices, ensuring productivity on the go.
- **Touch Support**: Enhanced touch interactions for creating and editing annotations on mobile devices.

## Tech Stack

- **Frontend**: React 18, TailwindCSS, Zustand (state management), Lucide React (icons), Vite.
- **PWA Support**: `vite-plugin-pwa` for service worker and manifest management.
- **Backend**: Django REST Framework, SQLite3 (Default), Django Lifecycle Hooks.
- **ML Integration**: YOLOv8/v11 (Ultralytics) for inference and video processing.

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

| Key    | Action                |
| ------ | --------------------- |
| A      | Previous image        |
| D      | Next image            |
| Delete | Delete selected box   |
| Ctrl+S | Save annotations      |
| Ctrl+H | Hide labels and boxes |
| Ctrl+A | Show labels and boxes |
| Escape | Deselect / Cancel     |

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
