# Drishti PyQt Tool (v2.0.0): Documentation

This document covers the old Drishti annotation tool that annotators use today. It is shipped as a Python wheel: `drishti_annotation-2.0.0-py3-none-any.whl`.

Everything here comes from reading the wheel's code (`drishti/app_pyqt6.py`, 2,041 lines). Where the tool behaves in a surprising way, it is listed under "Known limitations".

## Summary

| Item | Value |
|---|---|
| Name | `drishti-annotation` |
| Version | 2.0.0 |
| Author | Prem Varma |
| License | MIT |
| GUI toolkit | PyQt6 (Fusion style, dark theme) |
| Python | 3.8 or newer |
| Dependencies | `PyQt6 >= 6.0`, `opencv-python >= 4.5`, `tqdm >= 4.60` (`tqdm` is imported but never used) |
| Label format | YOLO: one `.txt` file per image, one line per box |
| Runs on | Linux, Windows, macOS (anywhere PyQt6 runs) |
| Server or network | None. Everything works on local folders. |

## Install and launch

```bash
pip install drishti_annotation-2.0.0-py3-none-any.whl
# Newer Ubuntu/Debian may need: --break-system-packages
```

It installs a `drishti` command:

```bash
drishti                                  # open the window, then pick a folder
drishti images/                          # open with an image folder
drishti images/ classes.txt              # with a class list
drishti images/ classes.txt output/      # save label files to a separate folder
```

All three arguments are optional and positional, in this order: image folder, classes file, output folder. The window opens maximized.

## Features

### 1. Image folder loading

- **Open Folder** (or the first command-line argument) loads every `.jpg`, `.jpeg`, `.png`, `.bmp` and `.tiff` image in the folder. Upper-case extensions are included. Subfolders are not scanned.
- Images are sorted naturally, so `img2` comes before `img10`.
- On load, the tool checks which images already have a non-empty `.txt` label file next to them. These count as "annotated" for the progress bar.
- The first image opens straight away.

### 2. Class list

The class list is loaded from the first source found:

1. The classes file given on the command line (one class name per line).
2. `classes.txt` in the folder the command was run from.
3. `~/.yolo_annotation_tool/classes.json` (a JSON list of names).
4. A built-in default: `person`, `car`, `dog`, `cat`.

The class ID is the line number, starting from 0.

Each class gets a colour from a fixed list of 10: red, green, blue, yellow, magenta, cyan, orange, purple, spring green and pink. Class 10 reuses the colour of class 0, and so on.

The class list cannot be changed from inside the tool.

### 3. Drawing boxes

1. Left-click and drag on the image. A dashed box follows the mouse.
2. If the drag is longer than 10 pixels (horizontal plus vertical distance), a box is created.
3. A **Select Class for Box** popup opens straight away. Pick a class in any of these ways:
   - Press `1` to `9` to pick class 0 to 8.
   - Type in the search box to filter the list, then press Enter.
   - Double-click a class.
   - Select a class and click OK.
4. If the popup is cancelled, the box is thrown away ("Box cancelled - no class selected").

The popup lists classes as `id: name`.

### 4. Selecting, moving, resizing and relabeling

| Action | How |
|---|---|
| Select | Single left-click inside a box. When boxes overlap, the smallest one under the cursor is picked. Clicking empty space clears the selection. |
| Select from the list | Click a row in the **Bounding Boxes** list on the right |
| Move | Double-click inside a box and drag, all in one motion |
| Resize | Select a box, then drag one of its four corner handles. The opposite corner stays still. Hit area is 10 pixels around each corner. Minimum box size is 10 × 10 pixels. |
| Change class | Right-click inside a box. The class popup opens. |
| Delete | Select a box, then press `Del` or `Backspace`, or click **Delete Box** |
| Delete all | **Clear All** (asks for confirmation) |

Moved and resized boxes are kept inside the image.

How boxes are drawn:

- Normal box: 2-pixel border in the class colour, no fill.
- Selected box: 3-pixel yellow border with small yellow circles at the corners.
- Label: the class name in white bold text on a strip of the class colour, above the box.
- A thin black crosshair (full width and full height) follows the mouse while it is over the image.
- The cursor changes to a diagonal resize arrow over a corner of the selected box.

### 5. Zoom and pan

- **Mouse wheel** zooms by 10% per step, centred on the mouse position. Range: 20% to 1000%.
- **Pan** (only when zoomed in past 100%): drag with the middle mouse button, or with the right mouse button on empty space. A right-click on a box opens the class popup instead.
- Zoom resets to fit when the next image opens.

### 6. Image display

- The image is **stretched to fill the canvas area**. Its aspect ratio is not kept.
- Boxes are stored as fractions (0 to 1) of the image width and height, so stretching does not change the saved labels.

