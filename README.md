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
- **Smart Assignment**: Intelligent image distribution algorithms for balanced workload allocation.
- **Work Reallocation**: Redistribute images between annotators for optimal load balancing.
- **Bulk Operations**: Delete multiple images at once for efficient batch management.

### 🔍 Quality Assurance & Validation

- **Automatic Quality Validation**: AI-powered quality checks for annotations including:
  - **Blur Detection**: Laplacian variance analysis to identify blurry bounding boxes
  - **Pixelation Detection**: Edge density analysis to detect pixelated regions
  - **Small Object Detection**: Area-based validation with per-class thresholds
- **Quality Status Tracking**: Each annotation tracks quality status (okay, blurry, pixelated, small_object, unknown).
- **Quality Issue Suppression**: Mark false positives with notes and track suppression history.
- **Background Validation**: Run validation on entire batches with progress tracking and resumable processing.
- **Quality Filtering**: Filter images by quality status (all, issues, okay) for efficient QA workflows.
- **Validation Summary**: Comprehensive quality statistics and issue rate tracking per batch.

### 📊 Advanced Analytics & Performance Tracking

- **Annotator Performance Metrics**: Real-time tracking of:
  - Average seconds per frame
  - Average boxes per second
  - Average seconds per box
  - Total images annotated and boxes created
  - Total time spent per annotator
- **Batch-Specific Stats**: Performance metrics tracked both per-batch and overall.
- **Annotator QA Statistics**: Quality assurance metrics per annotator showing issue rates and quality distribution.
- **Load Balance Suggestions**: AI-powered recommendations for optimal work distribution.
- **Quality Distribution Analytics**: Visual breakdown of quality status across all annotations.
- **Interactive Statistics Dashboard**: Charts and graphs for progress tracking and quality monitoring.

### 🔎 Advanced Filtering & Search

- **Multi-Filter System**: Filter images by:
  - Assignment status (all, assigned, unassigned)
  - Image status (inferred, being_annotated, annotated, verified, completed)
  - Annotation count ranges (0, 1-5, 6-10, 11-20, 21+)
  - Class labels (filter by specific object classes)
  - Annotator (filter by assigned annotator)
  - Quality status (all, issues, okay)
- **Combined Filters**: Apply multiple filters simultaneously for precise image selection.
- **Pagination Support**: Efficient loading of large batches with infinite scroll.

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

### Authentication

- `POST /api/auth/login/` - User login

### Batches

- `GET /api/batches/` - List all batches
- `POST /api/batches/` - Create new batch from GDrive link
- `GET /api/batches/{id}/` - Get batch details
- `GET /api/batches/{id}/stats/` - Get batch statistics and analytics
- `GET /api/batches/{id}/images/` - List images in batch (with pagination and filters)
- `POST /api/batches/{id}/mark_completed/` - Mark batch as completed
- `POST /api/batches/{id}/update_labels/` - Update class labels for batch
- `POST /api/batches/{id}/validate_annotations/` - Run quality validation on all annotations
- `POST /api/batches/{id}/validate_image_annotations/` - Validate annotations for a specific image
- `GET /api/batches/{id}/validation_summary/` - Get validation summary and quality stats
- `GET /api/batches/{id}/annotator_qa_stats/` - Get annotator QA statistics
- `GET /api/batches/{id}/quality_issues/` - Get quality issues with filtering
- `GET /api/batches/{id}/all_image_ids/` - Get all image IDs for batch operations

### Images

- `GET /api/images/` - List images (with filters)
- `POST /api/images/{id}/save_annotations/` - Save annotations for an image
- `POST /api/images/bulk_delete/` - Bulk delete multiple images

### Users

- `GET /api/users/annotators/` - Get annotator stats and performance metrics
- `POST /api/images/smart_assign/` - Smart assignment with distribution algorithms
- `POST /api/images/reallocate/` - Reallocate work between annotators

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
