# Desktop app: annotate

Open a batch, then double-click an image, or click **Continue**. The annotate screen opens.

## The screen

- **Left**: the image with its boxes.
- **Right**: the panel with the buttons, the box list and the image list.
- **Bottom**: the status bar. It shows a message ("Ready | 3 boxes"), the zoom, your progress and the connection badge.

## Draw a box

1. Press the left mouse button on the image and drag. A black cross-hair helps you aim.
2. Let go. The popup **Select Class for Box** opens.
3. Pick the class: click it and press **OK**, or double-click it, or press its number key, or type a part of the name and press Enter.

Press Esc or click **Cancel** to drop the box.

### Pick classes fast

- In the popup, the keys `1` to `9` pick the first nine classes at once.
- Type to search by name. Up and Down move through the list. Enter accepts.
- On the annotate screen (popup closed), press `1` to `9` to choose the class for your **next** boxes. The popup then opens with that class already marked, so one press of Enter accepts it. The right panel shows it as "New box class (keys 1-9)".

So the fastest way for many boxes of one class is: press the number once, then drag, Enter, drag, Enter.

If the popup says "This batch has no classes yet", ask your data admin to add classes in the web app.

## Change a box

| What | How |
|---|---|
| Select | Click the box. When boxes overlap, the smallest one under the cursor is taken. The selected box turns yellow. |
| Deselect | Click an empty part of the image, or press Esc. |
| Move | Double-click the box and keep the button down on the second click, then drag. |
| Resize | Select the box, then drag one of its four corners. |
| Change the class | Right-click the box. Or double-click its row in the box list. |
| Delete | Select the box and press Delete or Backspace, or click **Delete Box (Del)**. |
| Delete all | **Clear All**. It asks "Delete all bounding boxes?" first. |

Boxes cannot leave the image.

## Zoom and pan

| What | How |
|---|---|
| Zoom | Mouse wheel. It zooms at the cursor, from 20% to 1000%. |
| Pan | Drag with the right or the middle mouse button. Only when zoomed in. |
| Reset | `Ctrl+0`, or **Fit** in the status bar. |

Zoom resets when you go to another image.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `D` or `→` | Next image |
| `A` or `←` | Previous image |
| `Ctrl+S` | Save and mark the image as annotated |
| `Delete` or `Backspace` | Delete the selected box |
| `Ctrl+Z` | Undo |
| `Ctrl+Y` or `Ctrl+Shift+Z` | Redo |
| `Ctrl+C` | Copy the selected box. With no box selected: copy all boxes. |
| `Ctrl+V` | Paste. This **replaces** all boxes on the image. |
| `Ctrl+H` | Hide all boxes, or show them again |
| `Ctrl+A` | Show all boxes |
| `Ctrl+0` | Reset the zoom |
| `1` to `9` | Choose the class for new boxes |
| `Esc` | Deselect the box |
| `Ctrl+E` | Admins: verify and go to the next image |

The keys do nothing while a popup is open or while the cursor is in a text field.

These are the default keys. You can set your own.

### Set your own keys

1. Click **Shortcuts** in the top bar of My Work, or **Keyboard shortcuts…** in the right panel of the annotate screen.
2. Click **+ Add key** next to an action, then press the key. You can hold `Ctrl`, `Shift` or `Alt` with it. `Esc` cancels.
3. Click a key to remove it.

Good to know:

- An action can have up to 3 keys.
- If the key belongs to another action, it moves to the new one. The window tells you which action lost it.
- The keys are yours. Another person who logs in on the same PC has their own keys.
- The keys are saved on this PC. On another PC you start with the default keys.
- `Ctrl+C`, `Ctrl+V` and `Ctrl+X` can't be changed. The class popup always uses `1` to `9`.
- **Reset to defaults** puts every key back.
- The buttons and hints in the app show your keys.

## The right panel

From top to bottom:

1. **Back to image list**.
2. **Save (Ctrl+S)**.
3. **Auto Save**: on by default.
4. **Hide Labels**: hides the name tags on the boxes.
5. **Keep aspect ratio**: off by default. See the note below.
6. **Previous (A)** and **Next (D)**.
7. The position ("Image 12/100"), the file name, the status and the size.
8. Admins: the **Review** box. See [Review for admins](/docs/desktop-review).
9. On a flagged image: the red box with the reason, and **Mark as Rectified**.
10. **Bounding Boxes**: the list of boxes on the image. **Filter** shows only one class.
11. **Delete Box (Del)** and **Clear All**.
12. **Images**: the images of this page. A coloured square shows the status. A sync mark shows images with unsent changes. Click a row to open that image.