### 7. Saving

- **Save** (`Ctrl+S` or the button) writes the current image's boxes to a `.txt` file:
  - Next to the image, with the same name (`frame_001.jpg` → `frame_001.txt`).
  - Or, if an output folder was given on the command line and it exists, into that folder.
- Format: `class_id x_center y_center width height`, normalised to 0-1, with 6 decimal places.
- Saving an image with no boxes writes an empty file.
- **Auto Save** checkbox (off by default): when on, every change is saved immediately (new box, move, resize, delete, relabel, paste, clear).
- **Moving to another image** always saves the current one first if it has unsaved changes, even with Auto Save off.
- **Closing the window** with unsaved changes asks: Yes (save and close), No (close without saving) or Cancel.

### 8. Navigation

| Action | How |
|---|---|
| Next image | `D`, `Right arrow`, or **Next (D)** |
| Previous image | `A`, `Left arrow`, or **Previous (A)** |
| Jump to an image | Click its name in the **Images** list |

Navigation stops at the first and last image. It does not wrap around.

The panel shows "Image N/total" and the file name (cut to 40 characters).

### 9. Class for new boxes

Pressing `1` to `9` in the main window sets the class for new boxes (class 0 to 8). The status bar shows "Selected class: name". The class popup still opens after each box is drawn.

### 10. Visibility and filtering

| Control | What it does |
|---|---|
| `Ctrl+H` | Hide all boxes |
| `Ctrl+A` | Show all boxes again (it does not select all) |
| **Hide Labels** checkbox | Hide only the class name text. Boxes stay visible. |
| **Filter** dropdown | Show only boxes of one class on the image and in the box list. "All Classes" shows everything. The status bar shows "Showing X/Y boxes". |

### 11. Copy and paste boxes

- `Ctrl+C` copies the selected box. If nothing is selected, it copies all boxes on the image.
- `Ctrl+V` pastes the copied boxes onto the current image and **replaces** all of its boxes.
- This is useful for video frames where objects barely move between frames.
- The copy is kept inside the app only. It does not use the system clipboard.

### 12. Undo

`Ctrl+Z` puts the image back to how it was when it was opened (the boxes in its `.txt` file at that time). If the file had no boxes, it clears all boxes.

There is only this one level of undo, and there is no redo.

### 13. Progress tracking

The status bar shows "Progress: done/total (percent)" and a green progress bar. An image counts as done when it has at least one box saved.

### 14. Extract frames from video (🎬 Extract Frames)

A dialog that turns videos into images:

1. Select one video file, or a folder of videos (`.mp4`, `.avi`, `.mov`, `.mkv`, `.flv`, `.wmv`).
2. Optionally pick an output folder. By default, output goes to the home folder.
3. Set **Frame Skip**: save every Nth frame (1 to 1000, default 15).
4. Click **Extract Frames**.

Output layout:

```
<output>/frames_<timestamp>/          (or ~/frames_extracted_<timestamp>/)
├── video1/
│   ├── video1_000000.jpg
│   ├── video1_000001.jpg
│   └── ...
└── video2/
    └── ...
```

A progress bar and status line show the current video and frame count. Videos that cannot be opened are skipped.

### 15. Record RTSP streams (📹 Record RTSP)

A dialog that records live camera streams to video files:

1. Enter one or more RTSP URLs, one per line or as `[rtsp1,rtsp2,...]`.
2. Optionally pick an output folder. By default, output goes to the home folder.
3. Set the duration in hours (0 to 24) and minutes (0 to 59). The default is 10 minutes.
4. Click **Start Recording**.

What happens:

- Each stream is tested first: it must connect and return one frame. If some fail, the tool asks whether to continue with the working ones.
- Recording runs in a background thread. Each stream is saved as `stream_<n>_<time>.mp4` (mp4v codec), using the stream's own FPS (25 if unknown) and resolution.
- Output goes to `<output>/rtsp_<timestamp>/` or `~/rtsp_recordings_<timestamp>/`.
- The status line shows elapsed and remaining time. Recording stops when the time is up, or when **Stop Recording** is clicked.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `D` / `Right` | Next image |
| `A` / `Left` | Previous image |
| `1` to `9` | Set class for new boxes (class 0 to 8). In the class popup, picks that class. |
| `Ctrl+S` | Save |
| `Del` / `Backspace` | Delete selected box |
| `Ctrl+C` | Copy selected box, or all boxes |
| `Ctrl+V` | Paste, replacing all boxes |
| `Ctrl+Z` | Restore the boxes from when the image was opened |
| `Ctrl+H` | Hide boxes |
| `Ctrl+A` | Show boxes |

## Mouse controls

