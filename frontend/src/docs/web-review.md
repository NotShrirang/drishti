# Review, flags and quality checks

There are two ways to check the work in a batch:

1. **Review by a person.** An admin looks at an image and verifies it or flags it.
2. **Quality check by the computer.** It looks at every box and marks the ones that are blurry, pixelated or too small.

Only admins can verify, flag and run the quality check.

In detection projects, the AI admin can also check annotated images and verify or flag them. Its flags reach the annotator like flags from a person. See [AI Verification](/docs/web-ai-admin).

## Verify an image

Open the image in the annotate screen.

| How | What happens |
|---|---|
| Click the shield icon (**Verify Annotations**) | The image becomes Verified. You stay on the image. |
| Press `Ctrl+E` | The image becomes Verified, and the next image that is annotated and not verified opens. |

With Ctrl+E you can review a whole batch from the keyboard. When nothing is left, the screen says "All images verified! No more annotated images to verify."

Tips:

- On the batch page, set the **Status** filter to **Annotated** before you start. Then you only see images that wait for review.
- You can fix a box yourself before you verify.
- Verifying clears an old flag on the image.

## Skip an image

Use **Skip** on the annotate screen when there is nothing to annotate in an image, so it does not come up again.

- The image gets the status **Skipped** and the next image opens.
- It leaves the image list of the annotate screen, for annotators and for reviewers. It counts as done.
- Batch Detail still shows it. Set the status filter to **Skipped** to see only these images. Open one and click **Unskip** to put it back.

## Flag an image

1. Click the flag icon (**Flag as Wrong**).
2. Write what to fix in the text box. The annotator reads this text, so be exact: "The two cars on the left have no box."
3. Click **Flag as Wrong**.

The image status does not change. Only the review status becomes Flagged.

## The flag and fix loop

| Step | Who | What |
|---|---|---|
| 1 | Admin | Flags the image with a reason. |
| 2 | Annotator | Finds the image, reads the reason and fixes the boxes. |
| 3 | Annotator | Marks it as fixed: **Rectify** (web), **Mark as Rectified** (desktop), **Mark as fixed** (Android). |
| 4 | Admin | Opens the rectified image. Verifies it, or flags it again. |

**Where annotators find their flagged images**

| App | Where |
|---|---|
| Web | Batch page, **Issues** tab |
| Desktop | Batch, **Needs fixing** tab |
| Android | Batch, **Flagged** tab. Home also shows **Needs attention**. |

> **Note:** Annotators get no message when an image is flagged. Ask them to look at the Issues or Needs fixing tab every day.

**Where admins find rectified images**

The same tabs: **Issues** on the web, **Flagged** in the desktop and Android apps. Rectified images are marked "Rectified".

## Run the quality check

On the batch page, click **Validate**. The window **Validate Annotations** opens.

| Setting | Range | Default | Meaning |
|---|---|---|---|
| **Blur Threshold** | 10 to 200 | 50 | A box with less sharpness than this counts as blurry. A higher number finds more boxes. |
| **Pixelation Threshold** | 2 to 30 | 8 | A box with less detail than this counts as pixelated. |
| **Global Minimum Area** | 0.000001 to 5 (% of the frame) | 0.2 | A box smaller than this counts as too small. |
| **Per-class thresholds** | | Off | Set a different minimum area for each class. Useful when one class is always small. |

Click **Validate** to start.

**While it runs**

- A card shows "x / y", the current file, the number of issues so far, and a **Cancel** link.
- The check always covers **all** images of the batch, whatever filters are set.
- The check runs in your browser tab, one image at a time. **Keep the tab open.** If you close it, the check stops. If you open the batch page again within 1 hour, it continues.

**After it ends**

- A banner **Quality Issues Detected** shows the counts.
- The **QA Issues** tab appears.
- Each image tile shows its number of issues.
- In the annotate screen, boxes with an issue get a warning mark.

A new check replaces the old results.

## The QA Issues tab

| Filter | Choices |
|---|---|
| **Issue Type** | All Types, Blurry, Pixelated, Small Object |
| **Status** | All, Active, Suppressed |

Each row shows the issue type, the file name, the class, the quality score and the box size as a percent of the frame.

| Button | What it does |
|---|---|
| **View** | Opens the image in the annotate screen. |
| **Suppress** | You checked the box and it is fine. Add a note if you want, then click **Suppress Issue**. The issue stops counting against the annotator. |
| **Unsuppress** | Makes the issue active again. |

Suppressed rows show who suppressed them, when, and the note.

> **Warning:** When someone edits and saves an image, the quality results of that image are cleared, also the suppressed ones. Run **Validate** again to get new results.

## Read the QA numbers

- **Stats** tab of the batch: the table **Annotator QA Performance** shows okay, blurry, pixelated and small boxes for each annotator, and the error rate.
- **Users** page: the columns **QA Validated**, **QA Issues** and **Error Rate** show the same over all batches.
- **Analytics** page: **Quality Distribution** and **QA Issues by Annotator**.

A blurry or small box is not always the annotator's mistake. Some objects are far away or out of focus in the video. Use **Suppress** for those, so the error rate stays fair.
