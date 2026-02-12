# Drishti - Technical Documentation

This document provides in-depth technical details about the technologies used, architectural decisions, features, and optimizations implemented in the Drishti YOLO Annotation Tool.

## Table of Contents

1. [Technology Stack](#technology-stack)
2. [Architecture Overview](#architecture-overview)
3. [Backend Implementation](#backend-implementation)
4. [Frontend Implementation](#frontend-implementation)
5. [ML/AI Integration](#mlai-integration)
6. [Cloud Storage](#cloud-storage)
7. [Performance Optimizations](#performance-optimizations)
8. [Security Features](#security-features)
9. [DevOps & Deployment](#devops--deployment)

---

## Technology Stack

### Backend Technologies

| Technology                | Version | Purpose                                    |
| ------------------------- | ------- | ------------------------------------------ |
| **Django**                | 5.2.9   | Web framework with ORM, migrations, admin  |
| **Django REST Framework** | 3.16.1  | RESTful API development with serializers   |
| **PostgreSQL**            | 14      | Production database with ACID compliance   |
| **Celery**                | 5.4.0   | Distributed task queue for background jobs |
| **RabbitMQ**              | 3.7     | Message broker for Celery tasks            |
| **Gunicorn**              | 23.0.0  | WSGI HTTP server for production            |
| **PyJWT**                 | 2.10.1  | JWT token generation and validation        |
| **boto3**                 | 1.35+   | AWS/R2 S3-compatible storage SDK           |
| **gdown**                 | 5.2.0   | Google Drive file downloader               |

### Frontend Technologies

| Technology          | Version | Purpose                         |
| ------------------- | ------- | ------------------------------- |
| **React**           | 19.2.0  | UI component library with hooks |
| **Vite**            | 5.4.21  | Fast build tool with HMR        |
| **TailwindCSS**     | 3.4.19  | Utility-first CSS framework     |
| **Zustand**         | 5.0.9   | Lightweight state management    |
| **React Router**    | 6.30.2  | Client-side routing             |
| **Axios**           | 1.13.2  | HTTP client with interceptors   |
| **Plotly.js**       | 3.3.1   | Interactive data visualization  |
| **Lucide React**    | 0.562.0 | Modern icon library             |
| **vite-plugin-pwa** | 1.2.0   | PWA support with Workbox        |

### ML & Computer Vision

| Technology      | Version | Purpose                    |
| --------------- | ------- | -------------------------- |
| **Ultralytics** | 8.3.240 | YOLOv8/v11 model inference |
| **PyTorch**     | 2.9.1   | Deep learning framework    |
| **TorchVision** | 0.24.1  | Computer vision utilities  |
| **OpenCV**      | 4.12.0  | Image/video processing     |
| **Pillow**      | 12.0.0  | Image manipulation         |
| **NumPy**       | 2.2.6   | Numerical computing        |
| **SciPy**       | 1.16.3  | Scientific algorithms      |

### Infrastructure

| Technology         | Version | Purpose                       |
| ------------------ | ------- | ----------------------------- |
| **Docker**         | Latest  | Containerization              |
| **Docker Compose** | Latest  | Multi-container orchestration |
| **NVIDIA CUDA**    | 12.8    | GPU acceleration              |
| **Cloudflare R2**  | -       | S3-compatible object storage  |
| **Flower**         | 2.0.1   | Celery monitoring dashboard   |
| **pgAdmin**        | 4       | PostgreSQL administration     |

---

## Architecture Overview

### System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Client Layer                             │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                    React PWA Frontend                     │   │
│  │   Zustand Store │ React Router │ Axios │ Prefetch Cache  │   │
│  └──────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                        API Gateway                               │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                   Django REST Framework                   │   │
│  │   JWT Auth │ Serializers │ ViewSets │ Permissions        │   │
│  └──────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
                                │
        ┌───────────────────────┼───────────────────────┐
        ▼                       ▼                       ▼
┌───────────────┐     ┌─────────────────┐     ┌───────────────┐
│  PostgreSQL   │     │    RabbitMQ     │     │ Cloudflare R2 │
│   Database    │     │  Message Queue  │     │    Storage    │
└───────────────┘     └─────────────────┘     └───────────────┘
                                │
                                ▼
                      ┌─────────────────┐
                      │  Celery Worker  │
                      │   (GPU Tasks)   │
                      └─────────────────┘
```

### Data Flow

```
1. User Upload → GDrive URL/Local Files
                      │
                      ▼
2. Backend → Download/Extract → Store in R2
                      │
                      ▼
3. Celery Worker → Video Frame Extraction
                      │
                      ▼
4. YOLO Inference → Generate Initial Annotations
                      │
                      ▼
5. Database → Store Image Records & Annotations
                      │
                      ▼
6. Frontend → Load Batch → Prefetch Images → Annotate
                      │
                      ▼
7. Quality Validation → Blur/Pixelation/Size Detection
                      │
                      ▼
8. Export → YOLO Format Annotations
```

---

## Backend Implementation

### Database Models

#### Core Models

```python
# User Model - Extended Django AbstractUser
class User(AbstractUser):
    ROLE_CHOICES = ['super_admin', 'ml_engineer', 'data_admin', 'data_annotator']
    role = CharField(choices=ROLE_CHOICES)
    # QA tracking fields
    qa_annotations_validated = IntegerField(default=0)
    qa_issues_found = IntegerField(default=0)
    qa_blurry_count = IntegerField(default=0)
    qa_pixelated_count = IntegerField(default=0)
    qa_small_object_count = IntegerField(default=0)

# Batch Model - Image collection unit
class Batch(Model):
    STATUS_CHOICES = ['pending', 'downloading', 'extracting',
                      'splitting_frames', 'inferencing', 'processing',
                      'ready', 'in_progress', 'completed', 'failed']
    BATCH_TYPE_CHOICES = ['annotated_frames', 'raw_videos']

    processing_progress = JSONField()  # Real-time progress tracking
    yolo_model = ForeignKey('YOLOModel')  # Associated model for inference

# Image Model - Individual frame
class Image(Model):
    STATUS_CHOICES = ['inferred', 'being_annotated', 'annotated',
                      'verified', 'completed']
    VERIFICATION_STATUS = ['pending', 'verified', 'flagged', 'rectified']

    s3_key = CharField()  # R2 storage key
    is_active = BooleanField()  # Soft delete support

# Annotation Model - Bounding box
class Annotation(Model):
    QUALITY_STATUS = ['unknown', 'okay', 'blurry', 'pixelated', 'small_object']

    # YOLO format coordinates (normalized 0-1)
    x_center, y_center, width, height = FloatFields()
    quality_score = FloatField()  # Validation score
    quality_issue_suppressed = BooleanField()  # False positive marking

# AnnotatorStats Model - Performance tracking
class AnnotatorStats(Model):
    total_images_annotated = IntegerField()
    total_boxes_created = IntegerField()
    total_time_spent_seconds = FloatField()
    avg_seconds_per_frame = FloatField()
    avg_boxes_per_second = FloatField()
```

### API Architecture

#### ViewSets and Actions

```python
class BatchViewSet(viewsets.ModelViewSet):
    # Standard CRUD operations
    queryset = Batch.objects.all()

    # Custom actions
    @action(detail=True, methods=['post'])
    def validate_annotations(self, request, pk=None):
        """Run quality validation on batch annotations"""

    @action(detail=True, methods=['get'])
    def stats(self, request, pk=None):
        """Get comprehensive batch statistics"""

    @action(detail=True, methods=['get'])
    def download_status(self, request, pk=None):
        """Real-time processing progress"""

    @action(detail=True, methods=['post'])
    def download_to_server(self, request, pk=None):
        """Export images + YOLO annotations with selective download"""

class ImageViewSet(viewsets.ModelViewSet):
    @action(detail=False, methods=['post'])
    def smart_assign(self, request):
        """Intelligent image distribution"""

    @action(detail=False, methods=['post'])
    def reallocate(self, request):
        """Redistribute work between annotators"""
```

### Authentication System

Custom JWT middleware for stateless authentication:

```python
class JWTAuthenticationMiddleware:
    def __call__(self, request):
        auth_header = request.headers.get('Authorization', '')
        if auth_header.startswith('Bearer '):
            token = auth_header[7:]
            payload = jwt.decode(token, settings.SECRET_KEY)
            request.user = User.objects.get(id=payload['user_id'])
        return self.get_response(request)
```

### Quality Validation System

#### Blur Detection (Laplacian Variance)

```python
def calculate_blur_score(image_crop):
    """
    Higher variance = sharper image
    Lower variance = blurrier image
    Threshold: ~50.0 for blur detection
    """
    gray = cv2.cvtColor(image_crop, cv2.COLOR_BGR2GRAY)
    laplacian = cv2.Laplacian(gray, cv2.CV_64F)
    return laplacian.var()
```

#### Pixelation Detection (Edge Density + Frequency Analysis)

```python
def calculate_pixelation_score(image_crop):
    """
    Combines Sobel edge detection with DFT frequency analysis
    Lower score = more pixelated (fewer edges, blocky patterns)
    Threshold: ~8.0 for pixelation detection
    """
    # Sobel edge detection
    sobelx = cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=3)
    sobely = cv2.Sobel(gray, cv2.CV_64F, 0, 1, ksize=3)
    edge_density = np.sqrt(sobelx**2 + sobely**2).mean()

    # Frequency analysis for blocky patterns
    dft = np.fft.fft2(gray.astype(float))
    high_freq_ratio = calculate_high_freq_ratio(dft)

    return edge_density * (1 + high_freq_ratio)
```

#### Small Object Detection

```python
def is_small_object(width, height, min_area_ratio=0.002):
    """
    Objects smaller than 0.2% of frame are flagged
    Configurable per-class thresholds
    """
    return (width * height) < min_area_ratio
```

---

## Frontend Implementation

### State Management with Zustand

```javascript
// Annotation Store - Core application state
export const useAnnotationStore = create((set, get) => ({
    // State
    currentBatch: null,
    images: [],
    currentImageIndex: 0,
    annotations: [],
    selectedAnnotationId: null,
    hasUnsavedChanges: false,

    // Undo/Redo history
    undoStack: [],
    redoStack: [],

    // Actions
    addAnnotation: (annotation) => {...},
    updateAnnotation: (id, updates) => {...},
    deleteAnnotation: (id) => {...},
    undo: () => {...},
    redo: () => {...},
    saveAnnotations: async () => {...},
}));

// Auth Store - User authentication state
export const useAuthStore = create((set) => ({
    user: null,
    token: null,
    isAuthenticated: false,
    hasAdminAccess: () => {...},
}));
```

### Image Prefetch Cache

Advanced caching system for instant image loading:

```javascript
class ImagePrefetchCache {
  constructor() {
    this.imageCache = new Map(); // URL cache
    this.metadataCache = new Map(); // API response cache
    this.pendingRequests = new Set(); // Deduplication

    this.config = {
      prefetchCount: 5, // Images ahead
      prefetchBehindCount: 5, // Images behind
      cacheExpiry: 3.5 * 60 * 60 * 1000, // 3.5 hours
      maxCacheSize: 30,
    };
  }

  async prefetchImage(imageId, presignedUrl) {
    // Skip if cached or pending
    if (this.imageCache.has(imageId)) return;

    // Use presigned URL for direct loading
    if (presignedUrl) {
      const dimensions = await this._preloadImage(presignedUrl);
      this.imageCache.set(imageId, {
        url: presignedUrl,
        decoded: true,
        dimensions,
      });
    }
  }

  async _preloadImage(url) {
    const img = new Image();
    img.src = url;
    await img.decode(); // Pre-decode for instant rendering
    return { width: img.naturalWidth, height: img.naturalHeight };
  }

  prefetchAroundIndex(images, currentIndex) {
    // Prefetch next N and previous N images
    for (let i = 1; i <= this.config.prefetchCount; i++) {
      setTimeout(
        () =>
          this.prefetchImage(
            images[currentIndex + i]?.id,
            images[currentIndex + i]?.image_url,
          ),
        0,
      );
    }
  }
}
```

### PWA Configuration

```javascript
// vite.config.js
VitePWA({
  registerType: "autoUpdate",
  manifest: {
    name: "Drishti - YOLO Annotation Tool",
    short_name: "Drishti",
    theme_color: "#ffffff",
    icons: [
      { src: "pwa-192x192.png", sizes: "192x192" },
      { src: "pwa-512x512.png", sizes: "512x512" },
    ],
  },
  workbox: {
    globPatterns: ["**/*.{js,css,html,ico,png,svg}"],
    maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
    runtimeCaching: [
      {
        urlPattern: ({ url }) =>
          url.pathname.startsWith("/api") || url.pathname.startsWith("/media"),
        handler: "NetworkFirst",
        options: {
          cacheName: "api-cache",
          expiration: { maxEntries: 100, maxAgeSeconds: 300 },
        },
      },
    ],
  },
});
```

---

## ML/AI Integration

### YOLO Model Management

```python
class YOLOModel(Model):
    MODEL_TYPES = [('pt', 'PyTorch'), ('onnx', 'ONNX')]

    name = CharField()
    version = CharField()
    file_path = CharField()
    model_type = CharField(choices=MODEL_TYPES)
    class_names = JSONField()  # Extracted class labels
```

### Video Processing Pipeline

```python
def process_video_batch(batch, video_path, model_path, extract_every_n=20):
    """
    1. Extract frames at specified intervals
    2. Run YOLO inference on each frame
    3. Upload to R2 storage
    4. Create database records with annotations
    """

    # Frame extraction with progress tracking
    frames = extract_frames_from_video(
        video_path,
        output_dir,
        extract_every_n_frames=extract_every_n,
        progress_callback=update_batch_progress
    )

    # Incremental inference and upload
    for frame_path in frames:
        result = run_yolo_inference_incremental(model_path, frame_path)

        # Create image record
        image = Image.objects.create(
            batch=batch,
            filename=result['filename'],
            width=result['width'],
            height=result['height']
        )

        # Upload to R2
        upload_image_to_r2(image)

        # Store annotations
        for detection in result['detections']:
            Annotation.objects.create(
                image=image,
                class_label_id=detection['class_id'],
                **detection
            )
```

### Inference Optimization

```python
def run_yolo_inference_batch(model_path, images_dir, conf_threshold=0.25):
    """
    Batch inference with:
    - Single model load (cached by Ultralytics)
    - Progress callbacks for real-time updates
    - Per-image callbacks for incremental DB updates
    """
    from ultralytics import YOLO

    model = YOLO(model_path)  # Cached model loading

    for image_path in image_files:
        results = model(image_path, conf=conf_threshold, verbose=False)

        # Extract detections in YOLO format
        for box in results[0].boxes:
            x_center, y_center, width, height = box.xywhn[0].tolist()
            yield {
                'class_id': int(box.cls[0]),
                'x_center': x_center,
                'y_center': y_center,
                'width': width,
                'height': height
            }
```

---

## Cloud Storage

### Cloudflare R2 Integration

```python
class R2Storage:
    """
    Singleton pattern for efficient boto3 client reuse.
    S3-compatible API for Cloudflare R2.
    """

    _instance = None
    _client = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance

    @property
    def client(self):
        if self._client is None:
            self._client = boto3.client(
                's3',
                endpoint_url=settings.R2_ENDPOINT,
                aws_access_key_id=settings.R2_ACCESS_KEY_ID,
                aws_secret_access_key=settings.R2_SECRET_ACCESS_KEY,
                region_name='auto'
            )
        return self._client

    def generate_presigned_url(self, key, expiry=14400):
        """Generate time-limited URL (default 4 hours)"""
        return self.client.generate_presigned_url(
            'get_object',
            Params={'Bucket': self.bucket, 'Key': key},
            ExpiresIn=expiry
        )

    def upload_file(self, file_path, key, content_type=None):
        """Upload with automatic content type detection"""
        self.client.upload_file(
            file_path,
            self.bucket,
            key,
            ExtraArgs={'ContentType': content_type}
        )
```

### Storage Flow

```
1. Image Processing Complete
         │
         ▼
2. Generate S3 Key: batches/{batch_id}/images/{filename}
         │
         ▼
3. Upload to R2 with Content-Type
         │
         ▼
4. Update Image.s3_key in Database
         │
         ▼
5. Delete Local File (optional)
         │
         ▼
6. Frontend Requests Image
         │
         ▼
7. Backend Returns Presigned URL (4hr expiry)
         │
         ▼
8. Browser Loads Directly from R2
```

---

## Performance Optimizations

### Backend Optimizations

| Optimization               | Implementation                      | Impact                 |
| -------------------------- | ----------------------------------- | ---------------------- |
| **Query Optimization**     | `select_related()` for foreign keys | Reduces N+1 queries    |
| **Pagination**             | Server-side pagination with count   | Handles large batches  |
| **Background Processing**  | Celery for video/inference          | Non-blocking uploads   |
| **Connection Pooling**     | PostgreSQL connection reuse         | Faster DB access       |
| **Singleton Storage**      | R2Storage singleton pattern         | Single boto3 client    |
| **Incremental Processing** | Per-image callbacks                 | Real-time availability |

### Frontend Optimizations

| Optimization          | Implementation                   | Impact                |
| --------------------- | -------------------------------- | --------------------- |
| **Image Prefetch**    | Background loading with decode() | Instant image display |
| **Presigned URLs**    | Direct R2 loading                | Bypasses backend      |
| **Virtual Scrolling** | Pagination + lazy load           | Memory efficiency     |
| **State Memoization** | useMemo/useCallback hooks        | Prevents re-renders   |
| **Service Worker**    | Workbox caching                  | Offline support       |
| **Code Splitting**    | Vite dynamic imports             | Faster initial load   |

### Image Loading Strategy

```javascript
// Three-tier loading strategy:

// 1. Check prefetch cache (instant)
const cached = imagePrefetchCache.getCachedImageUrl(imageId);
if (cached) return cached;

// 2. Use presigned URL (direct R2)
if (imageData.image_url) {
  return imageData.image_url; // Browser handles caching
}

// 3. Fallback to blob fetch (legacy)
const blob = await api.get(`/images/${id}/serve/`, { responseType: "blob" });
return URL.createObjectURL(blob);
```

---

## Security Features

### Authentication & Authorization

- **JWT Tokens**: Stateless authentication with 7-day expiry
- **Role-Based Access Control (RBAC)**: Four-tier permission system
- **Custom Middleware**: Request-level authentication checking
- **Password Hashing**: Django's PBKDF2 with SHA256

### Data Protection

- **Presigned URLs**: Time-limited access (configurable expiry)
- **Soft Delete**: Images marked inactive, not permanently deleted
- **Audit Trail**: Timestamps for all user actions
- **Input Validation**: DRF serializers with field validation

### API Security

```python
# Permission checking in views
def check_permission(request, required_roles):
    if request.user.role not in required_roles:
        raise PermissionDenied("Insufficient permissions")

# Example usage
@action(detail=False, methods=['post'])
def smart_assign(self, request):
    check_permission(request, ['ml_engineer', 'data_admin', 'super_admin'])
    # ... assignment logic
```

---

## DevOps & Deployment

### Docker Configuration

```yaml
# Development Stack
services:
  frontend:
    build: ./frontend
    volumes:
      - ./frontend:/app # Hot reload
      - /app/node_modules # Preserve dependencies
    environment:
      - CHOKIDAR_USEPOLLING=true # Docker file watching

  backend:
    build: ./backend
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: all # GPU access
              capabilities: [gpu]

  celery:
    command: celery -A drishti worker -l INFO
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia # GPU for inference
```

### Environment Configuration

```bash
# Production checklist
- [ ] Set DEBUG=False
- [ ] Configure SECRET_KEY
- [ ] Set up PostgreSQL credentials
- [ ] Configure R2 storage keys
- [ ] Set ALLOWED_HOSTS
- [ ] Enable HTTPS
- [ ] Configure CORS origins
```

### Monitoring

- **Flower**: Celery task monitoring at port 5555
- **pgAdmin**: Database administration at port 5050
- **RabbitMQ Management**: Queue monitoring at port 15672

---

## API Response Formats

### Batch Statistics Response

```json
{
  "status_counts": {
    "inferred": 100,
    "being_annotated": 25,
    "annotated": 50,
    "verified": 20,
    "completed": 5
  },
  "annotator_stats": [
    {
      "annotator_id": 1,
      "username": "john",
      "assigned_count": 50,
      "completed_count": 30,
      "avg_seconds_per_frame": 12.5,
      "avg_boxes_per_second": 0.8,
      "total_time_spent": "4h 15m"
    }
  ],
  "quality_distribution": {
    "okay": 450,
    "blurry": 25,
    "pixelated": 15,
    "small_object": 10
  }
}
```

### Image Detail Response

```json
{
  "id": 123,
  "filename": "frame_000001.jpg",
  "width": 1920,
  "height": 1080,
  "status": "annotated",
  "verification_status": "pending",
  "image_url": "https://r2.example.com/presigned-url",
  "annotations": [
    {
      "id": 456,
      "class_id": 0,
      "class_name": "person",
      "x_center": 0.5,
      "y_center": 0.5,
      "width": 0.1,
      "height": 0.2,
      "quality_status": "okay",
      "quality_score": 125.5
    }
  ]
}
```

---

## Batch Export System

### Server-Side Download

The batch export system allows admins to download images and YOLO-format annotations to the server filesystem. Downloads run as background threads with real-time progress tracking.

```python
@action(detail=True, methods=['post'])
def download_to_server(self, request, pk=None):
    """
    Export images and YOLO annotations to /downloads/<name>_<timestamp>/

    POST body options:
    - name: Export folder name (default: batch name)
    - download_locally: Whether to create zip for browser download (default: true)
    - image_ids: List of specific image IDs to export
    - filters: Dict of filter params (status, assignment, annotation_count, etc.)

    Scope resolution order:
    1. image_ids provided → export only those images
    2. filters provided → apply filters to batch images
    3. Neither → export all active images (default)
    """
```

### Selective Download

The download endpoint supports three export modes:

| Mode | Parameter | Use Case |
|------|-----------|----------|
| **All Images** | _(no extra params)_ | Full batch export |
| **Selected Images** | `image_ids: [1, 2, 3]` | Manual checkbox selection |
| **Filtered Images** | `filters: { status: "verified" }` | Status, assignment, class, quality filters |

The backend uses `_apply_image_filters_from_dict()` to apply the same filtering logic used by the image grid API, but from a POST body dict instead of GET query params.

### Export Output Structure

```
/downloads/<name>_<timestamp>/
├── images/          # Original image files
│   ├── frame_001.jpg
│   └── frame_002.jpg
├── labels/          # YOLO format annotation files
│   ├── frame_001.txt
│   └── frame_002.txt
└── classes.txt      # Class label mapping
```

### Soft Delete System

Batches and images support soft delete with trash management:

```python
# Batch soft delete
class Batch(Model):
    is_deleted = BooleanField(default=False)  # Soft delete flag

# Image soft delete
class Image(Model):
    is_active = BooleanField(default=True)    # Soft delete flag
    deleted_at = DateTimeField(null=True)     # Deletion timestamp
```

- Deleted batches/images are hidden from normal views but preserved in the database
- Trash page (`/trash`) allows admins to restore or permanently delete items
- Batch deletion cascades to all images (sets `is_active=False` and `deleted_at`)
- Permanent deletion removes database records and storage files

---

## Conclusion

Drishti is built with a focus on:

1. **Performance**: Prefetching, caching, and direct R2 loading for instant UX
2. **Scalability**: PostgreSQL, Celery, and cloud storage for large datasets
3. **Quality**: Automated validation with blur, pixelation, and size detection
4. **Usability**: PWA support, keyboard shortcuts, and responsive design
5. **Maintainability**: Clean architecture with separation of concerns

For questions or contributions, please open an issue or pull request on the repository.
