# Drishti API Reference

Complete API documentation for the Drishti YOLO Annotation Tool.

**Base URL**: `/api/`

**Authentication**: JWT token in `Authorization` header: `Bearer <token>`

---

## Table of Contents

1. [Authentication](#authentication)
2. [Users](#users)
3. [Batches](#batches)
4. [Images](#images)
5. [Assignments](#assignments)
6. [Annotations](#annotations)
7. [YOLO Models](#yolo-models)

---

## Authentication

### POST `/api/auth/login/`

User login and token generation.

**Authentication**: Not required

**Request Body**:

```json
{
  "username": "string",
  "password": "string"
}
```

**Response** (200 OK):

```json
{
  "token": "jwt_token_string",
  "user": {
    "id": 1,
    "username": "string",
    "email": "string",
    "role": "ml_engineer|data_admin|data_annotator",
    "first_name": "string",
    "last_name": "string"
  }
}
```

**Error Responses**:

- `400 Bad Request`: Invalid credentials
- `401 Unauthorized`: Authentication failed

---

### POST `/api/auth/register/`

Register a new user (ML Engineers and Super Admins only).

**Authentication**: Required (ML Engineer or Super Admin)

**Request Body**:

```json
{
  "username": "string",
  "email": "string",
  "password": "string",
  "first_name": "string",
  "last_name": "string",
  "role": "ml_engineer|data_admin|data_annotator"
}
```

**Response** (201 Created):

```json
{
  "id": 1,
  "username": "string",
  "email": "string",
  "role": "string",
  "first_name": "string",
  "last_name": "string"
}
```

**Error Responses**:

- `400 Bad Request`: Validation errors
- `401 Unauthorized`: Not authenticated
- `403 Forbidden`: Insufficient permissions

---

### POST `/api/auth/update-password/`

Update current user's password.

**Authentication**: Required

**Request Body**:

```json
{
  "old_password": "string",
  "new_password": "string"
}
```

**Response** (200 OK):

```json
{
  "message": "Password updated successfully"
}
```

**Error Responses**:

- `400 Bad Request`: Invalid old password or validation errors
- `401 Unauthorized`: Not authenticated

---

### GET `/api/auth/me/`

Get current authenticated user information.

**Authentication**: Required

**Response** (200 OK):

```json
{
  "id": 1,
  "username": "string",
  "email": "string",
  "role": "string",
  "first_name": "string",
  "last_name": "string",
  "total_annotations": 0,
  "qa_annotations_validated": 0,
  "qa_issues_found": 0
}
```

---

## Users

### GET `/api/users/`

List all users.

**Authentication**: Required

**Query Parameters**:

- `role` (optional): Filter by role (`ml_engineer`, `data_admin`, `data_annotator`)

**Response** (200 OK):

```json
[
  {
    "id": 1,
    "username": "string",
    "email": "string",
    "role": "string",
    "first_name": "string",
    "last_name": "string"
  }
]
```

---

### GET `/api/users/{id}/`

Get user details by ID.

**Authentication**: Required

**Response** (200 OK):

```json
{
  "id": 1,
  "username": "string",
  "email": "string",
  "role": "string",
  "first_name": "string",
  "last_name": "string"
}
```

---

### POST `/api/users/`

Create a new user (ML Engineers, Data Admins, and Super Admins only).

**Authentication**: Required (ML Engineer, Data Admin, or Super Admin)

**Request Body**:

```json
{
  "username": "string",
  "email": "string",
  "password": "string",
  "first_name": "string",
  "last_name": "string",
  "role": "ml_engineer|data_admin|data_annotator"
}
```

**Response** (201 Created): User object

**Error Responses**:

- `400 Bad Request`: Validation errors
- `403 Forbidden`: Insufficient permissions

---

### PUT `/api/users/{id}/`

Update user details.

**Authentication**: Required (Admin access)

**Request Body**: Partial user object

**Response** (200 OK): Updated user object

---

### DELETE `/api/users/{id}/`

Delete a user.

**Authentication**: Required (Admin access)

**Response** (204 No Content)

---

### GET `/api/users/annotators/`

Get all data annotators with their stats and performance metrics.

**Authentication**: Required

**Response** (200 OK):

```json
[
  {
    "user": {
      "id": 1,
      "username": "string",
      "first_name": "string",
      "last_name": "string",
      "email": "string"
    },
    "total_assigned": 100,
    "total_completed": 75,
    "annotated": 15,
    "verified": 60,
    "pending": 25,
    "batches": [
      {
        "id": 1,
        "name": "string"
      }
    ],
    "performance": {
      "avg_seconds_per_frame": 12.5,
      "avg_seconds_per_box": 2.3,
      "avg_boxes_per_second": 0.43,
      "total_boxes_created": 150,
      "total_time_spent_seconds": 345,
      "total_images_annotated": 25,
      "last_annotation_at": "2024-01-01T12:00:00Z"
    }
  }
]
```

---

## Batches

### GET `/api/batches/`

List all batches.

**Authentication**: Required

**Note**: Data annotators only see batches where they have assigned images.

**Response** (200 OK):

```json
[
  {
    "id": 1,
    "name": "string",
    "status": "pending|downloading|extracting|splitting_frames|inferencing|ready|in_progress|completed|failed",
    "total_images": 100,
    "annotated_images": 50,
    "created_at": "2024-01-01T12:00:00Z"
  }
]
```

---

### GET `/api/batches/{id}/`

Get batch details.

**Authentication**: Required

**Response** (200 OK):

```json
{
  "id": 1,
  "name": "string",
  "status": "string",
  "batch_type": "images|raw_videos",
  "gdrive_link": "string",
  "total_images": 100,
  "annotated_images": 50,
  "verified_images": 30,
  "completed_images": 10,
  "class_labels": [
    {
      "id": 1,
      "class_id": 0,
      "name": "person",
      "color": "#FF0000",
      "count": 150
    }
  ],
  "created_at": "2024-01-01T12:00:00Z",
  "progress_message": "string",
  "processing_progress": {}
}
```

---

### POST `/api/batches/`

Create a new batch from Google Drive link.

**Authentication**: Required

**Request Body**:

```json
{
  "name": "string",
  "gdrive_link": "string (Google Drive folder or zip file link)",
  "class_labels": [
    {
      "class_id": 0,
      "name": "person",
      "color": "#FF0000"
    }
  ]
}
```

**Response** (201 Created): Batch detail object

**Error Responses**:

- `400 Bad Request`: Invalid Google Drive link or validation errors

---

### PUT `/api/batches/{id}/`

Update batch details.

**Authentication**: Required (Admin access)

**Request Body**: Partial batch object

**Response** (200 OK): Updated batch object

---

### DELETE `/api/batches/{id}/`

Delete a batch and all associated files (ML Engineers and Super Admins only).

**Authentication**: Required (ML Engineer or Super Admin)

**Response** (204 No Content)

---

### POST `/api/batches/create_from_videos/`

Create a new batch from raw video files in Google Drive.

**Authentication**: Required

**Request Body**:

```json
{
  "name": "string",
  "gdrive_link": "string (Google Drive folder with videos)",
  "yolo_model_id": 1,
  "extract_every_n_frames": 20,
  "class_labels": []
}
```

**Response** (201 Created): Batch detail object

**Error Responses**:

- `400 Bad Request`: Invalid link, model not found, or validation errors

---

### POST `/api/batches/create_from_file/`

Create a new batch from uploaded zip file.

**Authentication**: Required

**Content-Type**: `multipart/form-data`

**Request Body** (form data):

- `name`: string
- `file`: zip file
- `class_labels`: JSON string array

**Response** (201 Created): Batch detail object

**Error Responses**:

- `400 Bad Request`: Invalid file or validation errors
- `500 Internal Server Error`: File upload failed

---

### POST `/api/batches/create_from_video_file/`

Create a new batch from uploaded video/zip file.

**Authentication**: Required

**Content-Type**: `multipart/form-data`

**Request Body** (form data):

- `name`: string
- `file`: video or zip file
- `yolo_model_id`: integer
- `extract_every_n_frames`: integer (default: 20)
- `class_labels`: JSON string array

**Response** (201 Created): Batch detail object

**Error Responses**:

- `400 Bad Request`: Invalid file, model not found, or validation errors
- `500 Internal Server Error`: File upload failed

---

### GET `/api/batches/{id}/images/`

Get images in a batch with pagination.

**Authentication**: Required

**Query Parameters**:

- `page` (optional, default: 1): Page number
- `page_size` (optional, default: 20): Items per page
- `status` (optional): Filter by status (`inferred`, `being_annotated`, `annotated`, `verified`, `completed`)
- `assigned_to` (optional): Filter by annotator ID (admins only)

**Response** (200 OK):

```json
{
  "results": [
    {
      "id": 1,
      "filename": "string",
      "status": "string",
      "annotation_count": 5,
      "assigned_to": 2,
      "assigned_to_name": "string"
    }
  ],
  "total_count": 100,
  "page": 1,
  "page_size": 20,
  "has_next": true,
  "has_previous": false
}
```

**Note**: Data annotators only see their assigned images.

---

### GET `/api/batches/{id}/stats/`

Get batch statistics with annotator performance metrics.

**Authentication**: Required

**Response** (200 OK):

```json
{
  "batch": {
    "id": 1,
    "name": "string",
    "status": "string"
  },
  "status_distribution": {
    "inferred": 10,
    "being_annotated": 5,
    "annotated": 50,
    "verified": 30,
    "completed": 5
  },
  "class_distribution": [
    {
      "class_id": 0,
      "class_name": "person",
      "color": "#FF0000",
      "instance_count": 150,
      "image_count": 75
    }
  ],
  "annotator_progress": [
    {
      "assigned_to__id": 2,
      "assigned_to__username": "string",
      "assigned_to__first_name": "string",
      "total": 50,
      "completed": 30,
      "annotated": 10,
      "verified": 20,
      "pending": 20,
      "speed": {
        "avg_seconds_per_frame": 12.5,
        "avg_seconds_per_box": 2.3,
        "avg_boxes_per_second": 0.43,
        "total_boxes_created": 150,
        "total_time_spent_seconds": 345
      }
    }
  ],
  "load_balance_suggestions": [
    {
      "from_annotator_id": 3,
      "from_annotator_name": "string",
      "to_annotator_id": 2,
      "to_annotator_name": "string",
      "suggested_count": 10,
      "reason": "string"
    }
  ],
  "user_counts": {
    "total_images": 100,
    "annotated_images": 50,
    "pending_images": 50
  },
  "quality_stats": {
    "total_annotations": 500,
    "quality_distribution": {
      "okay": 400,
      "blurry": 50,
      "pixelated": 30,
      "small_object": 20
    },
    "total_issues": 100,
    "issue_rate": 20.0,
    "blurry": 50,
    "pixelated": 30,
    "small_object": 20,
    "okay": 400,
    "unknown": 0
  }
}
```

**Note**: Annotator progress and load balance suggestions only visible to admins.

---

### POST `/api/batches/{id}/update_labels/`

Update class labels for a batch.

**Authentication**: Required (Admin access)

**Request Body**:

```json
{
  "labels": [
    {
      "class_id": 0,
      "name": "person",
      "color": "#FF0000"
    }
  ]
}
```

**Response** (200 OK): Updated batch object

---

### POST `/api/batches/{id}/mark_completed/`

Mark batch as completed.

**Authentication**: Required (Admin access)

**Response** (200 OK): Updated batch object

---

### GET `/api/batches/{id}/download_status/`

Get download/processing status for polling with detailed progress.

**Authentication**: Required

**Response** (200 OK):

```json
{
  "id": 1,
  "name": "string",
  "status": "string",
  "batch_type": "images|raw_videos",
  "progress_message": "string",
  "error_message": "string",
  "total_images": 100,
  "total_videos": 5,
  "processed_videos": 3,
  "progress": {
    "stage": "inferencing",
    "current_video": "video1.mp4",
    "current_video_index": 2,
    "total_frames_extracted": 500,
    "total_frames_to_extract": 1000,
    "current_frame": 250,
    "inference_done": 300,
    "inference_total": 500,
    "images_ready": 300,
    "total_detections": 1500,
    "current_file": "string",
    "started_at": "2024-01-01T12:00:00Z",
    "elapsed_seconds": 120
  }
}
```

---

### POST `/api/batches/{id}/validate_annotations/`

Run quality validation on all annotations in a batch.

**Authentication**: Required

**Request Body**:

```json
{
  "blur_threshold": 50.0,
  "pixelation_threshold": 8.0,
  "min_area_ratio": 0.002,
  "class_thresholds": {
    "0": 0.001,
    "1": 0.002
  }
}
```

**Query Parameters** (all optional):

- `blur_threshold` (default: 50.0): Laplacian variance threshold for blur detection
- `pixelation_threshold` (default: 8.0): Edge density threshold for pixelation detection
- `min_area_ratio` (default: 0.002): Minimum bbox area as ratio of image area
- `class_thresholds`: Object mapping class_id to min_area_ratio

**Response** (200 OK):

```json
{
  "success": true,
  "message": "Validated 500 annotations in 100 images",
  "total_annotations": 500,
  "validated_count": 500,
  "issues_found": {
    "blurry": 50,
    "pixelated": 30,
    "small_object": 20,
    "okay": 400,
    "unknown": 0
  },
  "thresholds_used": {
    "blur_threshold": 50.0,
    "pixelation_threshold": 8.0,
    "min_area_ratio": 0.002,
    "class_thresholds": {}
  }
}
```

---

### POST `/api/batches/{id}/validate_image_annotations/`

Run quality validation on annotations for a specific image.

**Authentication**: Required

**Request Body**:

```json
{
  "image_id": 1,
  "blur_threshold": 50.0,
  "pixelation_threshold": 8.0,
  "min_area_ratio": 0.002,
  "class_thresholds": {}
}
```

**Response** (200 OK):

```json
{
  "success": true,
  "image_id": 1,
  "image_filename": "image001.jpg",
  "validated_count": 5,
  "issues_found": {
    "blurry": 1,
    "pixelated": 0,
    "small_object": 1,
    "okay": 3
  },
  "annotations_with_issues": [
    {
      "id": 10,
      "image_id": 1,
      "image_filename": "image001.jpg",
      "class_name": "person",
      "quality_status": "blurry",
      "quality_score": 25.5,
      "size_percent": 0.15
    }
  ]
}
```

---

### GET `/api/batches/{id}/validation_summary/`

Get a summary of annotation quality for the batch.

**Authentication**: Required

**Response** (200 OK):

```json
{
  "total_annotations": 500,
  "quality_distribution": {
    "okay": 400,
    "blurry": 50,
    "pixelated": 30,
    "small_object": 20,
    "unknown": 0
  },
  "total_issues": 100,
  "issue_rate": 20.0
}
```

---

### GET `/api/batches/{id}/annotator_qa_stats/`

Get QA stats breakdown by annotator for this batch.

**Authentication**: Required

**Response** (200 OK):

```json
{
  "annotator_stats": [
    {
      "annotator_id": 2,
      "annotator_name": "string",
      "total_annotations": 150,
      "okay": 120,
      "blurry": 15,
      "pixelated": 10,
      "small_object": 5,
      "unknown": 0,
      "issues": 30,
      "images_count": 50,
      "error_rate": 20.0
    }
  ],
  "total_annotators": 3
}
```

---

### GET `/api/batches/{id}/quality_issues/`

Get all quality issues (annotations with problems) for the batch.

**Authentication**: Required

**Query Parameters**:

- `status` (optional): Filter by quality status (`blurry`, `pixelated`, `small_object`)
- `suppressed` (optional): Filter by suppression status (`true`, `false`, `all`)

**Response** (200 OK):

```json
{
  "count": 100,
  "annotations": [
    {
      "id": 10,
      "image": 1,
      "class_label": {
        "id": 1,
        "class_id": 0,
        "name": "person"
      },
      "x_center": 0.5,
      "y_center": 0.5,
      "width": 0.2,
      "height": 0.3,
      "quality_status": "blurry",
      "quality_score": 25.5,
      "quality_issue_suppressed": false,
      "quality_suppressed_by": null,
      "quality_suppressed_at": null,
      "quality_suppression_note": ""
    }
  ]
}
```

---

### GET `/api/batches/{id}/all_image_ids/`

Get all active image IDs in the batch (for validation purposes).

**Authentication**: Required

**Response** (200 OK):

```json
{
  "image_ids": [1, 2, 3, 4, 5],
  "total": 5
}
```

---

## Images

### GET `/api/images/`

List images with filtering.

**Authentication**: Required

**Query Parameters**:

- `batch` (optional): Filter by batch ID
- `status` (optional): Filter by status
- `my_assigned` (optional): Filter to current user's assigned images (`true`/`false`)

**Response** (200 OK):

```json
[
  {
    "id": 1,
    "filename": "string",
    "status": "string",
    "annotation_count": 5,
    "assigned_to": 2,
    "batch": 1
  }
]
```

**Note**: Data annotators only see their assigned images.

---

### GET `/api/images/{id}/`

Get image details.

**Authentication**: Required

**Response** (200 OK):

```json
{
  "id": 1,
  "filename": "string",
  "status": "string",
  "file_path": "string",
  "annotation_path": "string",
  "annotation_count": 5,
  "assigned_to": 2,
  "assigned_to_name": "string",
  "batch": 1,
  "annotations": [
    {
      "id": 1,
      "class_label": {
        "id": 1,
        "class_id": 0,
        "name": "person"
      },
      "x_center": 0.5,
      "y_center": 0.5,
      "width": 0.2,
      "height": 0.3,
      "quality_status": "okay",
      "quality_score": 0.0
    }
  ]
}
```

---

### DELETE `/api/images/{id}/`

Delete an image and its associated files.

**Authentication**: Required (Admin access)

**Response** (204 No Content)

---

### GET `/api/images/{id}/serve/`

Serve the actual image file.

**Authentication**: Required

**Response** (200 OK): Image file binary

**Note**: Data annotators can only view assigned images.

---

### POST `/api/images/{id}/save_annotations/`

Save annotations for an image.

**Authentication**: Required

**Request Body**:

```json
{
  "annotations": [
    {
      "class_label_id": 1,
      "x_center": 0.5,
      "y_center": 0.5,
      "width": 0.2,
      "height": 0.3
    }
  ],
  "status": "annotated",
  "time_spent_seconds": 45.5
}
```

**Response** (200 OK): Updated image detail object

**Note**:

- `time_spent_seconds` is used for performance tracking
- Annotations are saved in YOLO format to `.txt` file
- Performance stats are updated automatically

---

### POST `/api/images/{id}/update_status/`

Update image status.

**Authentication**: Required

**Request Body**:

```json
{
  "status": "annotated|verified|completed"
}
```

**Valid Statuses**: `inferred`, `being_annotated`, `annotated`, `verified`, `completed`

**Response** (200 OK): Updated image detail object

---

### GET `/api/images/my_work/`

Get current user's assigned work.

**Authentication**: Required

**Response** (200 OK):

```json
{
  "total_assigned": 50,
  "pending": 20,
  "completed": 30,
  "batches": [
    {
      "batch": {
        "id": 1,
        "name": "string",
        "status": "string"
      },
      "total": 25,
      "pending": 10,
      "completed": 15
    }
  ]
}
```

---

### POST `/api/images/bulk_delete/`

Soft delete multiple images by marking them as inactive.

**Authentication**: Required (Admin access)

**Request Body**:

```json
{
  "image_ids": [1, 2, 3, 4, 5]
}
```

**Response** (200 OK):

```json
{
  "message": "Successfully marked 5 image(s) as inactive",
  "deleted_count": 5
}
```

---

## Assignments

### GET `/api/assignments/`

List all assignments.

**Authentication**: Required

**Response** (200 OK):

```json
[
  {
    "id": 1,
    "batch": 1,
    "annotator": 2,
    "assigned_by": 1,
    "image_ids": [1, 2, 3],
    "total_assigned": 3,
    "completed": 2,
    "created_at": "2024-01-01T12:00:00Z"
  }
]
```

---

### GET `/api/assignments/{id}/`

Get assignment details.

**Authentication**: Required

**Response** (200 OK): Assignment object

---

### POST `/api/assignments/`

Create new assignment (assign images to annotator).

**Authentication**: Required (Admin access)

**Request Body**:

```json
{
  "batch_id": 1,
  "annotator_id": 2,
  "image_ids": [1, 2, 3, 4, 5]
}
```

**Response** (201 Created): Assignment object

**Error Responses**:

- `400 Bad Request`: Batch or annotator not found, validation errors

---

### GET `/api/assignments/by_batch/`

Get assignments for a specific batch.

**Authentication**: Required

**Query Parameters**:

- `batch_id` (required): Batch ID

**Response** (200 OK): Array of assignment objects

---

### POST `/api/assignments/smart_assign/`

Smart image assignment with various distribution algorithms.

**Authentication**: Required (Admin access)

**Request Body**:

```json
{
  "batch_id": 1,
  "distribution_mode": "equal|fixed_count|percentage|speed_based|round_robin",
  "annotator_allocations": [
    {
      "annotator_id": 2,
      "percentage": 50
    },
    {
      "annotator_id": 3,
      "percentage": 50
    }
  ],
  "count_per_annotator": 10,
  "image_ids": [1, 2, 3, 4, 5]
}
```

**Distribution Modes**:

- `equal`: Divide equally among annotators
- `fixed_count`: Fixed count per annotator (requires `count_per_annotator`)
- `percentage`: By percentage (requires `percentage` in allocations)
- `speed_based`: Distribute based on annotator speeds
- `round_robin`: Round robin distribution

**Response** (200 OK):

```json
{
  "success": true,
  "distribution_mode": "equal",
  "total_assigned": 50,
  "assignments": [
    {
      "annotator_id": 2,
      "annotator_name": "string",
      "assigned_count": 25
    },
    {
      "annotator_id": 3,
      "annotator_name": "string",
      "assigned_count": 25
    }
  ]
}
```

---

### POST `/api/assignments/reallocate_work/`

Reallocate pending work from one annotator to another (load balancing).

**Authentication**: Required (Admin access)

**Request Body**:

```json
{
  "batch_id": 1,
  "from_annotator_id": 2,
  "to_annotator_id": 3,
  "image_count": 10,
  "only_pending": true
}
```

**Response** (200 OK):

```json
{
  "success": true,
  "transferred_count": 10,
  "from_annotator": "string",
  "to_annotator": "string"
}
```

---

## Annotations

### GET `/api/annotations/`

List annotations.

**Authentication**: Required

**Query Parameters**:

- `image` (optional): Filter by image ID

**Response** (200 OK):

```json
[
  {
    "id": 1,
    "image": 1,
    "class_label": {
      "id": 1,
      "class_id": 0,
      "name": "person"
    },
    "x_center": 0.5,
    "y_center": 0.5,
    "width": 0.2,
    "height": 0.3,
    "quality_status": "okay",
    "quality_score": 0.0,
    "quality_issue_suppressed": false,
    "created_by": 2,
    "created_at": "2024-01-01T12:00:00Z"
  }
]
```

---

### GET `/api/annotations/{id}/`

Get annotation details.

**Authentication**: Required

**Response** (200 OK): Annotation object

---

### POST `/api/annotations/`

Create a new annotation.

**Authentication**: Required

**Request Body**:

```json
{
  "image": 1,
  "class_label": 1,
  "x_center": 0.5,
  "y_center": 0.5,
  "width": 0.2,
  "height": 0.3
}
```

**Response** (201 Created): Annotation object

---

### PUT `/api/annotations/{id}/`

Update annotation.

**Authentication**: Required

**Request Body**: Partial annotation object

**Response** (200 OK): Updated annotation object

---

### DELETE `/api/annotations/{id}/`

Delete annotation.

**Authentication**: Required

**Response** (204 No Content)

---

### POST `/api/annotations/{id}/suppress_issue/`

Suppress or unsuppress a quality issue on an annotation.

**Authentication**: Required

**Request Body**:

```json
{
  "suppress": true,
  "note": "False positive - object is clear"
}
```

**Response** (200 OK): Updated annotation object

---

## YOLO Models

### GET `/api/yolo-models/`

List all YOLO models.

**Authentication**: Required

**Query Parameters**:

- `is_active` (optional): Filter by active status (`true`/`false`)

**Response** (200 OK):

```json
[
  {
    "id": 1,
    "name": "string",
    "version": "string",
    "description": "string",
    "model_type": "pt|onnx",
    "is_active": true,
    "file_size": 50000000,
    "class_names": ["person", "car", "bike"],
    "uploaded_by": 1,
    "created_at": "2024-01-01T12:00:00Z"
  }
]
```

---

### GET `/api/yolo-models/{id}/`

Get YOLO model details.

**Authentication**: Required

**Response** (200 OK): YOLO model object

---

### POST `/api/yolo-models/`

Upload a new YOLO model.

**Authentication**: Required (Admin access)

**Content-Type**: `multipart/form-data`

**Request Body** (form data):

- `name`: string
- `version`: string
- `description`: string (optional)
- `file`: model file (`.pt` or `.onnx`)
- `class_names`: JSON string array or newline-separated text

**Response** (201 Created): YOLO model object

**Error Responses**:

- `400 Bad Request`: Invalid file type, version already exists, or validation errors

---

### PUT `/api/yolo-models/{id}/`

Update YOLO model details.

**Authentication**: Required (Admin access)

**Request Body**: Partial model object

**Response** (200 OK): Updated model object

---

### DELETE `/api/yolo-models/{id}/`

Delete a YOLO model.

**Authentication**: Required (Admin access)

**Response** (204 No Content)

---

### POST `/api/yolo-models/{id}/toggle_active/`

Toggle model active status.

**Authentication**: Required (Admin access)

**Response** (200 OK): Updated model object

---

### POST `/api/yolo-models/{id}/update_class_names/`

Update class names for a model.

**Authentication**: Required (Admin access)

**Request Body**:

```json
{
  "class_names": ["person", "car", "bike"]
}
```

**Response** (200 OK): Updated model object

---

### GET `/api/yolo-models/active_models/`

Get only active models for dropdown selection.

**Authentication**: Required

**Response** (200 OK): Array of YOLO model list objects

---

## Error Responses

All endpoints may return the following error responses:

### 400 Bad Request

```json
{
  "error": "Error message",
  "field_name": ["Validation error message"]
}
```

### 401 Unauthorized

```json
{
  "error": "Authentication required"
}
```

### 403 Forbidden

```json
{
  "error": "Insufficient permissions"
}
```

### 404 Not Found

```json
{
  "error": "Resource not found"
}
```

### 500 Internal Server Error

```json
{
  "error": "Internal server error message"
}
```

---

## Notes

1. **Authentication**: Most endpoints require JWT authentication. Include the token in the `Authorization` header: `Bearer <token>`

2. **Pagination**: List endpoints that support pagination use `page` and `page_size` query parameters.

3. **Filtering**: Many list endpoints support filtering via query parameters.

4. **Role-Based Access**:
   - **ML Engineer**: Full access to all endpoints
   - **Data Admin**: Can manage batches, assign images, view all data
   - **Data Annotator**: Can only annotate assigned images

5. **YOLO Format**: Annotations are stored in YOLO format: `class_id x_center y_center width height` (all normalized 0-1)

6. **Quality Validation**: Quality validation checks for:
   - Blurriness (Laplacian variance)
   - Pixelation (edge density)
   - Small objects (area ratio)

7. **Performance Tracking**: Annotator performance is automatically tracked when saving annotations with `time_spent_seconds`.
