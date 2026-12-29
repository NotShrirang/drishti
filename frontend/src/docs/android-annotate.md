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
| **Conflict** | The image has a merge conflict. See [Merge conflicts](#merge-conflicts). |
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

1. Open the image. A red banner says "Flagged by ..." with the name of the reviewer, or "the AI admin", and the reason.
2. Fix the boxes.
3. Tap **Mark as fixed**.

The banner then says "Marked as fixed. Waiting for review." This also works offline.

## AI admin results

The AI admin is a model on the server that checks annotated images. It can verify an image, flag it, or fix boxes. When it has a result for the open image, a dark strip with a sparkle icon shows under the top bar. It does not show in classification batches.

The strip shows a short summary, for example "Flagged by AI, 2 wrong, 1 not sure". When you tap a box, it shows the result of that box. The eye button on the strip hides or shows the AI colours.

While the colours are on, each box has the colour of its result:

| Colour | Meaning |
|---|---|
| Green | correct |
| Red | wrong. The label says why, for example "should be person". |
| Yellow | not sure |
| Grey | no result |

A box that the AI admin deleted shows as a red dashed outline, with the label "...: deleted by AI".

The colours are hidden while you edit, and when the boxes changed after the AI admin checked the image.

Tap the strip to open the **AI admin** sheet. It shows:

1. The reason and a summary.
2. The selected box: its result, a **Suggested class** and a note. Or **Boxes to look at**: the wrong and unsure boxes.
3. **It thinks these have no box**: objects you may have missed.
4. **Changed by the AI admin**: boxes it deleted or changed.
5. **Tickets**: the tickets on this image and their state.

### Raise a ticket

A ticket tells a data admin that you think the AI admin is wrong.

1. Tap a red box, or a box the AI admin fixed. Open the **AI admin** sheet.
2. Tap **The AI admin is wrong, raise a ticket**. Or tap **Ticket** next to a change under **Changed by the AI admin**.
3. Under **Why is the AI admin wrong here?**, type a short reason, for example "this is a pothole, not a crack".
4. Tap **Send ticket**.

The app says "Ticket sent. A data admin will look at it." A ticket needs the network. You get a notification when it is answered.

Admins get other buttons in this sheet. See [Admin tools](/docs/android-admin#ai-admin-on-the-annotate-screen).

## Merge conflicts

A merge conflict happens when someone else (a person or the AI admin) changed the boxes of an image after you opened it, and you then saved your own boxes. The server refuses your save, so nothing is overwritten. Your boxes are kept on the phone.

You see it in these places:

- A message: "Someone else changed the boxes of this image. Open Merge conflict to pick a version." For an image that is not open, the message says it is marked in the image list.
- In the image list of My Work: the line "Merge conflict: open the image to pick a version".
- On the annotate screen: the save chip says **Conflict**, and a bar says "Boxes changed on the server." with a **Merge conflict** button.

To resolve it:

1. Tap **Merge conflict**. The sheet **Merge conflict** opens.
2. Tap **Mine (n)** or **Server (n)** to see each set of boxes on the image. The number is the box count.
3. Pick one:

| Button | What it does |
|---|---|
| **Keep mine** | Your boxes replace the server's boxes. |
| **Take theirs** | Your changes to this image are dropped. |
| **Keep both** | Both sets go on the image. Delete the doubles, then save. |

> **Note:** Admins cannot verify or flag an image with a merge conflict. Solve it first.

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
