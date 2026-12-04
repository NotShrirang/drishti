# Why the New Drishti Is Better Than the PyQt Tool

This document compares the old **Drishti PyQt tool** (v2.0.0, by Prem Varma) with the **new Drishti** in this repo. Every point below comes from the code of both tools. The old tool is described in full in [legacy-pyqt-tool.md](legacy-pyqt-tool.md).

The new Drishti has four parts:

| Part | For whom | Status |
|---|---|---|
| Drishti server and webapp | Data admins and ML engineers (annotators can use it too) | Built |
| Drishti desktop app (Linux) | Annotators on weak PCs | Built, v0.1.1 published |
| Drishti mobile app (Android) | Annotators and admins on phones | In development |
| AI server, training, model dashboard | ML engineers | On branches, or planned |

## The short version

The PyQt tool is a good **drawing tool for one person on one folder**. Everything around the drawing (splitting work, collecting it, checking it, merging it, tracking it) is done by hand with zip files.

The new Drishti keeps the same drawing controls, and adds the **whole workflow around them**: one central copy of the data, assignment, review, quality checks, progress tracking, export and model pre-labels. Annotators keep their muscle memory. Admins lose most of their manual work.

## 1. The whole team works on one copy of the data

| | PyQt tool | New Drishti |
|---|---|---|
| Where data lives | Folders on each annotator's PC | One server. Images in Cloudflare R2 or on the server disk, labels in PostgreSQL. |
| Giving out work | Admin splits frames into folders and sends them | Admin assigns images in a few clicks: even split, by count, or load-balanced |
| Moving work between people | Copy folders again | **Reallocate** on the batch page |
| Getting work back | Each annotator sends a zip every evening | Nothing to send. Every save goes to the server. |
| Merging | Admin combines about 20 zips by hand every day | Not needed. All labels are already in one place. |
| Handing over a dataset | Zip the merged folder | **Export** a YOLO zip: all, annotated, verified, filtered or hand-picked images |

**Why it matters:** with about 20 annotators and 50k to 200k frames a month, the daily send, collect and merge cycle is the biggest manual cost in the current process. The new Drishti removes it.

## 2. Review is built in and happens the same day

| | PyQt tool | New Drishti |
|---|---|---|
| Review step | None in the tool. Admins open each annotator's zip. | Admins verify an image with one key (`V`), or flag it with a reason |
| Sending work back | Tell the annotator, send files again | A flagged image goes straight back to the annotator's list, with the reason shown |
| Fixing | No record | Annotator fixes it and clicks **Mark as Rectified** |
| Record of decisions | None | Each image stores who annotated, verified, flagged and rectified it, and when |

## 3. Automatic quality checks

The PyQt tool has no quality checks. The new Drishti flags suspect boxes automatically:

- **Blurry** boxes (sharpness of the cropped area)
- **Pixelated** boxes (low detail, often from upscaled images)
- **Very small** boxes

Wrong flags can be dismissed with a note, and each dismissal is logged. Every annotator gets an error rate from these checks. This helps with the hardest classes (faces, smoke, weapons), which are often small or blurry.

## 4. Progress and speed are tracked

| | PyQt tool | New Drishti |
|---|---|---|
| Progress | One bar per folder. An image counts as done only if it has a box. | Real statuses per image: Not started, In progress, Annotated, Verified, plus flagged |
| Team view | None | Batch progress, My Work per annotator, and an Analytics page |
| Speed | Not measured | Active time per image (idle gaps over 60 s ignored), seconds per frame, boxes per second, leaderboard |
| Empty images | Never count as done, even when correctly empty | Count as done once saved |

**Why it matters:** today nobody can say how fast labeling is, or who needs help. The new Drishti can, from day one.

## 5. Model pre-labels without manual steps

- **PyQt tool:** no link to any model. An ML engineer runs inference separately and sends back an images + labels zip.
- **New Drishti:** an admin picks a YOLO model when creating a video batch. The server extracts the frames and runs the model, so annotators open images with boxes already drawn. Model files are uploaded and versioned in the webapp.
- **Coming next:** pre-labels for image batches too, model confidence on each box, and training new models from verified data (on a branch).

## 6. The desktop app keeps the old controls and fixes the old problems

The desktop app was built to look and work like the PyQt tool, so annotators do not need retraining:

**Kept the same:**
- Drag to draw, then the class popup with search and `1`-`9`
- Click to select (smallest box wins), double-click and drag to move, drag corners to resize, right-click to relabel
- `A`/`D` to change image, `Del` to delete, `Ctrl+H`/`Ctrl+A` to hide and show boxes, `Ctrl+C`/`Ctrl+V` to copy and paste boxes
- The same dark layout, the same box colours and the same crosshair

**Fixed or improved:**

