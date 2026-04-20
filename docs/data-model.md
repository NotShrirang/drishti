# Data Model

All models live in `backend/core/models.py`. Eight tables drive the app.

## ER overview

```
User ─┬─◀── Batch ─┬─◀── Image ─◀── Annotation ──▶ ClassLabel
      │            │                                  │
      └─◀── Assignment                                │
                                                      │
User ─◀── AnnotatorStats                              │
                                                      │
User ─◀── YOLOModel ───────────────────────────────────┘
                           (batch may reference a YOLOModel for inference)
```

## `User`

Custom user extending `AbstractUser`.

| Field                       | Type      | Notes                                          |
| --------------------------- | --------- | ---------------------------------------------- |
| `role`                      | choice    | `super_admin` · `ml_engineer` · `data_admin` · `data_annotator` |
| `total_annotations`         | int       | Denormalised lifetime count                    |
| `qa_annotations_validated`  | int       | Passed through QA                              |
| `qa_issues_found`           | int       | Flagged by automated QA                        |
| `qa_blurry_count`           | int       | Per-category QA tallies                        |
| `qa_pixelated_count`        | int       |                                                |
| `qa_small_object_count`     | int       |                                                |

Derived property `qa_error_rate` = issues / validated × 100.

## `Batch`

A group of images from one source.

| Field                  | Notes                                                         |
| ---------------------- | ------------------------------------------------------------- |
| `name`                 | Human label                                                   |
| `gdrive_link` / `gdrive_id` | Source pointer                                           |
| `batch_type`           | `annotated_frames` or `raw_videos`                            |
| `status`               | See status flow below                                         |
| `processing_progress`  | JSON — stage, ETA, per-video counters (see source for shape)  |
| `extract_every_n_frames` | Video stride (default 20)                                   |
| `yolo_model`           | FK → `YOLOModel` used for initial inference                   |
| `total_images`, `annotated_images`, `verified_images` | Denormalised counters |
| `is_deleted`           | Soft-delete flag (shows in Trash)                             |

### Batch status flow

```
pending → downloading → extracting → splitting_frames → inferencing
                                                         ↓
                                                      processing → ready
ready → in_progress → completed
any    → failed
```

## `ClassLabel`

Per-batch class taxonomy.

| Field       | Notes                                             |
| ----------- | ------------------------------------------------- |
| `batch`     | FK → Batch (unique with `class_id`)               |
| `class_id`  | Integer used in YOLO lines                        |
| `name`      | Display label                                     |
| `color`     | Hex (`#RRGGBB`), used by the canvas               |
| `count`     | Denormalised annotation count                     |

## `Image`

An individual frame.

| Field                  | Notes                                                        |
| ---------------------- | ------------------------------------------------------------ |
| `batch`                | FK → Batch                                                   |
| `filename`, `file_path`| Local path; `s3_key` if uploaded to R2                       |
| `width`, `height`      | Populated after first read                                   |
| `status`               | `inferred` · `being_annotated` · `annotated` · `verified`    |
| `verification_status`  | `pending` · `verified` · `flagged` · `rectified`             |
| `flagged_by`, `flag_reason`, `flagged_at` | Flag metadata                         |
| `rectified_by`, `rectified_at`            | Rectification metadata                 |
| `assigned_to`, `assigned_at`              | Assignment                            |
| `annotated_by`, `annotated_at`            | Completion                            |
| `verified_by`, `verified_at`              | Verification                          |
| `stats_recorded`       | Guard flag to prevent double-counting stats                  |
| `is_active`, `deleted_at` | Soft-delete                                               |

### Indexes

- `(batch, status)` — batch stats
- `(assigned_to, status)` — My Work queries
- `(status)` — global filters
- `(batch, is_active, status)` — Trash + stats

### Image status flow

```
Inferred → Being Annotated → Annotated → Verified
                              │
                              └→ Flagged → Rectified (→ re-verified)
```

## `Annotation`

One bounding box.

| Field             | Notes                                                    |
| ----------------- | -------------------------------------------------------- |
| `image`           | FK → Image                                               |
| `class_label`     | FK → ClassLabel                                          |
| `x_center`, `y_center`, `width`, `height` | YOLO format, normalised 0–1 |
| `quality_status`  | `unknown` · `okay` · `blurry` · `pixelated` · `small_object` |
| `quality_score`   | Detector output (e.g. Laplacian variance)                |
| `quality_issue_suppressed` | True if an admin dismissed the QA flag          |
| `quality_suppressed_by` / `_at` / `_note` | Suppression audit             |
| `created_by`      | FK → User                                                |

`to_yolo_format()` returns the canonical `class_id cx cy w h` line.

## `Assignment`

Bulk record of images given to an annotator.

| Field             | Notes                                        |
| ----------------- | -------------------------------------------- |
| `batch`           | FK → Batch                                   |
| `annotator`       | FK → User                                    |
| `assigned_by`     | FK → User (audit)                            |
| `image_ids`       | JSON list of image IDs                       |
| `total_assigned`, `completed` | Denormalised counters            |
| `assigned_at`     | Timestamp                                    |

## `AnnotatorStats`

Performance rollup. Key is `(annotator, batch)`; `batch=null` row stores lifetime totals.

| Field                        | Notes                                           |
| ---------------------------- | ----------------------------------------------- |
| `total_images_annotated`     | Counter                                         |
| `total_boxes_created`        | Counter                                         |
| `total_time_spent_seconds`   | Cumulative session time                         |
| `avg_seconds_per_frame`      | Derived on save                                 |
| `avg_boxes_per_second`       | Derived on save                                 |
| `avg_seconds_per_box`        | Derived on save                                 |
| `last_annotation_at`         | For session inactivity detection                |

`update_stats(time_spent, boxes)` is called from the annotation-save view.

## `YOLOModel`

Uploaded model file.

| Field         | Notes                                                 |
| ------------- | ----------------------------------------------------- |
| `name`        | Unique with `version`                                 |
| `version`     | e.g. `v1`, `v2-hotfix`                                |
| `file_path`, `file_name`, `file_size` | Storage metadata              |
| `model_type`  | `pt` or `onnx`                                        |
| `class_names` | JSON list extracted at upload                         |
| `is_active`   | Hidden from selector if false                         |
| `uploaded_by` | FK → User                                             |

`delete()` removes the file from disk (and R2, if used).

## Migrations

Schema migrations live in `backend/core/migrations/`. Apply with:

```bash
python manage.py migrate
```

Create a new migration after changing `models.py`:

```bash
python manage.py makemigrations core
```
