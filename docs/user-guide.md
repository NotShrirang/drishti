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
