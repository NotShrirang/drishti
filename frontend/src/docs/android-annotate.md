# Android app: annotate

Tap an image in a batch or in My Work. The annotate screen opens. It is always dark, and it works in portrait and in landscape.

## The screen

- **Top bar**: back, the file name, "N of M", the save state, the pan mode button and the **More** menu.
- **Class chips**: one chip for each class of the batch.
- **Toolbar**: **Previous image**, **Undo**, **Redo**, **Delete box**, **Boxes**, **Next image**.
- **Save** button.

In landscape, the toolbar is on the left, and the class chips and **Save** are on the right.

## Gestures

| Gesture | What it does |
|---|---|
| Drag with one finger | Draws a new box |
| Tap a box | Selects it. When boxes overlap, the smallest one is taken. |
| Tap an empty spot | Deselects |
| Drag inside the **selected** box | Moves it |
| Drag a corner of the **selected** box | Resizes it |
| Long press a box | Opens **Change the class** |
| Pinch with two fingers | Zooms, up to 12x |
| Drag with two fingers | Moves the image |
| Double tap an empty spot | Zooms in at that spot. Double tap again to fit. |

While you draw, move or resize, a round magnifier shows what is under your finger.

> **Note:** To move or resize a box, **tap it first** to select it. A drag on a box that is not selected draws a new box.

## Draw a box

1. Tap the chip of the class you want. It stays chosen for the next boxes.
2. Drag with one finger from one corner of the object to the opposite corner.
3. Let go.

If no class is chosen yet, the sheet **Choose a class for this box** opens. With many classes it has a search field.

A very small drag makes no box. For small objects, zoom in first, then draw.

If the screen says "This batch has no classes yet", ask your admin to add them.

## Pan mode

When you are zoomed in and want to move the image with one finger, tap the pan mode button in the top bar. One finger now moves the image and does not draw. Tap the button again to draw.

Two fingers always move and zoom, in both modes.

## Change a box

| What | How |
|---|---|
| Change the class | Select the box, then tap another class chip. Or long press the box. |
| Delete | Select the box, then tap **Delete box**. Or tap **Boxes** and tap the bin on a row. |
| Delete all | **More**, **Remove all boxes**. **Undo** brings them back. |
| Undo, Redo | The toolbar buttons. Up to 100 steps. The history is cleared when you open another image. |

The **Boxes** button shows a list of all boxes on the image.

## The More menu

| Item | What it does |
|---|---|
| **Fit image to screen** | Resets the zoom. |
| **Hide boxes** / **Show boxes** | To see the image without boxes. |
| **Hide labels** / **Show labels** | Hides the name tags. |
| **Copy selected box** / **Copy all boxes** | Copies for pasting on another image. |
| **Paste boxes (replaces these)** | Replaces all boxes on this image with the copied ones. |
| **Remove all boxes** | Deletes every box on the image. |

Copy and paste is useful for video frames: copy all boxes, go to the next image, paste, then move the boxes that are off.

## Saving

- **Auto save** is on by default. It saves 1.5 seconds after your last change.
- Going to another image, leaving the screen, and switching to another app always save first.
- The **Save** button saves now. It also marks the image as **Annotated** when you changed nothing. Use it to confirm that the model's boxes are correct.

The chip in the top bar shows the state:

| Chip | Meaning |
|---|---|
| **Editing** | You have changes that are not saved yet. |
| **Sending** | The change is on its way to the server. |
| **On phone** | Saved on the phone. It will be sent when the server is reachable. |
| **Saved** | The server has it. |

Opening an image that is "Not started" changes it to "In progress". Any save changes it to "Annotated".

## Next and previous

Use the arrow buttons in the toolbar. There is no swipe to change the image, because a swipe draws a box.

There is no skip button. To skip an image, tap **Next image** without saving anything.

The Back button returns to the list and saves.

## Fix a flagged image

When a reviewer flags one of your images, Home shows it under **Needs attention**, and the batch lists it on the **Flagged** tab.

1. Open the image. A red banner says "Flagged by ..." with the reason.
2. Fix the boxes.
3. Tap **Mark as fixed**.

The banner then says "Marked as fixed. Waiting for review." This also works offline.

## Classification batches

A classification project has no boxes. Each image gets one class.

1. Open an image. The class chips are at the bottom (on the right when the phone is turned sideways).
2. Tap the class of the image. The app saves it and opens the next image.
3. The filled chip with a check mark is the class of the image. The bar between **Previous image** and **Next image** shows its name, or "No class yet".

- To change the class, go back to the image and tap another class.
- To remove the class, open **More** and tap **Clear the class**.
- One finger moves the image, and two fingers zoom. There are no drawing tools and no Save button.
- This works offline. The class is saved on the phone and sent when the server is back.

Reviewers use the same screen. **Verify**, **Flag** and **Skip** work as in a detection batch.

> **Note:** Classification needs this app version or newer. Older versions do not show classification projects.

## Big images

Images larger than 3072 pixels on the long side are shown smaller on the phone. Your boxes are still saved exactly, because a box is stored as a fraction of the image.