| Problem in the PyQt tool | In the Drishti desktop app |
|---|---|
| `Ctrl+Z` throws away every change since the image was opened. No redo. | Real undo, one step at a time (up to 100 steps), plus redo with `Ctrl+Y` |
| Auto Save is off by default. A crash loses the current image. | Auto Save is on by default (1.5 s after the last change), and moving to another image always saves |
| Images are always stretched | Stretched by default, with a **Keep aspect ratio** option |
| Saved labels in an output folder are not read back after a restart | No output folders. Labels always come from the server. |
| Images in subfolders are not found | No folders. The app shows the images assigned to you. |
| Pasted boxes stay inside the app | Copied boxes also go to the system clipboard as YOLO lines |
| A plain list of file names | A paged table with status, review state, box count, classes, size, who annotated, QA issues and flag reason. It can be filtered and sorted. |
| One-level progress bar | My Work with per-batch progress and live status |

## 7. It works offline

The PyQt tool works offline because it never uses a network. The new desktop app works offline **and** still keeps the central workflow:

- Every save is written to the PC first, then sent to the server in the background.
- If the network or the server is down, annotators keep working. Changes wait in a local outbox and are sent automatically when the server is back. Nothing needs to be clicked.
- **Download for offline** saves a whole batch on the PC ahead of time.
- If the server refuses a change for good, it goes into a "rejected" list. It is never silently lost.

## 8. Built for the weak annotation PCs

| | PyQt tool | Drishti desktop app |
|---|---|---|
| Install | Python 3.8+, then `pip install` of PyQt6 and OpenCV (about 100 MB or more), sometimes with `--break-system-packages` | One package: a .deb, or a tar.gz with an installer. About 4 MB. No Python needed. |
| Linux support | Any distro with a recent Python and PyQt6 | Any x86-64 distro from about 2014 onwards (built against glibc 2.17) |
| Idle CPU | Redraws the canvas on every mouse move | 0% when nobody touches it. It draws only when something changes. |
| Memory | Python + Qt + OpenCV | About 150 MB |
| Large images | Loaded at full size | Images over 4096 px are scaled down once on load. Labels are not affected. |
| Next image | Loaded from disk when you press `D` | The next and previous images are loaded in the background, so `A`/`D` feels instant |

## 9. Updates reach every PC without visiting it

- **PyQt tool:** a new version means a new wheel installed by hand on every PC.
- **Drishti desktop app:** the app checks the Drishti server for new versions. When one is found, it shows an **Update available** popup with **Update now**, **Later** and **Skip this version**. Releases are signed, and the app refuses any update whose signature does not match. Updates go into the user's home folder, so no admin password is needed. Releasing a new version takes three commands on one machine.

## 10. Security and accountability

| | PyQt tool | New Drishti |
|---|---|---|
| Who can see what | Anyone with the folder | Annotators see only their assigned images. Admin actions need an admin role. |
| Login | None | Username and password, with a token that expires after 7 days |
| Image access | Plain files | Images are served through short-lived signed links |
| Record of work | None | Who annotated, verified, flagged and rectified each image, and when |

## 11. More ways to work

| | PyQt tool | New Drishti |
|---|---|---|
| Annotate on a weak Linux PC | Yes | Yes (desktop app) |
| Annotate in a browser | No | Yes (webapp) |
| Annotate or review on a phone | No | Android app, in development |
| Admin work (batches, users, models, analytics) | Not possible | Webapp |

---

## Where the PyQt tool is still ahead

To be fair, the old tool still has a few things the new Drishti does not:

1. **RTSP recording.** The PyQt tool can record live camera streams to video files. The new Drishti has no recording feature. Keep the old tool (or a separate script) for this.
2. **Frame extraction on the annotator's PC.** In the new Drishti, frames are extracted on the server when an admin creates a batch from videos. There is no local "Extract Frames" button.
3. **No server needed.** The PyQt tool runs anywhere with no setup. The new Drishti needs the server running and reachable, at least now and then. The desktop app can work offline for days, but it needs the server to receive work and send results.
4. **Free-form folders.** The PyQt tool can open any folder at any time. In the new Drishti, an admin must create a batch first.
5. **Windows and macOS.** The PyQt tool runs on them. The Drishti desktop app is Linux only (the webapp works on any OS).

## What is not proven yet

- **Time savings have not been measured.** The PyQt tool records no time, so there is no baseline. Running both tools side by side on one batch for a week would give real numbers (see Q16 and Q17 in [upgrade-poc-answers.md](upgrade-poc-answers.md)).
- **The desktop app has been tested against a mock server**, not yet with real annotators on the real backend.
- **The backend needs its production setup** (gunicorn, `DEBUG` off, profiler off) before 20 people use it at once.