> **Note:** With **Keep aspect ratio** off, the image is stretched to fill the space, so objects can look wider or taller than they are. The boxes are still saved correctly. Tick **Keep aspect ratio** to see the image in its true shape.

## Saving

Your work is saved on the PC first, then sent to the server in the background. So a save never waits for the network.

- **Auto Save** saves 1.5 seconds after your last change.
- Going to another image, going back to the list, logging out and closing the app always save first. This is also true when Auto Save is off.
- The status bar says "Saved". Offline it says "Saved on this PC (offline). Will sync when the server is back."

### When an image counts as done

- Opening an image that is "Not started" changes it to "In progress".
- Any save changes it to "Annotated".
- **Ctrl+S marks the image as annotated even if you changed nothing.** Use this when the model's boxes are already correct: look, press `Ctrl+S`, press `D`.
- A verified image stays verified when you edit it.

There is no skip button. To skip an image, press `D` without changing anything.

## Copy boxes to the next image

In videos, the next frame often has almost the same boxes.

1. Press `Ctrl+C` with no box selected. All boxes are copied.
2. Press `D` to go to the next image.
3. Press `Ctrl+V`. The copied boxes replace the boxes on this image.
4. Move the boxes that are off.

> **Warning:** Paste replaces all boxes on the image. It does not add to them. Press `Ctrl+Z` if you pasted by mistake.

Copied boxes stay when you go to another image or batch, until you close the app. Paste keeps only boxes whose class exists in the batch. If none fits, the app says "Copied boxes use classes that are not in this batch".

## Undo and redo

Undo is per image, up to 100 steps. The history is cleared when you go to another image.

## Fix a flagged image

A reviewer can mark an image as wrong. You then see it in the **Needs fixing** tab of the batch.

1. Open the batch and click the tab **Needs fixing (n)**. The number counts the images that still wait for you.
2. Read the **Reason** column.
3. Double-click the row, or click **Open**.
4. The image shows a red banner with the reason. Fix the boxes.
5. Click **Mark as Rectified** in the right panel.

The image now says "Rectified, waiting for review". The reviewer verifies it or flags it again. This also works offline.

## Quality warnings on boxes

After an admin runs the quality check, some boxes get a dashed outline and a tag such as "blurry", "pixelated" or "too small". A banner over the image shows the counts.

What to do:

- **Too small**: check that the box is tight around a real object. Delete it if it marks nothing.
- **Blurry** or **pixelated**: check that the object is really what the class says. If you cannot tell what it is, ask your admin what the rule is.

Moving, resizing or relabelling a box removes its tag.

## How the next image is chosen

- **Next** is the next row of the image list, in the filter and sort order you set there.
- At the end of a page, the app opens the first image of the next page.
- With a filter such as "Not started", finished images leave the list. The app then opens the next image it has not shown you yet.
- At the ends it says "This is the last image" or "This is the first image".

## Classification batches

Some projects are **classification** projects. They have a **Classification** tag in the project list and the batch list. In these batches each image gets one class. There are no boxes to draw.

The annotate screen is simpler:

- **Left**: the image. You can still zoom and pan.
- **Right**: one button per class, with its number and colour. The class of the open image is shown above the buttons and has a check mark.

To set the class:

1. Press the number key of the class (**1** to **9**), or click its button.
2. The class is saved and the next image opens.

Other keys:

| Key | Action |
| --- | --- |
| 1 to 9 | Set the class and open the next image |
| 0, Delete or Backspace | Clear the class of the open image |
| A / Left, D / Right | Previous image, next image |
| Ctrl+0 | Reset the zoom |

Good to know:

- There is no Save button. Picking a class saves it, and the image counts as done.
- Clearing the class of an annotated image makes it "Not started" again.
- It works offline. The choice is kept on this PC and sent when the server is back.
- In the image list, the **Class** column shows the class of each image. The **Classes** filter finds the images of a class.
- Reviewers use the same Verify, Flag and Skip buttons as for boxes. A reviewer can also change the class with the same keys.
- An older app version does not list classification batches. Update the app if you do not see them.