| Action | Control |
|---|---|
| Draw box | Left drag (more than 10 px) |
| Select box | Left click |
| Move box | Double-click and drag |
| Resize box | Drag a corner of the selected box |
| Change class | Right-click a box |
| Zoom | Mouse wheel |
| Pan (when zoomed in) | Middle drag, or right drag on empty space |

## Screen layout

```
┌──────────────────────────────────────────────┬──────────────────────┐
│                                              │ Open Folder          │
│                                              │ Save (Ctrl+S)        │
│                                              │ ☐ Auto Save          │
│                                              │ ☐ Hide Labels        │
│               Image canvas                   │ 🎬 Extract Frames     │
│        (scrolls when zoomed in)              │ 📹 Record RTSP        │
│                                              │ Previous (A) Next (D)│
│                                              │ Image 3/120          │
│                                              │ Bounding Boxes:      │
│                                              │ Filter: [All Classes]│
│                                              │ [box list]           │
│                                              │ Delete Box | Clear All│
│                                              │ Images:              │
│                                              │ [image list]         │
├──────────────────────────────────────────────┴──────────────────────┤
│ Status message      📊 Progress: 40/120 (33%) [████░░]  💡 tips line │
└─────────────────────────────────────────────────────────────────────┘
```

The right panel is at most 350 pixels wide. A splitter between the canvas and the panel can be dragged.

## Files the tool reads and writes

| File | Read or write | Notes |
|---|---|---|
| Images in the chosen folder | Read | Never changed |
| `<image>.txt` next to the image | Read and write | Labels. Written to the output folder instead, if one was given. |
| `classes.txt` (command line or working folder) | Read | One class per line |
| `~/.yolo_annotation_tool/classes.json` | Read | Fallback class list |
| `~/frames_extracted_<timestamp>/` | Write | Frame extraction output (default location) |
| `~/rtsp_recordings_<timestamp>/` | Write | RTSP recording output (default location) |

The tool keeps no settings between runs. The Auto Save and Hide Labels checkboxes reset every time it starts.

## Known limitations

These come from the code, not from bug reports.

1. **Output folder labels are not read back.** With an output folder, labels are saved there, but they are always loaded from next to the image. After a restart, saved boxes do not show, and the progress count is wrong. Saving again then overwrites the earlier labels.
2. **Undo is a single reset.** `Ctrl+Z` drops every change since the image was opened, not just the last one. There is no redo. After a save, it still restores the old boxes from when the image was opened.
3. **Stretched images.** The image is always stretched to the canvas, so objects look squashed or wide on non-standard aspect ratios.
4. **Auto Save is off by default.** Changes are only saved on `Ctrl+S`, on moving to another image, or on close. A crash or power cut loses the current image's work.
5. **Progress counts only images with boxes.** An image that was checked and correctly has no objects never counts as done.
6. **Digits in the class search.** `1` to `9` are shortcuts in the class popup, so they may not reach the search box when typing a class name that contains numbers.
7. **Frame extraction blocks the window.** It runs on the main thread. The window stays mostly unresponsive until it finishes.
8. **RTSP recording reads streams one after another.** With several streams, a slow stream holds back the others. The status label is also updated from a background thread, which Qt does not support and can crash the app.
9. **Class colours repeat after 10 classes.**
10. **Images must be in one folder.** Subfolders are not scanned. This matters because frame extraction writes one subfolder per video.
11. **No tracking of who did what.** No user accounts, no time tracking and no review step. All hand-offs are done by moving folders and zips by hand.

## How it maps to the new Drishti desktop app

The Drishti desktop app (`desktop/` in this repo) was built to keep this tool's look and controls. The table below shows what carried over and what changed.

| PyQt tool | Drishti desktop app |
|---|---|
| Open Folder, output folder, classes.txt | Login, then **My Work** shows assigned batches. Classes come from the batch. |
| Draw, select, double-click move, corner resize, right-click relabel | Same |
| `A`/`D`, `1`-`9`, `Del`, `Ctrl+H`/`Ctrl+A`, `Ctrl+C`/`Ctrl+V` | Same |
| `Ctrl+Z` resets the image | `Ctrl+Z` undoes one step at a time (up to 100), with redo (`Ctrl+Y`) |
| Stretched image | Stretched by default, with a **Keep aspect ratio** option |
| Auto Save off by default | Auto Save on by default, 1.5 seconds after the last change |
| Labels saved to local `.txt` files | Saved to the server, or kept on the PC and synced later when offline |
| Progress = images with boxes | Real statuses: Not started, In progress, Annotated, Verified, plus flagged images |
| Extract Frames, Record RTSP | Not in the annotator app. Admins create batches from videos in the webapp, and the server extracts frames. |
