<img src="frontend/public/icons/Drishti.png" alt="Drishti Logo" width="400"/>

# Drishti - YOLO Annotation Tool

A powerful, production-ready web-based YOLO data annotation tool with advanced user management, AI-powered workflows, quality assurance, and cloud storage integration.

## Features

### 🛠️ Annotation & Data Management

- **Multi-Source Data Import**: Import data from Google Drive links (Folders, Zip files, or Raw Videos).
- **Batch Management**: Organize images into batches with metadata, progress tracking, and real-time status updates.
- **Advanced Annotation Interface**: Drag-and-drop bounding box creation with intelligent resizing, snapping, and keyboard shortcuts.
- **Undo/Redo Support**: Full undo/redo history for annotation operations to prevent accidental changes.
- **Auto-save**: Real-time automatic saving of annotations to prevent data loss.
- **Class Management**: Support for custom class labels with color coding, including `classes.txt` import.
- **Image Soft Delete**: Bulk delete multiple images with soft-delete for data recovery.
- **Trash Management**: Dedicated trash page for restoring or permanently deleting batches and images.
- **Batch Export**: Download images and YOLO annotations to server with background progress tracking.
- **Selective Download**: Export all images, only annotated/verified images, filtered subsets, or manually selected images.

### 🤖 AI-Powered Workflow

- **YOLO Model Management**: Upload and version your own YOLO models (`.pt`, `.onnx`) with class label extraction.
- **Video Processing Pipeline**: Automatically split raw videos into frames with configurable frame extraction intervals and run background YOLO inference to pre-populate annotations.
- **Model-Assisted Labeling**: Use active models to generate initial bounding boxes for faster annotation.
- **Incremental Processing**: Real-time progress tracking during video processing with images available for annotation as soon as they're processed.

### 👥 Team & Work Management

- **Multi-Role User System**:
  - **Super Admin**: Full system access with all capabilities
  - **ML Engineer**: Manage models, batches, and all annotation operations
  - **Data Admin**: Manage batches, assign images, view analytics
  - **Data Annotator**: Annotate assigned images only
- **My Work Dashboard**: Dedicated view for annotators to track their assigned tasks and personal progress.
- **Progress Analytics**: Track annotation progress per user, per batch, and overall project status.
- **Smart Assignment**: Intelligent image distribution algorithms for balanced workload allocation with customizable strategies.
- **Work Reallocation**: Redistribute images between annotators for optimal load balancing.
- **Load Balance Suggestions**: AI-powered recommendations for optimal work distribution.

### 🔍 Quality Assurance & Validation

- **Automatic Quality Validation**: AI-powered quality checks for annotations including:
  - **Blur Detection**: Laplacian variance analysis to identify blurry bounding boxes
  - **Pixelation Detection**: Edge density and frequency analysis to detect pixelated regions
  - **Small Object Detection**: Area-based validation with configurable per-class thresholds
- **Quality Status Tracking**: Each annotation tracks quality status (okay, blurry, pixelated, small_object, unknown).
- **Quality Issue Suppression**: Mark false positives with notes and track suppression history per user.
- **Background Validation**: Run validation on entire batches with progress tracking and resumable processing.
- **Quality Filtering**: Filter images by quality status (all, issues, okay) for efficient QA workflows.
- **Validation Summary**: Comprehensive quality statistics and issue rate tracking per batch.

### ✅ Verification Workflow

- **Multi-Stage Verification**: Images progress through verification stages (pending → verified → flagged → rectified).
- **Flag as Wrong**: Annotators can flag images with detailed reasons for admin review.
- **Verify & Next**: One-click verification with automatic navigation to next image.
- **Verification Status Tracking**: Track who verified or flagged each image with timestamps.

### 📊 Advanced Analytics & Performance Tracking

- **Annotator Performance Metrics**: Real-time tracking of:
  - Average seconds per frame
  - Average boxes per second
  - Average seconds per box
  - Total images annotated and boxes created
  - Total time spent per annotator
- **Batch-Specific Stats**: Performance metrics tracked both per-batch and overall.
- **Annotator QA Statistics**: Quality assurance metrics per annotator showing issue rates and quality distribution.
- **Interactive Statistics Dashboard**: Charts and graphs powered by Plotly.js for progress tracking and quality monitoring.
- **Flexible Time Ranges**: Analyze metrics over 24h, 7 days, 4 weeks, 1 year, or custom date ranges with smart aggregation.
- **Quality Distribution Analytics**: Visual breakdown of quality status across all annotations.

### 🔎 Advanced Filtering & Search

- **Multi-Filter System**: Filter images by:
  - Assignment status (all, assigned, unassigned)
  - Image status (inferred, being_annotated, annotated, verified, completed)
  - Annotation count ranges (0, 1-5, 6-10, 11-20, 21+)
  - Class labels (filter by specific object classes)
  - Annotator (filter by assigned annotator)
  - Quality status (all, issues, okay)
  - Verification status (pending, verified, flagged, rectified)
