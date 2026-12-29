# Annotate in the browser

The annotate screen is where you draw boxes in the web app. It opens from **Start Annotating**, from an image tile, or from **Continue** on My Work.

The web app needs the network all the time. To work without network, use the [desktop app](/docs/desktop-annotate) or the [Android app](/docs/android-annotate).

## The screen

- **Middle**: the image with its boxes.
- **Top bar**: the back arrow, the batch name, your position ("3/120"), the file name, and the buttons.
- **Right panel**: the image list, the box list and the shortcut list. The arrow at its top folds the panel away.
- **Large arrows** on the left and right of the image go to the previous and next image.

## Draw a box

1. Press the left mouse button on the image and drag. A cross-hair helps you aim.
2. Let go. The window **Select Class** opens.
3. Click the class. The box is created.

Press Escape or click **Cancel** to drop the box.

Drawing is always on. There are no tool buttons. A drag also draws when it starts on top of another box. A very small drag does not make a box.

If **Select Class** is empty, the batch has no classes yet. Ask an admin to add them.

## Change a box

| What | How |
|---|---|
| Select | Click the box. When boxes overlap, the smallest one under the cursor is taken. |
| Deselect | Click an empty part of the image, or press Escape. |
| Move | Double-click the box and keep the button down on the second click, then drag. |
| Resize | Select the box, then drag one of its 8 handles (corners and sides). |
| Change the class | In the **Bounding Boxes** list, click the pencil icon on the row. |
| Delete | Select the box and press Delete or Backspace. Or click the bin icon on the row. |
| Delete all | **Clear All** in the right panel. It does not ask first. Ctrl+Z brings the boxes back. |

Boxes cannot leave the image.

## Zoom and pan

| What | How |
|---|---|
| Zoom | Mouse wheel. It zooms at the cursor, from 25% to 1000%. |
| Pan | Hold Shift and drag. |
| Buttons | **−**, **+** and **Reset** at the bottom right. |

Zoom goes back to 100% on every new image.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `D` or `→` | Next image |
| `A` or `←` | Previous image |
| `Ctrl+S` | Save |
| `Ctrl+Z` | Undo |
| `Ctrl+Y` or `Ctrl+Shift+Z` | Redo |
| `Delete` or `Backspace` | Delete the selected box |
| `Ctrl+H` | Hide all boxes, or show them again |
| `Ctrl+A` | Show all boxes and labels |
| `Escape` | Deselect, or close the class window |
| `Ctrl+E` | Admins: verify and go to the next image to review |

On a Mac, use Cmd in place of Ctrl. The keys do nothing while the cursor is in a text box.

## Top bar buttons

| Button | What it does |
|---|---|
| Back arrow | **Back to Batch**. Your filters are kept. |
| Eye | Hides or shows all boxes (Ctrl+H). |
| Tag | Hides or shows the name tags on the boxes. |
| Undo, Redo | Ctrl+Z, Ctrl+Y. |
| **Auto** | Auto save, on or off. |
| **Save** | Saves now (Ctrl+S). It is grey when nothing is unsaved. |
| Shield (admins) | **Verify Annotations** |
| Flag (admins) | **Flag as Wrong** |
| **Rectify** (annotators, on a flagged image) | Marks the image as fixed. |
| Bin | **Delete Image**. Moves the image to Trash. |

The badge **Verified**, **Flagged** or **Rectified** shows the review state. Admins also see who the image is assigned to.

