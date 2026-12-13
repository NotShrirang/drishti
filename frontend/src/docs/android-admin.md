# Android app: admin tools

Data Admins, ML Engineers and Super Admins can run batches from the phone. All of these tools need the network.

## Review on the annotate screen

Admins see who the image is assigned to, and get these actions:

| Action | Where | What it does |
|---|---|---|
| **Verify this image** | Icon in the top bar | The image becomes Verified. |
| **Verify and go to next** | **More** menu | Verifies and opens the next image. |
| **Flag for the annotator** | **More** menu | Opens **Flag this image**. Write what needs fixing. |
| **Delete this image** | **More** menu | Moves the image to Trash. |

The app sends your box edits first, then the review action. If the edits cannot be sent, the action fails. Try again when the network is back.

### Skip an image

In the **More** menu of the annotate screen, tap **Skip: nothing to annotate**. The image gets the status **Skipped**, leaves the work lists of annotators and reviewers, and the next image opens. The batch page still shows it. Open a skipped image there and tap **Unskip this image** in the same menu to put it back.

## Batch actions

Open a batch. Quick buttons sit under the tiles: **Assign**, **Reassign**, **Classes**, **Check quality**, **Export**. The menu **Batch actions** has the same, plus **Mark completed** and **Delete batch**.

**Delete batch** is only for ML Engineers and Super Admins.

### Assign images

1. Tap **Assign**.
2. Pick a mode: **Equal**, **Fixed count**, **Percentage**, **Round robin** or **By speed**.
3. Tick the annotators.
4. Tap **Assign**.

You can also select images on the **Images** tab (long press), then tap **Assign to someone**.

### Move images between people

1. Tap **Reassign**.
2. Pick **From**: the person to take images from.
3. Leave **Only images not done yet** on, so finished work stays where it is.
4. Set **How many**.
5. Choose **To one person** or **Share out**.
6. Tap **Move**.

### Classes

Tap **Classes** to rename a class or change its colour, then tap **Save classes**.

This screen cannot add a class. Use **Labels** on the batch page of the web app for that.

### Check quality

1. Tap **Check quality**.
2. Set the sliders **Blur limit**, **Pixelation limit** and **Smallest box**. You can set limits per class.
3. Tap **Start check**.

> **Warning:** The phone runs the check, one image at a time. Keep the app open until it ends. **Stop** ends it early.

Results appear on the **QA issues** tab. The chips filter by kind (**Blurry**, **Pixelated**, **Too small**) and by state (**Open**, **Ignored**, **Both**). Tap a row to open the image. **Ignore this issue** means you checked the box and it is fine. **Show this issue again** undoes that.

### Export

1. Tap **Export**.
2. Type the **Export name**.
3. Pick **Which images**: **Whole batch**, **Annotated images**, **Verified images**, the filtered ones or the selected ones.
4. Optional: turn on **Keep it on the server only**.
5. Tap **Start export**, then **Download zip**.

The zip opens in the phone's browser. For what is inside, see [Export and download](/docs/web-export#what-is-in-the-export).

## Projects

Open **Projects** in the bottom bar.

| Action | Where | What it does |
|---|---|---|
| **New project** | Button on the Projects page | Asks for a name and creates an empty project. |
| **Rename** | **More** menu on a project card | Changes the name. |
| **Delete** | **More** menu on a project card | Deletes an empty project. Only ML Engineers and Super Admins. |
| **Move to project** | **More** menu on a batch card, or **Batch actions** inside a batch | Moves the batch to another project. |

A project that still has batches cannot be deleted. Move or delete its batches first. The default project cannot be deleted, but you can rename it.

## New batch

Open a project and tap **New batch**. The batch goes into that project. **New batch** on Home puts the batch into the default project. You can move it later.

1. Type the **Batch name**.
2. Choose **What are you adding?**: **Frames**, **Videos** or **R2 bucket**.
3. Choose **From where?**:
   - **Google Drive**: paste the **Google Drive link**.
   - **This phone**: pick a zip for frames. For videos pick an mp4, mov, avi, mkv, webm or zip file.
4. For **Videos** and **R2 bucket**: pick the **Model for the first boxes**, and set **Keep 1 frame in every** (1 to 60).
5. For **Frames**: optional **Class names**. Use **Paste list** or **Add class**.
6. For **R2 bucket**: fill in **Endpoint**, **Access key ID**, **Secret access key** and **Bucket name**, then tap **Connect and show folders**. The keys are used only for this import and are not saved.
7. Tap **Create batch**.

During an upload from the phone the app says "Uploading N%. Keep the app open." After that, a progress screen follows the import. Tap **Open batch** when it is ready.

The rules for zip files and label files are the same as on the web. See [Batches: create and import](/docs/web-batches#before-you-start).

## Users

The **Users** tab shows the role counts, **Annotator progress** and the list **Everyone**.

- **Add user**: first name, last name, **Username**, **Email (optional)**, **Password** (6 or more characters) and **Role**.
- Tap a user to open **Edit user**. The switch **Can sign in** turns the account on or off.

The app cannot reset the password of another user.

## Models

Drawer, **Models**. Each card shows the name, version, type, size and class names, with an on/off switch. Only models that are on can be picked for a new batch.

- **Upload model**: a `.pt` or `.onnx` file, with **Name**, **Version**, **Description (optional)** and **Class names, one per line**.
- The card menu has **Rename**, **Class names** and **Delete**.

See [Models and auto annotation](/docs/web-models) for how models are used.

## Analytics

Drawer, **Analytics**. Only for ML Engineers and Super Admins.

Pick the time with **Last**, and the point size with **One point per**. The charts: boxes drawn over time, images finished over time, activity by annotator, box quality, boxes per class, flagged images, batches, top annotators and quality by annotator.

## Trash

Drawer, **Trash**. A grid of deleted images.

- Tap an image for a full-screen view. Swipe to the next one. Pinch to zoom.
- Long press to select.
- **Restore** puts the images back in their batch.
- **Delete forever** is only for ML Engineers and Super Admins. It cannot be undone.

## My Work for admins

On **My Work**, admins get the button **Assign work**. It opens **Assign** or **Reassign** for a batch you pick.