- **Combined Filters**: Apply multiple filters simultaneously for precise image selection.
- **Pagination Support**: Efficient loading of large batches with server-side pagination.
- **Image Navigation**: Quick navigation with keyboard shortcuts and image index input.

### ☁️ Cloud Storage Integration

- **Cloudflare R2 Support**: S3-compatible object storage for scalable image hosting.
- **Presigned URLs**: Secure, time-limited URLs for direct image access (configurable expiry up to 4 hours).
- **Automatic Upload**: Images automatically uploaded to R2 after processing.
- **Hybrid Storage**: Seamless fallback to local storage when R2 is not configured.

### 📱 Modern Web Capabilities

- **Progressive Web App (PWA)**: Install Drishti as a desktop or mobile app with offline support and fast loading.
- **Service Worker Caching**: Intelligent caching strategies for API responses and static assets.
- **Mobile Responsive Design**: Fully optimized UI for tablets and mobile devices.
- **Touch Support**: Enhanced touch interactions for creating and editing annotations on mobile devices.

### ⚡ Performance Optimizations

- **Image Prefetch Cache**: Prefetches upcoming images in background with pre-decoding for instant display.
- **R2 Presigned URLs**: Direct browser loading bypassing backend for faster image delivery.
- **Background Task Processing**: Celery workers for non-blocking video processing and inference.
- **GPU Acceleration**: NVIDIA GPU support for fast YOLO inference.
- **Efficient Database Queries**: Optimized queries with select_related for minimal database roundtrips.
- **Workbox Caching**: Smart caching strategies for offline-first experience.

## Tech Stack

### Backend

- **Framework**: Django 5.2, Django REST Framework 3.16
- **Database**: PostgreSQL 14 (with SQLite3 fallback for development)
- **Task Queue**: Celery 5.4 with RabbitMQ broker
- **Authentication**: Custom JWT middleware with PyJWT
- **WSGI Server**: Gunicorn 23.0

### Frontend

- **Framework**: React 19 with Vite 5
- **Styling**: TailwindCSS 3.4
- **State Management**: Zustand 5
- **Routing**: React Router DOM 6.30
- **Charts**: Plotly.js / React-Plotly.js
- **Icons**: Lucide React
- **PWA**: vite-plugin-pwa with Workbox

### ML & Computer Vision

- **YOLO**: Ultralytics YOLOv8/v11 (8.3.240)
- **Deep Learning**: PyTorch 2.9, TorchVision 0.24
- **Image Processing**: OpenCV 4.12, Pillow 12
- **Scientific Computing**: NumPy 2.2, SciPy 1.16

### Cloud & DevOps

- **Object Storage**: Cloudflare R2 (S3-compatible) via boto3
- **Containerization**: Docker, Docker Compose
- **GPU Support**: NVIDIA Container Toolkit with CUDA 12.8

## Quick Start

### Using Docker (Recommended)

```bash
# Development environment with hot reload
docker-compose up -d

# Production environment
docker-compose -f docker-compose.prod.yml up -d
```

### Manual Setup

#### Backend Setup

```bash
cd backend
python -m venv .venv
source .venv/bin/activate  # Linux/Mac
# or .venv\Scripts\activate  # Windows

pip install -r requirements.txt
python manage.py migrate
python manage.py runserver
```

#### Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

### Default Credentials

- **Username**: admin
- **Password**: admin123
- **Role**: ML Engineer (full access)

## Environment Variables

### Backend (.env)

```env
# Database
DB_NAME=drishti
DB_USER=postgres
DB_PASS=postgres
DB_HOST=localhost
DB_PORT=5432

# Cloudflare R2 (Optional)
R2_ACCESS_KEY_ID=your_access_key
R2_SECRET_ACCESS_KEY=your_secret_key
R2_BUCKET_NAME=drishti-bucket
R2_ENDPOINT=https://your-account.r2.cloudflarestorage.com
R2_PRESIGNED_URL_EXPIRY=14400  # 4 hours
```

## Keyboard Shortcuts (Annotation Page)

| Key    | Action                |
| ------ | --------------------- |
| A      | Previous image        |
| D      | Next image            |
| Delete | Delete selected box   |
| Ctrl+S | Save annotations      |
| Ctrl+H | Hide labels and boxes |
| Ctrl+A | Show labels and boxes |
| Ctrl+Z | Undo last action      |
| Ctrl+Y | Redo last action      |
| Escape | Deselect / Cancel     |
| V      | Verify and go to next |

## User Roles

| Role           | Capabilities                                                              |
| -------------- | ------------------------------------------------------------------------- |
| Super Admin    | Full system access - all operations                                       |
| ML Engineer    | Manage models, batches, users, and all annotation operations              |
| Data Admin     | Manage batches, assign images, view analytics, cannot manage models/users |
| Data Annotator | Annotate assigned images only, view personal progress                     |

