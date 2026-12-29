# AI Verification (AI admin)

The AI admin is a program that checks annotated images by itself, the way a human reviewer does. It looks at every box and says if the box is correct. For each image it gives a result: verified, flagged with a reason, or "needs a human".

It works on **detection projects** only (boxes). Classification projects are not checked.

It never deletes an image. It never changes a box by itself. A box fix always needs a click from an admin.

## Who can use it

| Who | What they get |
|---|---|
| Admins (Data Admin, ML Engineer, Super Admin) | The **AI Verification** page in the sidebar. They switch the AI admin on, read its results, apply its fixes and decide tickets. |
| Annotators | No page. They see the AI admin's tags and colours on their own images when it sent an image back to them, and they can raise a ticket. See [What annotators see](#what-annotators-see). |

## How it checks an image

1. It only takes images that are **Annotated** and that nobody verified or flagged yet. It never checks an image a person already reviewed.
2. Simple rule checks run first. For example: a box outside the image, a box of zero size, the same box drawn twice, or a class that is not in the batch.
3. For frames cut from a video, it follows each object over the frames before and after. A box that is missing in one frame, or that changes class, makes it look closer.
4. A "judge model" (an AI model that can read pictures) looks at the frame and its boxes and gives a result for each box.
5. A frame that looks almost the same as a frame it already checked gets the same result. This is shown as "Verified by similarity".

If the model or the picture fails, the image is not judged. It is tried again later, and no annotator is blamed.

## Start in 3 steps

The page shows these steps in the box **How to use this page**. Close it with the X. Click **How to use** in the top bar to show it again.

1. **Turn the judge model on.** Use the **Judge model** switch at the top. The first start takes a few minutes.
2. **Set a batch to "Test run".** Click **Projects and batches**, open a project and switch on the batches you want.
3. **Review the results and apply them.** Click an image, then a box. When you trust the results, set the batch to **Live**.

## The top bar

