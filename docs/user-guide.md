# User Guide

How to use Drishti day-to-day, by role.

## Roles

Drishti ships with four roles. Each higher role includes everything below it.

| Role                | Can do                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| **Super Admin**     | Everything. Manage users, roles, models, batches, analytics, trash.                            |
| **ML Engineer**     | Upload and version YOLO models, create and assign batches, run inference, view all analytics. |
| **Data Admin**      | Create and assign batches, run validation, view analytics. Cannot manage models or users.     |
| **Data Annotator**  | See only the "My Work" view. Annotate assigned images, flag issues, verify their own work.    |

Switching a user's role is an ML-Engineer-or-above action.

## Core workflows

### Admin: create a batch

1. **Batches → New Batch**.
2. Pick a source:
   - **Google Drive folder** — paste a shareable folder link.
   - **Zip** — paste a Drive link to a zip, or drag-drop a local zip.
   - **Raw videos** — paste a Drive link to a folder of `.mp4` / `.mov` / `.avi`.
3. If source is videos, set **Extract every N frames** (default 20) and pick a **YOLO model**.
4. Click **Create**. The batch card shows live progress (download → extract → infer → ready).
5. Once status is **Ready**, open the batch and click **Assign** to distribute images.

### Admin: assign work

From the batch page → **Assign**:

- Choose annotators (checkboxes).
- Pick a strategy:
  - **Even split** — divide all unassigned images equally.
  - **By count** — give each annotator N images.
  - **Load-balanced** — respect current workload across batches.
- Optionally filter which images to assign (unannotated only, specific classes, etc.).

You can re-assign later via **Reallocate** — Drishti will show a "Load Balance Suggestion" if things drift.

### Annotator: work through "My Work"

1. **My Work** shows your open assignments grouped by batch.
2. Open a batch → Drishti jumps you into the **Annotate** view at the first pending image.
3. Use the canvas + keyboard shortcuts (below). `Ctrl+S` saves, `D` goes to the next image.
4. Hit **Flag** with a reason if the image is unworkable — it goes to admin review.
5. Your stats (sec/frame, boxes/sec) update live on the My Work page.

### Admin: verify and export

1. From the batch page, **Filter → Status: Annotated**.
2. Open an image and press `V` to **Verify and Next**, or **Flag** with a reason.
3. Flagged images appear in a separate queue for the original annotator to rectify.
4. When the batch is fully verified, **Download → Export YOLO Zip**:
   - Choose what to include (all / annotated / verified / filtered / manual selection).
   - Include images, annotations, or both.
   - Server-side zipping runs async — track progress and download when ready.

### Admin: make classification data from boxes

A detection project can be turned into data for a classifier. Each box is cut out of its image and saved as one small image (a "crop") with the class of the box.

1. Open the detection project and click **Make classification data**.
2. Pick the batches and the image statuses to read.
3. Pick where the boxes come from:
   - **The boxes on the images.** Use this for annotated images.
   - **Run a model.** Use this for images that are not annotated. A detection model from the Models page finds the boxes. The source images are not changed.
4. Pick how to cut:
   - **Tight**: exactly the box.
   - **Padding**: the box and some of the picture around it.
   - **Square**: a square around the box, filled with the real picture.
   - **Letterbox**: the box in a square with grey bars, so the object keeps its shape.
5. Click **Preview** to see the counts and a few sample crops. Untick a class to leave it out.
6. Pick a new classification project or an existing one, name the new batch, and click **Make crops**.

The new batch shows its progress and becomes "ready" when all crops are made. The file name of a crop ends with the id of its source image and the number of the box, so a crop can be traced back.

The work runs inside the web server. A restart of the backend while crops are being made stops the job, and the batch stays "processing". Delete that batch and start again.

### ML engineer: train a classifier

The Training page can train two kinds of model. A new job starts with the choice **Kind of model**:

- **YOLO object detection** reads the boxes of detection projects.
- **YOLO classification** reads the images of classification projects, for example a batch of crops. Each image has one class.

For a classifier:

