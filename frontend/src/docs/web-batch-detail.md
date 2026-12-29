# Inside a batch

Open a project on the **Projects** page, then click a batch to open it. The link at the top left shows the project name and goes back to its batch list. This page is where an admin runs the batch.

## Buttons at the top

| Button | What it does | Who |
|---|---|---|
| **Back** | Returns to the batch list. | Everyone |
| **Start Annotating** | Opens the annotate screen at the first image of the batch. | Everyone |
| **Assign** | Gives all or some of the unassigned images to annotators, and shows how long each person will take. See [Assigning work](/docs/web-assign#assign-images). | Admins |
| **Reassign** | Moves images from one annotator to others. | Admins |
| **Labels** | Edits the classes of the batch. | Admins |
| **Add data** | Adds more images or videos to this batch. See [Add data to a batch](/docs/web-batches). | Admins |
| **Validate** | Runs the quality check. See [Review](/docs/web-review). | Admins |
| **Download** | Exports the batch, or a part of it (a percent or a size limit). See [Export](/docs/web-export). | Admins |
| Green tick (**Mark Completed**) | Sets the batch status to Completed. | Admins |
| Red bin (**Delete Batch**) | Moves the batch to Trash. | ML Engineers, Super Admins |

> **Warning:** **Mark Completed** acts at once. It does not ask first, and there is no button to undo it.

## Count cards

**Total** (annotators see **Assigned**), **Inferred**, **In Progress**, **Annotated**, **Verified**. See [image status](/docs/workflow#image-status) for the meaning.

Annotators see only their own images and their own counts.

## The tabs

There are up to four tabs: **Stats**, **Images**, **QA Issues** and **Issues**. The page opens on **Images**.

### Images

This tab shows the images as a grid. It loads 20 at a time. Scroll down to load more.

Each tile shows the status, the annotator, the number of quality issues, the file name, the size, and the number of boxes (or "Empty").

**Filters**

| Filter | Choices |
|---|---|
| **Assignment** | All, Assigned, Unassigned |
| **Annotator** | One annotator |
| **Status** | All, Inferred, In Progress, Annotated, Verified |
| **Boxes** | 0, 1-5, 6-10, 11-20, 21+ |
| **Quality** | Has Issues, No Issues |
| **Class Labels** | Tick classes. An image matches when it has **any** of the ticked classes. |

**Clear** resets the filters. On a phone, the filters are under **Filters & Sort**.

The filters are kept in the address of the page. So you can copy the link and send a filtered view to a colleague.

**Open an image**

Click a tile to open it in the annotate screen. The filters go with it. So **Next** and **Previous** stay inside the filtered set, and **Back** returns to the same filtered grid.

**Select images**

1. Tick the checkbox on tiles, or click **Select All**. Select All takes every image that matches the filters, also the ones that are not loaded yet.
2. Then use one of these:
   - **Assign Selected** (admins): pick an annotator. All selected images go to that person.
   - **Move** (admins): moves the selected images to another batch. See below.
   - **Delete**: moves the selected images to Trash, after a confirm.

Changing a filter clears the selection.

**Move images to another batch**

1. Select the images and click **Move**.
2. Choose where they go:
   - **Existing batch**: pick the batch in the list. Batches of this project come first. You can search by batch or project name.
   - **New batch**: type a name. The batch is made in the same project, with the class list of this batch. The name must not be used by another batch of the project.
3. Click **Move to ...** or **Create batch and move**. A message at the bottom tells how many images moved, with a link to the other batch.

What moves with an image:

- Its boxes, its status (not started, annotated, verified and so on), and review marks.
- The assigned annotator. The image stays in that person's work, now in the other batch.

Rules:

- **Classes are matched by name.** If the other batch has no class with that name, the class is added there.
- **Same file name:** if the other batch already has an image with that file name, the image is skipped and stays where it is.
- **Same kind only:** box batches and classification batches can not be mixed.
- A batch that is still importing is not in the list.
- If the other batch was **completed** and it gets unfinished images, it goes back to **in progress**.
- There is no undo button. To undo, open the other batch, select the images and move them back.

### Stats

- **Instance Distribution Histogram**: a bar chart of boxes per class, with the total number of boxes and classes. The chart toolbar can save it as a PNG.
- **Annotator Progress & Performance** (admins): assigned, annotated, verified and pending images per annotator, average time per frame, total boxes, and speed in boxes per second. These numbers are for this batch only. A batch has one task, so box and classification speeds are never mixed here.
- **Annotator QA Performance** (admins, only when quality issues exist): boxes that are okay, blurry, pixelated or small, and the error rate per annotator.

### QA Issues

This tab only appears after the quality check found problems. See [Review, flags and quality checks](/docs/web-review#the-qa-issues-tab).

### Issues

This tab is titled **Flagged Annotations**. It lists the images that an admin flagged as wrong, and the ones the annotator has fixed since. See [the flag and fix loop](/docs/web-review#the-flag-and-fix-loop).

## Delete a batch

1. Click the red bin icon. The window **Move Batch to Trash** opens.
2. Click **Move to Trash**.

All images of the batch go to Trash and the batch disappears from the list. To bring it back, restore any of its images from [Trash](/docs/web-trash).
