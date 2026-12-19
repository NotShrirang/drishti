# Drishti Desktop (annotator and review app)

A small native app for data annotators and reviewers, for Linux and Windows 10/11. It has the same layout and controls as the old PyQt Drishti tool, but it works on the Drishti webapp backend instead of local folders.

- Annotators: see assigned work, annotate, and fix what reviewers flagged.
- Admins (data admin, ML engineer, super admin): review work. See below.
- No uploads, batch creation, class editing or image assignment. Admins do that in the webapp.

## What annotators see about mistakes

1. **Needs fixing tab** in each batch. It lists their images a reviewer flagged, with the reason.
2. **A red bar over the image** with the flag reason and who flagged it. After fixing, they click "Mark as Rectified".
3. **Quality check problems on the boxes.** Boxes the quality check found blurry, pixelated or too small get a dashed outline and a "⚠ blurry" tag. Clicking the box in the list says what to check. Moving or resizing the box clears the tag.
4. **AI admin results.** On an image the AI admin flagged back, the boxes get its colours: green is good, red is wrong (with a short note like "should be person"), yellow is not sure, grey has no result. The right panel shows "Flagged by the AI admin", its reason, and what it thinks is missing. Ctrl+I or the checkbox hides the colours. The app asks the server for these results only for images that have one, and keeps them with the image for offline use. The colours go away once the boxes change.
5. **"I think the AI is wrong".** Select a red or fixed box (or use "Wrong?" next to a change the AI admin made) and give a short reason. The ticket is saved on the PC first and sent like a save.
6. **Notifications.** The 🔔 in the top bar shows the unread count. The list opens on click. A message about an image opens that image. The app asks the server once a minute, on the sync thread.

## Review (admins)

1. **Batches** instead of My Work: every batch with progress, verified count and QA issues.
2. **Tabs in a batch**, like the webapp:
   - **Images**: all filters, plus an Annotator filter.
   - **Stats**: image and box counts, the "Annotator QA performance" table (issues and error rate per person, worst first), progress and speed per annotator, and class counts. "Show" on a row opens that person's images with issues. "Check quality" runs the webapp's blur, pixelation and size checks on the whole batch, with progress and Stop.
   - **QA Issues**: boxes with problems. Filter by kind, and by open or marked okay. "Mark okay" (with a note) and "Reopen".
   - **Flagged**: flagged and rectified images.
3. **In the annotate screen**: Verify, Verify & Next (Ctrl+E), and Flag with a reason. Verify and Flag are saved on the PC first, like annotations, so they also work offline.

Smart assign and reassign are not in the app. Use the webapp for those.
- Works offline. Changes are saved on the PC first and sent to the server when it is reachable.
- Built for slow PCs: about 8 MB, about 150 MB of RAM, and 0% CPU when idle.

## Install on annotator PCs

Get the files from `desktop/dist/` (see "Build" below).

**Ubuntu, Debian, Mint, Pop!_OS:**

```bash
sudo apt install ./drishti-desktop_0.1.0_amd64.deb
```

**Any other distro (Fedora, Arch, openSUSE, ...):**

```bash
tar xzf drishti-desktop-0.1.0-linux-x86_64.tar.gz
cd drishti-desktop-0.1.0
./install.sh          # this user only, no sudo
# or: sudo ./install.sh   for all users
```

Then open "Drishti" from the applications menu.

The binary is linked against glibc 2.17, so it runs on any x86-64 distro from about 2014 onwards. It needs X11 or Wayland and an OpenGL driver (Mesa is installed by default on every desktop distro).

**Windows 10 / 11 (64-bit):**

1. Run `drishti-desktop-0.1.3-windows-x64-setup.exe`. It needs no admin rights. It installs for the current Windows user into `%LOCALAPPDATA%\Programs\Drishti`, and adds a Start Menu and a desktop shortcut.
2. Windows SmartScreen may say "Windows protected your PC", because the installer is not code signed. Click **More info**, then **Run anyway**.
3. Uninstall from **Settings > Apps**. Login, cache and unsynced work are kept.

If installers are blocked on a PC, use `drishti-desktop-0.1.3-windows-x64.zip` instead. Unzip it anywhere and run `drishti-desktop.exe`. Auto update works the same way.

On Windows the app keeps its settings in `%APPDATA%\drishti-desktop` and its cache, outbox and updates in `%LOCALAPPDATA%\drishti-desktop`. It needs an OpenGL 2 driver. Every Intel, AMD and NVIDIA driver from Windows Update has one. A virtual machine without a graphics driver may not.

## Server address

The login screen has an **Advanced** section with the server address. It accepts `10.0.0.5:8000`, `http://10.0.0.5:8000` or `http://10.0.0.5:8000/api`. All of them become `http://10.0.0.5:8000/api`.

To skip this step for annotators, bake the address in when you build:

```bash
DRISHTI_DEFAULT_SERVER=http://10.0.0.5:8000/api ./packaging/build.sh
```

## Build

You need Rust (1.81 or newer) and `dpkg-deb` (on Ubuntu it is always present).

