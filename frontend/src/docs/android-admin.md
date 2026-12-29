# Android app: admin tools

Data Admins, ML Engineers and Super Admins can run batches from the phone. All of these tools need the network.

## The Review tab

Data Admins and Super Admins have a **Review** tab in the bottom bar. ML Engineers do not. They have **Training** there.

The page shows the work waiting for you to check:

1. **Waiting for review**: one row per batch with annotated images that are not verified yet. The circle shows how many wait, and the row says how old the oldest one is. Tap the row to open annotate on those images.
2. A **N flagged** chip on a row opens the images of that batch that were flagged back to annotators.
3. **Tickets against the AI admin (n)**: open tickets that annotators raised. Each row shows the reason, who raised it, the file name and the age. Tap a row to open the image. The AI admin sheet there has the ticket.

When nothing waits, the page says "All checked".

## Review on the annotate screen

Admins see who the image is assigned to, and get these actions:

| Action | Where | What it does |
|---|---|---|
| **Verify this image** | Icon in the top bar | The image becomes Verified. |
| **Verify and go to next** | **More** menu | Verifies and opens the next image. |
| **Flag for the annotator** | **More** menu | Opens **Flag this image**. Write what needs fixing. |
| **Delete this image** | **More** menu | Moves the image to Trash. |