1. Click **New job** and pick **YOLO classification**.
2. Tick the classification projects or batches. Images with no class are always left out.
3. Pick a start model. The usual image size is 224. You can pick:
   - a YOLO classifier, for example `yolo11n-cls.pt`;
   - a torchvision network with its ImageNet weights: ResNet, ResNeXt, Wide ResNet, EfficientNet (B0 to B7), EfficientNet V2, MobileNet V2 and V3, MnasNet, ShuffleNet, SqueezeNet, RegNet, ConvNeXt, DenseNet, VGG or Swin Transformer, in every size torchvision has.

   A torchvision network keeps its body. Its last layers are replaced by the YOLO classification head, so the training, the charts and the validation work the same way. ViT, MaxViT, GoogLeNet and Inception are not offered, because their last layers can not be cut off cleanly.
4. Save and run. The run page shows top-1 and top-5 accuracy per epoch.
5. When the run ends, the Validation section shows precision, recall and F1 per class, and the confusion matrix.
6. **Add to Models** puts the weights on the Models page with the tag "Classifier". A classifier is never offered for finding boxes when you create a batch.

The kind of a saved job can not be changed. A class needs at least one training image, and a classifier needs at least two classes.

## Annotate view

The canvas is the heart of the product. Key interactions:

- **Draw** a box: press `B`, click-drag. Tab through classes to change label.
- **Select** a box: `V`, click the box or press `Tab`.
- **Move / resize**: drag the box body or a handle.
- **Delete**: press `Delete` with a box selected.
- **Undo / redo**: `Ctrl+Z` / `Ctrl+Y`. Drishti keeps a per-image history.
- **Hide labels**: `Ctrl+H` to focus on the image.
- **Navigate**: `A` / `D` for previous / next. Jump to a specific index from the top bar.

Autosave runs on a 2-second debounce after any change. The save indicator in the top bar shows status.

## Keyboard shortcuts

| Key        | Action                     |
| ---------- | -------------------------- |
| `A`        | Previous image             |
| `D`        | Next image                 |
| `B`        | Box tool                   |
| `V`        | Select tool / Verify & Next (admin) |
| `Delete`   | Delete selected box        |
| `Ctrl+S`   | Save annotations           |
| `Ctrl+Z`   | Undo                       |
| `Ctrl+Y`   | Redo                       |
| `Ctrl+H`   | Hide labels and boxes      |
| `Ctrl+A`   | Show labels and boxes      |
| `Escape`   | Deselect / cancel draw     |
| `Space`    | Pan the canvas             |
| `+` / `-`  | Zoom in / out              |

## Image status flow

```
Inferred → Being Annotated → Annotated → Verified
                              │
                              └→ Flagged → Rectified
```

- **Inferred** — model has produced initial bboxes (or empty if no model).
- **Being Annotated** — an annotator has opened the image.
- **Annotated** — annotator pressed Save with at least one change or an explicit mark.
- **Verified** — an admin approved it.
- **Flagged** — admin marked it as wrong; reason is recorded.
- **Rectified** — original annotator has re-worked a flagged image.

## Quality validation

Admins can run **Validate Annotations** on a batch (or a single image) to flag:

- **Blurry** bboxes (Laplacian variance)
- **Pixelated** bboxes (edge-density heuristic)
- **Small objects** (area ratio below per-class threshold)

Results appear as icons on each annotation. If a flag is a false positive, **Suppress** it with a note — suppressions are tracked per user.

See [Quality Assurance](quality-assurance.md) for how to tune detectors.

## Analytics

**Analytics** (ML Engineer, Super Admin) shows:

- Annotator leaderboard (sec/frame, boxes/sec, total time)
- Batch completion over time
- Class distribution across annotations
- Quality-status distribution (okay / blurry / pixelated / small / unknown)
- Time-range picker: 24h, 7d, 4w, 1y, or custom

## Trash

Deleted batches and images move to **Trash** (Data Admin and above).

- **Restore** returns the item to its batch.
- **Delete permanently** removes it from DB and R2 — there is no undo.

## Profile

**Profile** lets any user change their password and (for admins) see their QA stats.