## Image Status Flow

```
Inferred → Being Annotated → Annotated → Verified → Completed
                              ↓
                           Flagged → Rectified
```

## API Endpoints

### Authentication

- `POST /api/auth/login/` - User login
- `POST /api/auth/register/` - Create new user (ML Engineer/Super Admin only)
- `POST /api/auth/update-password/` - Update password
- `GET /api/auth/me/` - Get current user

### Batches

- `GET /api/batches/` - List all batches
- `POST /api/batches/` - Create new batch from GDrive link
- `POST /api/batches/upload/` - Upload batch from local files
- `GET /api/batches/{id}/` - Get batch details
- `GET /api/batches/{id}/stats/` - Get batch statistics and analytics
- `GET /api/batches/{id}/images/` - List images in batch (with pagination and filters)
- `GET /api/batches/{id}/all_image_ids/` - Get all image IDs for batch operations
- `POST /api/batches/{id}/mark_completed/` - Mark batch as completed
- `POST /api/batches/{id}/update_labels/` - Update class labels for batch
- `GET /api/batches/{id}/download_status/` - Get processing status with detailed progress
- `POST /api/batches/{id}/download_to_server/` - Export images and YOLO annotations to server (supports selective download)
- `GET /api/batches/{id}/server_download_status/` - Get export progress
- `GET /api/batches/{id}/download_zip/` - Download exported zip file

### Quality Validation

- `POST /api/batches/{id}/validate_annotations/` - Run quality validation on all annotations
- `POST /api/batches/{id}/validate_image_annotations/` - Validate annotations for a specific image
- `GET /api/batches/{id}/validation_summary/` - Get validation summary and quality stats
- `GET /api/batches/{id}/annotator_qa_stats/` - Get annotator QA statistics
- `GET /api/batches/{id}/quality_issues/` - Get quality issues with filtering

### Images

- `GET /api/images/` - List images (with filters)
- `GET /api/images/{id}/` - Get image details with annotations
- `GET /api/images/{id}/serve/` - Serve image file (with R2 redirect)
- `POST /api/images/{id}/save_annotations/` - Save annotations for an image
- `POST /api/images/{id}/verify/` - Mark image as verified
- `POST /api/images/{id}/flag/` - Flag image with reason
- `POST /api/images/{id}/rectify/` - Mark flagged image as rectified
- `POST /api/images/bulk_delete/` - Bulk delete multiple images
- `DELETE /api/images/{id}/` - Delete single image

### Users & Assignment

- `GET /api/users/` - List all users
- `GET /api/users/annotators/` - Get annotator stats and performance metrics
- `POST /api/images/smart_assign/` - Smart assignment with distribution algorithms
- `POST /api/images/reallocate/` - Reallocate work between annotators

### Models

- `GET /api/models/` - List YOLO models
- `POST /api/models/` - Upload new model
- `DELETE /api/models/{id}/` - Delete model

## Project Structure

```
drishti-annotation-tool/
├── backend/
│   ├── core/                    # Django app
│   │   ├── models.py           # Database models
│   │   ├── views.py            # API views
│   │   ├── serializers.py      # DRF serializers
│   │   ├── storage.py          # R2 storage client
│   │   ├── utils.py            # Video processing & validation
│   │   └── middleware.py       # JWT authentication
│   ├── drishti/                # Django project settings
│   │   ├── settings.py
│   │   └── celery.py           # Celery configuration
│   ├── media/                  # Local file storage
│   ├── requirements.txt
│   └── Dockerfile.dev
├── frontend/
│   ├── src/
│   │   ├── components/         # Reusable components
│   │   ├── pages/              # Page components
│   │   │   ├── Annotate.jsx   # Main annotation interface
│   │   │   ├── BatchDetail.jsx
│   │   │   ├── Batches.jsx
│   │   │   ├── Dashboard.jsx
│   │   │   ├── Models.jsx
│   │   │   ├── MyWork.jsx
│   │   │   ├── Profile.jsx
│   │   │   ├── Trash.jsx
│   │   │   └── Users.jsx
│   │   ├── services/
│   │   │   ├── api.js          # API client
│   │   │   └── imagePrefetchCache.js  # Image prefetch optimization
│   │   ├── stores/             # Zustand stores
│   │   │   ├── authStore.js
│   │   │   └── annotationStore.js
│   │   └── hooks/
│   │       └── useAuthImage.jsx
│   ├── vite.config.js          # Vite + PWA config
│   └── package.json
├── docs/
│   └── API_Reference.md
├── docker-compose.yml          # Development stack
├── docker-compose.prod.yml     # Production stack
├── TECHNICAL.md                # Technical documentation
└── README.md
```

## License

MIT License - See LICENSE file for details.

## Contributing

Contributions are welcome! Please read the contributing guidelines before submitting pull requests.
