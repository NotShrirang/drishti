# Desktop app: review for admins

Data Admins, ML Engineers and Super Admins get extra tools in the desktop app: verify, flag, the quality check and batch stats.

Admins see all batches and all images. They can also edit boxes like an annotator.

## Verify and flag

Open an image. The right panel shows who the image is assigned to, and a **Review** box.

| Button | What it does |
|---|---|
| **Verify** | The boxes are correct. The image becomes Verified. |
| **Flag…** | Opens **Flag as wrong**. You must give a reason. |
| **Verify & Next (Ctrl+E)** | Verifies, then opens the next image on this page that is annotated and not verified. |

Verify and Flag save your box edits first. They also work offline, and are sent later.

If someone else changed the image before your review arrived (for example, another admin verified it), the server refuses your review. The app shows the image as it is now, with a message that says who changed it. See [When someone else changed the image first](/docs/desktop-annotate#when-someone-else-changed-the-image-first).

### Flag with a reason

1. Click **Flag…**.
2. Click a quick reason, or type your own:
   - "Missing boxes"
   - "Wrong class"
   - "Boxes not tight"
   - "Extra boxes on nothing"
   - "Duplicate boxes"
3. Click **Flag**.

The annotator sees your text on the image, so say exactly what to fix.

### Review a batch fast

1. Open the batch.
2. Set the **Status** filter to **Annotated**.
3. Open the first image.
4. For each image: press `Ctrl+E` if it is correct. Click **Flag…** if it is not.

**Verify & Next** only looks at the current page of 100 images. At the end of a page, go back to the list and open the next page.

### Skip an image

Use **Skip & Next** (Ctrl+K) when there is nothing to annotate in an image, so it does not come up again.

- The image gets the status **Skipped** and the next image opens.
- It leaves the annotators' lists and your own review list. It counts as done.
- To see skipped images, set the **Status** filter to **Skipped**. Open one and click **Unskip** to put it back.
- The Stats tab still counts them, as "Skipped".

## AI admin results

When the AI admin has checked an image, admins see the same blue **AI admin** box and box colours as annotators. See [AI admin results](/docs/desktop-annotate#ai-admin-results). In the image list, a blue **AI** mark next to the review state shows the images it flagged, verified or fixed, and images with a ticket.

The desktop app only shows these results. To apply or undo the AI admin's fixes, answer tickets, or change its settings, use the web app.

## Merge conflicts

Admins can get merge conflicts too, for example when an annotator and an admin edit the same image. They work the same as for annotators. See [Merge conflicts](/docs/desktop-annotate#merge-conflicts).

## The Flagged tab

It lists flagged and rectified images of all annotators.

- **Flagged**: the annotator has not fixed it yet.
- **Rectified**: the annotator fixed it. Open it, then verify it or flag it again.

## The Stats tab

### Check quality

The quality check looks at every box in the batch and marks boxes that are blurry, pixelated or too small.

1. Click **Check quality**.
2. Confirm with **Start**. Old results are replaced.
3. A bar shows "done/total images" and the number of problem boxes. **Stop** ends it early.

> **Warning:** The app runs the check itself, one image at a time. Keep the app open and stay signed in. Closing the app or logging out stops the check. Only one check runs at a time.

### The numbers

- **Images**: counts for Not started, In progress, Annotated, Verified.
- **Boxes**: total, Okay, Blurry, Pixelated, Too small, Not checked, and the issue rate.

**Annotator QA performance**

Columns: Annotator, Images, Boxes, Okay, Blurry, Pixelated, Small, Issues, Error rate. Click **Show** on a row to open the Images tab with that person's images that have issues.

**Annotator progress**

Columns: Annotator, Assigned, Done, Verified, Pending, Progress, Per image, Per box, Boxes made, Time spent.

**Classes**

Columns: Class, Boxes, Images.

Stats can take a while to load on a big batch.

## The QA Issues tab

It lists the boxes that failed the quality check.

| Filter | Choices |
|---|---|
| **Kind** | All kinds, Blurry, Pixelated, Too small |
| **Show** | Open, Marked okay, All |

| Button | What it does |
|---|---|
| **Open** | Opens the image. |
| **Mark okay** | You checked the box and it is fine. You can add a note. The issue stops counting against the annotator. |
| **Reopen** | Makes the issue open again. |

If the tab is empty, run **Check quality** on the Stats tab first.

## What needs the web app

The desktop app cannot create batches, edit classes, assign images, export or manage the AI admin. Use the web app for those. See [How a batch moves from start to end](/docs/workflow).