The app sends your box edits first, then the review action. If the edits cannot be sent, the action fails. Try again when the network is back. If the image has a merge conflict, solve it first. See [Merge conflicts](/docs/android-annotate#merge-conflicts).

### AI admin on the annotate screen

When the AI admin has a result for the image, tap the AI strip under the top bar to open the **AI admin** sheet. Annotators see the same sheet. See [AI admin results](/docs/android-annotate#ai-admin-results). Admins also get these buttons:

| Button | What it does |
|---|---|
| **Delete this box** or **Change class to ...** | Applies the AI admin's fix to the selected wrong box. |
| **Ignore, the box is fine** | The result of this box no longer counts. **Undo ignore** takes that back. |
| **Apply N fixes** | Applies every fix the AI admin suggests on this image. |
| **Revert AI changes here** | Undoes all changes the AI admin made to this image. |
| **Take back** | Next to one change under **Changed by the AI admin**. Undoes only that change. |

These buttons show only when the result is for the boxes as they are now. "Test run: this result changed nothing yet." means the AI admin runs as **Test run** in this batch. Verify or flag the image with the normal buttons.

### Skip an image

In the **More** menu of the annotate screen, tap **Skip: nothing to annotate**. The image gets the status **Skipped**, leaves the work lists of annotators and reviewers, and the next image opens. The batch page still shows it. Open a skipped image there and tap **Unskip this image** in the same menu to put it back.

## Batch actions

Open a batch. Quick buttons sit under the tiles: **Assign**, **Reassign**, **Add data**, **Classes**, **Check quality**, **AI admin** and **Export**.

The menu **Batch actions** (three dots at the top) has:

| Item | What it does |
|---|---|
| **Assign images** | Same as **Assign**. |
| **Move images between people** | Same as **Reassign**. |
| **Edit classes** | Same as **Classes**. |
| **Check quality** | Runs the quality check. |
| **Export** | Makes a zip of the batch. |
| **Add data** | Adds more images or videos to this batch. |
| **AI admin** | Sets what the AI admin does in this batch. |
| **Make classification data** | Cuts the boxes out as small images for a classification project. |
| **Move to project** | Moves the batch to another project. |
| **Mark completed** | Marks the batch as done. |
| **Delete batch** | Only for ML Engineers and Super Admins. |

Some items do not always show:

- **Add data** is hidden while the batch is busy or after it failed.
- **AI admin** and **Make classification data** are only for detection batches (boxes).
- **Mark completed** is hidden when the batch is already completed.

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

### Add data

1. Tap **Add data**. The **Add data** page opens.
2. Pick the images or videos, the same way as for a [new batch](#new-batch). The batch name is already set.
3. Leave **Skip images whose file name is already in this batch** on, so you get no doubles.
4. Tap **Add data**.

A bar on the batch page shows "Adding data: ..." while the server works. When it is done, the app says "The new data is in the batch". If it fails, the bar says "Adding data failed" with the reason. Tap the cross to hide it.

### AI admin for a batch

Tap **AI admin** to set what the AI admin does in this batch:

| Mode | What it does |
|---|---|
| **Off** | The AI admin does not look at these images. |
| **Test run** | It checks images and shows you its results. It changes nothing. |
| **Live** | It verifies and flags images by itself. |

Below the modes you can write the labelling rules the AI admin reads. **A line per class** adds one line for each class. Tap **Save rules**. If the AI admin was paused for the whole project, a note says why, with a **Resume** button.

### Make classification data

This cuts each box out of the images and saves it as one small image with the class of the box. The crops go into a new batch of a classification project.

1. Tap **Make classification data**.
2. Pick the batches and which images to use.
3. Pick where the boxes come from: **Use the boxes that are on the images**, or **Run a model to find the boxes** (with **Model** and **Confidence**).
4. Set the **Padding**: how much of the box size is added on each side.
5. Tap **Preview** to see a few sample crops.
6. Pick the **Project**, or **A new classification project**.
7. Under **The class of a crop is**, pick **Final** or **A first draft**.
8. Tap **Make crops**. Then **Watch the progress**.

The **Projects** page also has this button for a project with detection batches. For more about crops, see [Classification data from boxes](/docs/web-crops).

### Move images to another batch

1. On the **Images** tab, long press to select images.
2. Tap **Move to another batch** in the bar at the bottom.
3. Pick **Existing batch** and choose one, or **New batch** and type the **Name of the new batch**.
4. Tap **Move to ...** or **Make batch and move**.

Boxes, status and the assigned annotator move with each image. When moving to an existing batch, classes are matched by name, and an image whose file name is already in the other batch stays where it is. The message after the move has an **Open** button for the other batch.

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
- Tap a user to open **Edit user**.
- **Deactivate user** (in **Edit user**): the person can no longer sign in and leaves every list. Their finished work stays. You can also unassign their open images, so someone else can annotate them. Only the server's admin panel can make the account active again.
- Admins can change annotators and themselves. Only a Super Admin can change another admin, or change a role.

The app cannot reset the password of another user.

## Team dashboard

On **Home**, tap **Team dashboard**. It shows, most urgent first:

1. **Needs a decision**: people who run out of work, the review queue, flagged images and failed imports. Or "Nothing needs you right now".
2. **Today, person by person**: each person with one cell per hour (the images finished in that hour), their pace against their usual pace, and the work they have left.
3. **Open work**: per project and batch, with a bar per stage.
4. **Last 14 days**: images annotated and verified per day.

## AI Verification

Drawer, **AI Verification**. For all admins. The AI admin uses a judge model (a model that checks the boxes) to check annotated images and mark every box.

- At the top: what the AI admin does right now, and the **Judge model** switch to turn it on or off.
- Then a card with the image it checks now. When its result comes in, the boxes turn green, red or yellow, and the card moves into the list below.
- **Results**: the checked images. The chips filter by result: **All**, **Verified**, **Flagged**, **Recheck**, **Similar**. You can also pick a batch. Each row says **Live** or **Test run**. Tap a row to open the image with the AI admin sheet. **Load older** shows more.

Buttons in the top bar:

| Button | What it does |
|---|---|
| **Projects and batches** (sliders icon) | Set the mode (**Off**, **Test run**, **Live**) and the rules of each batch. |
| **Check again** (in **More**) | Checks images again. |
| **Undo AI changes** (in **More**) | Undoes changes the AI admin made. |
| **Apply all verified** (in **More**) | Applies the AI admin's "verified" results. |

If the list says "Nothing checked yet", turn the judge model on, then set a batch to **Test run** under **Projects and batches**.

For how the AI admin works, see [AI Verification (AI admin)](/docs/web-ai-admin).

## Training

ML Engineers open **Training** in the bottom bar. Super Admins open it from the drawer. The page trains models on the verified data of your projects.

- The **Compute** card shows the state of the training machine.
- **Jobs** and **Runs** switch the list. A job saves which data, model and settings to train with. Each start of a job is a run.
- **New job** makes a job.
- **Compare runs** (or **Compare**) shows the runs of one project, epoch by epoch.

**A job**: **Run now**, **Edit**, **Clone**, its **Runs** and its **Settings**.

**A run**: the **Steps**, **Charts**, **Validation**, **Plots**, **Log**, **Data snapshot** and **Settings**. The buttons:

| Button | What it does |
|---|---|
| **Stop** | Stops a run that is working. |
| **Run again** | **Continue from the last checkpoint**, **Same settings, new data snapshot**, or **Same settings, same data**. |
| **Add to Models** | Copies the **Best epoch (best.pt)** or the **Last epoch (last.pt)** to Models. The copy stays when the run is deleted. |
| **Validate** | Tests the model. |
| **Files** | The files of the run. |

The lists reload by themselves while a run works. You get a notification when a run is done or failed. For the job settings, see [Model training](/docs/web-training).

## Models

Drawer, **Models**. Each card shows the name, version, type, size and class names, a **Detection** or **Classifier** tag, and an on/off switch. Only models that are on can be picked for a new batch.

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

Admins have no My Work tab. They find **My Work** in the drawer, under **Manage**, for the few images assigned to them. There, admins get the button **Assign work**. It opens **Assign** or **Reassign** for a batch you pick.