```bash
cd desktop
cargo build --release              # quick local build: target/release/drishti-desktop
./packaging/build.sh               # .deb + .tar.gz in dist/
```

For the portable glibc 2.17 build, install `cargo-zigbuild` once. Without it, the script still works, but the binary only runs on distros at least as new as the build machine.

```bash
uv tool install cargo-zigbuild
uv tool install ziglang
```

The same `./packaging/build.sh` also builds the Windows installer and zip, from Linux. It needs:

1. `rustup target add x86_64-pc-windows-gnu` once. zig (above) is the Windows linker.
2. Docker, or `makensis` + ImageMagick + `zip`. Without them installed, the script builds a small Docker image from `packaging/windows/Dockerfile` and packages inside it.

Skip Windows with `DRISHTI_SKIP_WINDOWS=1 ./packaging/build.sh`. The installer script is `packaging/windows/installer.nsi`.

## How it works

1. **Login.** `POST /api/auth/login/` gives a JWT token (valid 7 days). The app saves it, so the next start goes straight to My Work. When the token expires, the app asks for the password again. Unsynced work stays safe.
2. **My Work.** `GET /api/images/my_work/` lists assigned batches with progress. Each batch has **Open** and **Download for offline**.
3. **Image list.** `GET /api/batches/{id}/images/` with 100 rows per page and Previous/Next buttons. Columns: status, review state, box count, classes, size, annotated by, QA issues, flag reason, and whether the image is saved on this PC.
4. **Annotate.** Each image comes from `GET /api/images/{id}/` (boxes + batch classes) and its file comes from the presigned R2 URL or `/serve/`. The next and previous images load in the background, so A/D feels instant.
5. **Saving.** Every save goes into a local "outbox" file first. A background thread sends it with `POST /api/images/{id}/save_annotations/`, oldest first. It retries with growing waits (3 s up to 30 s) while the server is down.
6. **Status changes.** Same as the webapp: opening an untouched image sets it to "being annotated" (`update_status`). Saving sets it to "annotated". Flagged images show the reason and a **Mark as Rectified** button (`rectify`).
7. **Time tracking.** Active time per image (idle gaps over 60 s are not counted) is sent as `time_spent_seconds`, like the webapp does.

### Auto update

Installed apps update themselves from the Drishti backend. Nobody needs to touch the annotator PCs after the first install.

1. The app asks `GET /api/desktop/latest/` about 20 s after it starts, after each login, every 6 hours, and when someone clicks **Check for updates** (My Work or the login screen).
2. If the server has a newer version, the app downloads it in the background and checks its signature. An update with a bad signature is thrown away.
3. The new version is saved in `~/.local/share/drishti-desktop/app/`. My Work shows a blue **Restart to update** button. It saves the current work, then restarts into the new version.
4. If nobody clicks it, the new version starts by itself the next time the app is opened.

On Windows the update goes to `%LOCALAPPDATA%\drishti-desktop\app\`. `latest.json` has a `windows` section with its own file and signature, signed with the same key. Old Linux apps ignore that section, and Windows apps say "Up to date" if it is missing.

The update lives in the user's home folder. So it needs no sudo and works the same for the .deb and the tar.gz install. If someone later installs a newer .deb by hand, the app uses that and deletes the old download.

**Publishing a new version:**

1. Raise `version` in `Cargo.toml` (for example `0.1.0` to `0.2.0`). Apps only update to a higher version number.
2. Build it: `./packaging/build.sh`. Add `DRISHTI_RELEASE_NOTES="Fixed X"` in front to show notes in the app.
3. Publish it: `./packaging/publish.sh user@server:/path/to/repo/backend/desktop_releases`.

`publish.sh` copies `dist/update/` to the server: the gzipped binary, the .deb and the tar.gz first, then `latest.json`. The backend serves that folder (`DESKTOP_RELEASES_DIR`, default `backend/desktop_releases/`) with no login needed. The .deb and tar.gz there also give a download link for first installs: `http://<server>:8000/api/desktop/files/drishti-desktop_0.2.0_amd64.deb`.

To roll back, publish the old code with a higher version number. Apps never move to a lower version.

**Signing key.** `build.sh` signs every release with an ed25519 key (a small private key file). The first run creates it at `~/.config/drishti-desktop-release/signing-key.pem`, and its public half is built into the app. The app only installs updates signed with that key, so a fake server or a man in the middle cannot push a bad program.

- Back up the key. If it is lost, apps already installed cannot auto update any more. They must be reinstalled by hand once with a build that has the new key.
- Use the same key for every release. Set `DRISHTI_SIGNING_KEY=/path/key.pem` to keep it somewhere else.
- A plain `cargo build` has no key, so it never updates. Set `DRISHTI_NO_UPDATE=1` to turn updates off in a release build.

### Offline

