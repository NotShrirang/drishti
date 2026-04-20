# Quality Assurance

Drishti ships three automated detectors that flag suspect annotations before they reach training. Detectors live in `backend/core/utils.py`.

## What gets detected

| Flag             | Signal                                       | Typical cause                     |
| ---------------- | -------------------------------------------- | --------------------------------- |
| `blurry`         | Laplacian variance below threshold           | Motion blur, out-of-focus frame   |
| `pixelated`      | Low edge density + high frequency content    | Up-scaled / low-resolution crop   |
| `small_object`   | Bbox area ratio below per-class threshold    | Distant or barely visible subject |

Every `Annotation` carries a `quality_status` (`unknown` by default) and a `quality_score` (the raw detector output).

## How detectors run

### On demand — batch validation

```
POST /api/batches/{id}/validate_annotations/
```

Kicks off a Celery task that walks every annotation in the batch, runs all three detectors, and writes results back. Progress streams via `GET /api/batches/{id}/validation_summary/`.

### On demand — single image

```
POST /api/batches/{id}/validate_image_annotations/
```

Synchronous. Useful from the annotate view after fixing an image.

### Inline (future)

Detectors are cheap enough to run during annotation save — this is on the roadmap but not yet wired up. Today, QA is a deliberate admin action.

## Blur detection

Laplacian variance of the grayscale crop:

```
score = cv2.Laplacian(gray_crop, cv2.CV_64F).var()
flag  = score < BLUR_THRESHOLD      # default 100.0
```

- Lower = blurrier.
- Default `BLUR_THRESHOLD = 100.0` is a reasonable starting point for 1080p dashcam frames. Tighten to `150` for studio imagery; loosen to `60` for compressed 480p footage.

## Pixelation detection

Edge density + DCT high-frequency ratio:

```
edges = cv2.Canny(gray_crop, 50, 150)
edge_density = edges.sum() / area
dct = cv2.dct(float32(gray_crop))
hf_ratio = |dct[high_freq_block]| / |dct|
flag = edge_density < ED_THR and hf_ratio > HF_THR
```

Defaults: `ED_THR = 0.04`, `HF_THR = 0.55`. Lower `HF_THR` if you see too many false negatives on obvious up-scales.

## Small-object detection

Per-class area ratio:

```
area_ratio = ann.width * ann.height   # already normalised 0..1
flag = area_ratio < class_threshold
```

Thresholds are configured per class. Default is `0.001` (i.e., bbox covers < 0.1% of image area). For tasks like license-plate detection on highway footage, set the threshold to `0.0001`; for close-up defect detection, raise it to `0.01`.

Configuration lives on the `ClassLabel` row today (extend `models.py` with a `small_threshold` if you need per-class overrides — see the TODO in `utils.py`).

## Suppressing false positives

If a flag is wrong, an admin opens the image in the annotate view, right-clicks the annotation, and picks **Suppress QA flag** with a note. Drishti stores:

- `quality_issue_suppressed = True`
- `quality_suppressed_by = <user>`
- `quality_suppressed_at = <now>`
- `quality_suppression_note = <reason>`

Suppressed annotations are hidden from QA counts but remain auditable via `GET /api/batches/{id}/quality_issues/?suppressed=true`.

## Annotator QA stats

Every QA run also updates per-user counters on `User`:

- `qa_annotations_validated` — total validated
- `qa_issues_found` — total flagged (any category)
- `qa_blurry_count`, `qa_pixelated_count`, `qa_small_object_count`
- `qa_error_rate` — derived % (issues / validated × 100)

These surface on the Analytics page and the annotator leaderboard.

## Tuning workflow

1. Run validation on a representative batch.
2. Open the image list with **Filter → Quality: Issues**.
3. Sample 20–30 flagged crops. Count true/false positives.
4. Adjust thresholds in `core/utils.py` (or expose them via settings) and re-run.
5. Suppress the remaining false positives with notes — a growing suppression corpus is itself a useful dataset.

## Roadmap

- [ ] Per-class small-object thresholds stored in the DB
- [ ] Inline QA on annotation save (opt-in per batch)
- [ ] A fourth detector: class consistency (flag annotations whose crop looks unlike the class centroid)
- [ ] Export QA reports alongside the YOLO zip