A blue tag such as **Flagged by AI Admin** means the AI admin checked the image. Its box colours and the **AI Admin** panel then show on the picture. See [AI Verification](/docs/web-ai-admin#on-the-annotation-screen-admins).

## The right panel

- **Images**: all images of the list with a coloured mark. Click one to jump to it.

  | Colour | Meaning |
  |---|---|
  | Grey | Not started |
  | Amber | In progress |
  | Green | Annotated |
  | Violet | Verified |
  | Red | Flagged |
  | Orange | Rectified |

- **Continue**: jumps to the first image that is not annotated yet.
- **Flagged**: shows only the images a reviewer flagged. Click **All images** to go back.
- Annotators do not see verified images in this list. A verified image comes back only when a reviewer flags it.
- **Bounding Boxes**: every box on the image. Click a row to select the box. A warning icon marks a box with a quality issue.
- **Filter**: show only the boxes of one class on the image.
- **Shortcuts & Controls**: the key list.

## Saving

- **Auto** is on by default. Your change is saved about half a second after your last edit.
- Going to another image always saves first, also when **Auto** is off.
- **Clear All** is not saved by itself. It is saved with your next edit, with Ctrl+S, or when you go to another image.

> **Warning:** The web app does not warn you when you close the tab with unsaved work, and it shows no message if a save fails. With **Auto** off, press Ctrl+S before you click Back or close the tab. The one exception is a merge conflict, below.

## Merge conflict

A merge conflict means two versions of the same image's boxes: yours, and a newer one on the server. It happens when someone changed the boxes of the image after you opened it. That "someone" can be:

- another person, for example a reviewer who fixed a box,
- the AI admin (the program that checks annotated images by itself, see [AI Verification](/docs/web-ai-admin)),
- you, in another browser tab or in the desktop or Android app.

How it works:

1. When you open an image, the app remembers which version of the boxes you started from.
2. Every save tells the server that version.
3. If the boxes on the server changed since then, the server refuses the save. Nothing of yours is lost and nothing on the server is overwritten.
4. The window **Merge conflict** opens. If your boxes are already the same as the server's, there is no conflict.

The window shows the image twice. **Mine** has your boxes in blue. **Server** has the server's boxes in orange. Each side shows the number of boxes. If the AI admin or a person saved last, the window says so. Pick one:

| Button | What happens |
|---|---|
| **Keep mine** | Your boxes replace the server's boxes. They are saved at once. |
| **Take theirs** | The server's boxes are shown. Your changes are dropped. Nothing is saved. |
| **Keep both** | Both sets of boxes are put on the image. Delete the double boxes, then save. |

- The window has no close button. You must pick one.
- While the window is open, nothing is saved, and you can not go to another image. This keeps your boxes safe.
- Admins: **Verify Annotations**, Ctrl+E and **Skip** save first. If that save hits a conflict, they stop. Pick a version, then click them again.
- After **Keep both**, the boxes are not saved until your next edit, Ctrl+S, or when you go to another image.

> **Note:** Only box saves are checked this way in the web app. A save that sends no version (for example from an old app) is not checked, and the last save wins.

## Image history

The server keeps a record of every change to an image: who made it, when, from which app, and what changed (boxes, status, class, review). Each change also gives the image a new version number. The server uses these to make the apps safe on a bad network:

- A change that the app sends twice (for example after a timeout) is applied only once.
- A late copy of an older change is dropped. It does not undo newer work.
- The status of an image only moves forward by itself. Opening a finished image does not make it **In Progress** again. Only clear actions move it back, such as **Flag as Wrong** or clearing a class.

There is no screen in the web app to see this history yet. If you need to know who changed an image, ask the person who runs the server.

## When an image counts as done

An image becomes **Annotated** when an edit is saved.

- Opening an image changes it from Inferred to **In Progress**.
- If you only look at an image and move on, it stays **In Progress**.
- **Save** and Ctrl+S do nothing when there is no change.

So a model-labelled image that is already correct needs one small edit to count as done. For example, move a box a little and move it back. The desktop and Android apps are easier here: Save confirms an image even with no change.

## Undo and redo

Undo is per image. The history is lost when you reload the page, and after 5 minutes without edits on that image.

Moving or resizing a box by dragging records many small steps. You may need to press Ctrl+Z several times to bring a box all the way back.

## Fix a flagged image

1. Open the batch and go to the **Issues** tab. It shows your flagged images with the reason.
2. Click a card to open the image.
3. Fix the boxes.
4. Click **Rectify** in the top bar.

The reason is shown on the **Issues** tab, not inside the annotate screen. So read it before you open the image.

## Delete an image

The bin icon asks "Are you sure you want to delete this image? This action cannot be undone." In fact the image goes to Trash, and an admin can restore it from there.

## On a phone or tablet

The web annotate screen works by touch, but it is basic. One finger draws a box. There is no pinch zoom, and the Verify, Flag and Rectify buttons are missing on small screens. Use the [Android app](/docs/android-annotate) on a phone.

## Speed numbers

The time you spend on each image is measured without showing a timer. Breaks longer than 60 seconds are not counted.

> **Note:** In the web app, the time is only sent when you save by hand (the **Save** button or Ctrl+S). Auto save does not send it. If your speed numbers matter, press Ctrl+S before you go to the next image.