- When an annotator opens an image, the app starts saving the whole batch on the PC by itself (image list, boxes, image files). It uses the one download thread at low priority, gets one file at a time, and pauses while the annotator waits for an image. After a restart it goes on where it stopped (`downloads.json`).
- **Download for offline** on My Work still does the same thing at once, with progress.
- Without network you can open any image that was downloaded or opened before. Saves pile up in the outbox. A red ribbon says "Server not reachable. Your changes are saved on this PC (N waiting)".
- When the server is back, the outbox is sent by itself, oldest first. Nothing needs to be clicked.
- The PC copy of a batch stays after the saves are sent. It is removed by itself when the batch is done and fully verified. **Settings** (on My Work) shows the disk use per batch and can remove one. Images with changes not sent yet are always kept.

### Merge conflict

- When an image opens, the app notes a short fingerprint of its boxes (`boxes_hash`). Each save sends it back.
- If someone else changed the boxes since, the server refuses the save. Nothing is overwritten.
- The image then shows a "Merge conflict" bar. "Mine" and "Server" switch between the two sets of boxes. Pick one:
  1. **Keep mine**: send my boxes again. They replace the server's boxes.
  2. **Take theirs**: drop my changes to this image.
  3. **Keep both**: put both sets on the image. Delete the doubles, then save.
- Until it is solved, the image list marks the image and the ribbon counts it. My boxes are kept in `conflicts.json`, so a restart does not lose them.

### Older servers

The app checks for each new feature. If the server has no AI admin, no notifications or no save check, that part is hidden and the rest works as before.
- If the server refuses a change for good (for example, the image was reassigned to someone else), the change is moved to a "rejected" list on My Work. It is never dropped silently.
- Logging out with unsynced changes is allowed. They are kept and sent the next time the same user logs in on that PC.

### Files on the PC

| Path | What |
|---|---|
| `~/.config/drishti-desktop/config.json` | Server address, last username, settings, login token (mode 600) |
| `~/.local/share/drishti-desktop/<server>/u<user_id>/outbox.json` | Changes not sent yet |
| `~/.local/share/drishti-desktop/<server>/u<user_id>/failed.json` | Changes the server rejected |
| `~/.local/share/drishti-desktop/<server>/u<user_id>/conflicts.json` | Saves waiting for a merge conflict choice |
| `~/.local/share/drishti-desktop/<server>/u<user_id>/downloads.json` | Batches the app is saving on the PC by itself |
| `~/.local/share/drishti-desktop/<server>/u<user_id>/images/` | Cached images, boxes and AI admin results. Settings on My Work shows and removes it. |
| `~/.local/share/drishti-desktop/app/` | Downloaded update (binary + `current` version file) |

## Controls

Same as the PyQt tool, plus redo and a zoom reset.

| Action | Control |
|---|---|
| Draw box | Left drag, then pick a class in the popup (search, arrows, Enter, or keys 1-9) |
| Select box | Click it (the smallest box under the cursor wins) |
| Move box | Double-click and drag |
| Resize box | Drag a corner of the selected box |
| Change class | Right-click the box, or double-click it in the box list |
| Delete box | Del or Backspace |
| Next / previous image | D or Right / A or Left |
| Class for new boxes | 1-9 |
| Save | Ctrl+S (also marks an untouched image as annotated) |
| Undo / redo | Ctrl+Z / Ctrl+Y or Ctrl+Shift+Z |
| Copy / paste boxes | Ctrl+C (selected box, or all) / Ctrl+V (replaces boxes) |
| Hide / show boxes | Ctrl+H toggles, Ctrl+A shows |
| Hide / show AI admin colours | Ctrl+I |
| Zoom | Mouse wheel at the cursor. Ctrl+0 or "Fit" resets. |
| Pan | Right or middle drag while zoomed in |

Auto Save (on by default) saves 1.5 s after the last change. Moving to another image always saves.

## Performance notes

- The app draws nothing while idle, so it uses no CPU when nobody touches it.
- Images bigger than 4096 px are scaled down once when they load. Boxes are stored as 0-1 fractions, so this does not change them.
- Only the current image is on the GPU. Up to four nearby images are kept in RAM.
- Drawing uses OpenGL. On a PC with a working Intel/AMD/NVIDIA driver this is very light. If `glxinfo | grep renderer` says `llvmpipe`, the PC is drawing in software. Then moving the mouse over the canvas can use a full CPU core. Installing or fixing the Mesa driver solves this.
- To see frames per second, start it with `DRISHTI_DEBUG_FPS=1 drishti-desktop`.

## Code layout

| File | What |
|---|---|
| `src/api.rs` | HTTP client for the backend endpoints above |
| `src/models.rs` | Types matching `backend/core/serializers.py` |
| `src/store.rs` | Config, disk cache, offline outbox |
| `src/worker.rs` | Background threads: loading, decoding, sync, offline download |
| `src/update.rs` | Auto update: check, download, signature check, restart |
| `src/app.rs` | App state and logic (navigation, save, undo, copy/paste) |
| `src/ui/` | Screens: login, work, images, annotate, canvas, class popup |
| `packaging/` | `.deb` / `.tar.gz` / update build script, `publish.sh`, installer, desktop entry |
| `../backend/core/desktop_views.py` | Backend endpoints that serve the update files |