| Item | What it does |
|---|---|
| **Judge model** switch | Turns the judge model on or off. While it is off, nothing is checked. The chip next to it shows the state: Off, Waiting for a GPU, Starting, On, Stopping or Failed. Hover over it to see which graphics card (GPU) of the server it uses. |
| **Projects and batches** | Opens a window where you switch the AI admin on per batch and write the labelling rules. See below. |
| **How to use** | Shows the 3 steps again. Only visible after you closed them. |
| **Check again** | Makes the AI admin check a project or a batch again from the start. See [Check again](#check-again). |
| **Revert AI changes** | Puts images back to how they were before the AI admin changed them. See [Revert](#revert-ai-changes). |

Under the top bar, one sentence says what is going on now. For example "Checking ... 40 images wait, about 12 per minute." or "The AI admin is off. Turn the judge model on to start." Warnings in amber or red boxes appear below it, for example when the flag rate is much higher than normal.

## Switch it on per batch

The AI admin is switched on **per batch**, because the classes and the labelling rules can differ between the batches of one project.

1. Click **Projects and batches**. The window lists every detection project.
2. Click the batch count under a project (for example "4 batches") to open its list.
3. Each batch has a switch with three choices:

| Mode | What happens |
|---|---|
| **Off** | The AI admin does not look at the batch. A new batch starts as Off. |
| **Test run** | It checks images and shows you its results. It changes nothing. |
| **Live** | It verifies and flags images by itself, under the name AI Admin. Annotators get its flags like flags from a person. |

A project with more than one batch also has an **All batches** switch. It sets every batch of the project at once.

When you pick **Live**, a window asks "Go live on ...?". Click **Go live** to confirm.

> **Note:** Always start with **Test run**. Look at the results for a while. Go Live only when you trust them.

**Auto pause.** If most of the recent live results of a project are flags, the AI admin pauses its live work on that project. A red box in **Projects and batches** says why. Click **Resume** to start it again.

## Labelling rules

The labelling rules tell the judge model how a batch is labelled. They are plain text, at most 3,000 characters.

| Where | When it is used |
|---|---|
| **Rules** next to a batch | For that batch only. |
| **Rules for batches without own rules** under a project | For every batch of the project that has no rules of its own. You can leave it empty. |

Write the classes and what counts as each one. For example: "pothole: a hole with a clear edge and depth. Not: a flat dark stain." Click **Save rules**.

A batch with its own rules shows "own rules" under its name.

## The Review tab

The **Review** tab shows the images the AI admin checked. It has three parts.

| Part | What it shows |
|---|---|
| Left | The checked images, newest first. The list grows while the AI admin works. |
| Middle | The image with its boxes, coloured by the result. **Newer** and **Older** move through the list. |
| Right | What the AI admin says about the image and the box you clicked, and the buttons to act on it. |

**Filters on the left**

- **All**, **Verified**, **Flagged**, **Recheck**. Each shows its count. "Recheck" means the AI admin was not sure, or it asks for a human.
- A project list, when there is more than one detection project.
- **Follow** jumps to the newest image as the AI admin works. Choose **Slow** or **Normal** for how long each image stays on screen. Click an image to stop following.
- **Apply all verified**. See [Apply all verified](#apply-all-verified).

**Full screen.** The button at the top right of the picture fills the whole window with the review view. Click it again to go back.

**Below the tabs** there are two folds:

- **Numbers**: what the AI admin did (images checked, results you accepted, boxes fixed, fixes reverted) and, per annotator, the boxes it fixed, the images it flagged and the tickets.
- **Does it agree with your reviewers?**: when your reviewers also verified or flagged images it checked, this shows how often both agree. "When it verifies, is it right?" is the most important number before you go Live.

## Box colours

| Colour | Meaning |
|---|---|
| Green | The box is correct, its fix was applied, or you ignored its result. |
| Red | Wrong class, a box in the wrong place, or not an object. |
| Yellow | The AI admin is not sure. |
| Red outline with "deleted" | A box that an applied fix deleted. |

A short tag next to the class name says more, for example "should be car", "not an object" or "fixed".

If someone changed the boxes after the AI admin checked the image, its colours no longer fit. The page says so. Use **Check again** for a new result.

## Act on a result

Click a box to see its result on the right. Then choose:

| Button | What it does |
|---|---|
| **Change class to ...** | Changes the class of the box to the one the AI admin suggests. |
| **Delete this box** | Deletes a box that is not an object. |
| **Ignore, the box is fine** | You think the box is correct. It turns green. **Undo ignore** brings the result back. |
| **Revert this fix** | Takes back a fix you applied on this box. |

For the whole image:

| Button | What it does |
|---|---|
| **Apply N fixes** | Applies every fix the AI admin has for this image. |
| **Verify this image** | Verifies the image under the name AI Admin. It only works when no box is still red. |
| **Send to annotator** | Flags the image. The text box starts with the AI admin's reason. Change it if you want, then click **Flag and send**. |
| **Revert all AI changes on this image** | Takes back every fix and the verify or flag on this image. |
| **Open in the annotation screen** | Opens the image in the normal annotate screen. |

Some results have no automatic fix:

- A box in the wrong place. Send the image to the annotator.
- A wrong class that does not exist in the batch.
- **Objects it thinks are missing**. The AI admin lists them, but it cannot draw boxes. Send the image to the annotator if it is right.

**How it decided** at the bottom shows the steps of the judge model, for example "Zooms into box 3" or "Looks at the previous frame".

Every change you accept is saved under the name AI Admin, together with the name of the admin who accepted it.

## Apply all verified

**Apply all verified** verifies, in one go, every image that the AI admin called verified in a test run.

1. Choose a project. Type a batch id if you want only one batch. Leave it empty for all batches.
2. Click **Count**. It says how many images will be verified.
3. Click **Verify N images**.

Images that a person reviewed or changed since are left alone. You can take this back with **Revert AI changes**.

## Check again

**Check again** makes the AI admin forget its results and check the images from the start. Use it after you change the labelling rules.

1. Choose a project. Type a batch id if you want only one batch.
2. Click **Count**.
3. Click **Check N images again**.

What happens:

- Its old results for these images are removed from the list.
- Images it verified or flagged in Live mode are put back first.
- Images that a person reviewed are left alone.
- If the batch is Off, nothing is checked until you set it to Test run or Live.

## Revert AI changes

**Revert AI changes** puts images back to how they were before the AI admin verified, flagged or fixed them.

1. Choose a project. You can also give a batch id and a time range (**From** and **To**).
2. Click **Count**. It says how many images the AI admin changed.
3. Click **Revert N images**.

Images that a person changed since are skipped. The AI admin does not check a reverted image again unless its boxes change.

> **Warning:** Revert does not stop the AI admin. It keeps working on other images. Set the batch to **Off** or **Test run** first if it should stop.

Test run results change nothing, so there is nothing to revert for them.

You can also revert smaller parts:

| What | Where |
|---|---|
| One box fix | **Revert this fix** on the box, or **Revert** in the list **Applied fixes** |
| One image | **Revert all AI changes on this image** |
| A batch or a time range | **Revert AI changes** in the top bar |

## On the annotation screen (admins)

Admins also see the AI admin's results in the normal annotate screen, on every image it checked.

- The boxes have the same colours: green, red and yellow.
- A dark panel **AI Admin** sits at the top right of the picture. It shows the reason, the result for the box you click, and the objects it thinks are missing.
- The eye button in the panel hides or shows the AI colours. The arrow folds the panel.
- In the panel you can use **Change class to ...**, **Delete this box**, **Ignore, the box is fine**, **Apply N fixes**, **Revert AI changes here** and **Take back** (for one fix).
- To verify or flag, use the normal shield and flag buttons at the top. When the AI admin flagged the image, the flag text box starts with its reason.

> **Note:** Save your own changes first. The fix buttons wait until there are no unsaved edits.

The top bar and the image tiles on the batch page show a blue tag:

| Tag | Meaning |
|---|---|
| **Verified by AI Admin** | The AI admin verified the image. |
| **Flagged by AI Admin** | The AI admin flagged the image. The flag reason starts with "AI admin:". |
| **Fixed by AI Admin** | An applied fix changed a box on the image. |
| **Disputed** | An annotator raised a ticket on the image that is still open. |

On the batch page, a violet "AI" marker and a violet border show the images the AI admin is checking right now.

## Tickets

An annotator who thinks the AI admin is wrong can raise a ticket. Admins decide tickets in the **Tickets** tab. The tab shows the number of open tickets.

1. Choose **Open** or **Closed**.
2. Each ticket shows who raised it, what it is about (a fixed box, a box, or the image) and the reason.
3. Click the file name to see the image in the Review tab.
4. Write a note for the annotator if you want.
5. Click **The annotator is right** or **The AI admin is right**.

"The annotator is right" takes back what the AI admin did here: the fix of the box, or else the flag. In both cases the annotator gets a notification with the result and your note.

## What annotators see

Annotators do not see test run results. They see the AI admin's work only on an image it sent back to them: an image it flagged, an image with an applied fix, or an image with an open ticket.

| Where | What |
|---|---|
| Batch page | The blue tags on the image tiles. Flagged images are on the **Issues** tab, like a flag from a person. |
| Annotate screen | The blue tag in the top bar, the box colours and the **AI Admin** panel. |
| Notifications (bell in the sidebar) | A message when the AI admin fixed one of their boxes, and when a ticket is closed. Click a message to open the image. The bell also shows how many of their boxes the AI admin fixed, how many images it flagged, and their tickets. |

**Raise a ticket**

1. Open the image. Click the red or fixed box.
2. Click **The AI admin is wrong, raise a ticket**. For an applied fix, you can also click **Raise a ticket** next to it in the list **Fixed by AI Admin**.
3. Write why. Click **Send ticket**.

The image becomes **Disputed** until an admin decides. The panel shows "A data admin will look at your ticket."

To fix a flagged image, do the same as for a flag from a person. See [the flag and fix loop](/docs/web-review#the-flag-and-fix-loop).

The desktop and Android apps also show the AI colours on these images, and annotators can raise tickets there too.

## Use it from Claude

Admins can also turn the judge on and off, set the mode and rules of a batch, and start a new check from Claude. See [Use Drishti from Claude (MCP)](/docs/mcp).
