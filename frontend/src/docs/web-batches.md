# Projects and batches

A **project** is a group of batches. Every batch belongs to one project. The **Projects** page in the sidebar is the starting point.

## The project list

Each card shows the project name, its description, and four numbers: **Batches**, **Images**, **Done** (annotated + verified + skipped) and **Verified**. The bar shows **Annotation Progress** as a percent.

Click a card to open the project and see its batches.

Annotators only see projects in which images are assigned to them. The numbers on their cards count only their own images.

## Create, rename and delete a project

Only admins see these controls.

1. **Create**: click **New Project**, type a name and an optional description, then click **Create Project**. Two projects cannot have the same name.
2. **Rename or change the description**: hover over the card and click the pencil icon. The same pencil is next to the project name inside the project.
3. **Delete**: hover over the card and click the bin icon. Only ML Engineers and Super Admins see it. A project can only be deleted when it has no batches. Move or delete its batches first.

The project called **General** is the default project. All batches that existed before projects were added are in it. Batches created by an old version of an app also go there. You can rename it, but you cannot delete it.

## The batch list

Open a project to see its batches. **All projects** at the top goes back to the project list.

Each card shows:

- Up to 3 sample images, the batch name and "by" the creator.
- The status badge. See [batch status](/docs/workflow#batch-status).
- **Images**, **Done** (annotated + verified), **Pending**, and **QA Issues** if there are any.
- **Annotation Progress** as a percent.

Click a card to open the batch. See [Inside a batch](/docs/web-batch-detail).

To rename a batch, hover over the card and click the pencil icon. Press Enter to save or Escape to cancel. Only Data Admins and ML Engineers see the pencil.

While a batch is importing, the card shows the progress text. Hover and click **View** to open the progress window again. A failed batch shows its error text on the card.

Annotators only see batches in which images are assigned to them.

## Move a batch to another project

1. Hover over the batch card and click the folder icon next to the pencil.
2. Pick the project under **Move to**.
3. Click **Move**.

Only the project changes. The images, boxes and assignments stay as they are.

## Before you start

1. **Data comes from your PC or from a Google Drive link.** From your PC you can upload loose images, label files, videos, zips, or a whole folder.
2. **Image types**: .jpg, .jpeg, .png, .bmp, .webp.
3. **Upload size**: each file can be up to 60 GB. See [Upload files from your PC](#upload-files-from-your-pc).
4. **Google Drive items must be shared as "Anyone with the link".**
5. **Video batches can use a model.** Upload one on the **Models** page first. See [Models](/docs/web-models). You can also switch the model off, see below.

## Create a batch

Open the project that should hold the batch, then click **New Batch**. The new batch goes into that project. The window **Create New Batch** has three tabs.

### Tab 1: Annotated Frames

Use this for images. They may already have YOLO label files, or have no labels at all.

1. Type the **Batch Name**.
2. Choose the **Source Type**:
   - **Google Drive Link**: a link to a folder or a zip file.
   - **Direct Upload**: drop or pick images, label files and zips from your PC. See [Upload files from your PC](#upload-files-from-your-pc).
3. Optional: fill in **Class Labels**. There are three ways:
   - **Manual**: type each name and pick a colour.
   - **Upload**: pick a `classes.txt` file.
   - **Paste**: paste the names into the text box.

   Write one name per line. The first line is class 0, the second is class 1, and so on.
4. Click **Download & Create**.

**How label files are read**

- A label file must be in the same folder as its image, with the same name and `.txt`. Example: `frame_001.jpg` and `frame_001.txt`.
- A separate `labels/` folder is **not** read.
- A class is only created when its number appears in at least one label file. Numbers with no name become "Class_0", "Class_1" and so on.
- A zip with no label files gives a batch with **no classes**. Add them afterwards with **Labels** on the batch page. Annotators cannot draw boxes until the batch has classes.

### Tab 2: Raw Videos

Use this for videos. The server cuts them into frames, and a model draws the first boxes.

1. Type the **Batch Name**.
2. Choose the source:
   - **Google Drive Link**: a folder, a zip file or one video.
   - **Direct Upload**: drop or pick one or more videos, or zips of videos.
3. Leave **Run a model on the frames** on and pick the **YOLO Model for Inference**. Only active models are listed. If the list is empty, click **Go to Models** and upload one.
   - **To import with no model, switch Run a model on the frames off.** Frames then come in with no boxes, as not started images, and annotators draw every box. The import is faster and needs no model. For a new batch you can fill in **Class Labels** in the same window, or add them later.
   - The switch is the same in **Add data**, and in the **Cloudflare R2** tab.
4. Set **Extract Every N Frames**. The default is 20. For a 30 fps video, 30 means one frame per second. A smaller number gives more frames.
5. Click **Process Videos**.

The classes of the batch come from the class names of the model.

### Tab 3: Cloudflare R2

Use this to import videos from a Cloudflare R2 bucket (cloud storage).

1. Fill in **Endpoint**, **Access key ID**, **Secret access key** and **Bucket name**. The keys are used only for this import. They are not saved.
2. Click **Connect and show folders**.
3. Tick the folders you want. Click a folder name to open it. **Use this whole folder** takes the folder with all its sub-folders.
4. Pick the model and set **Extract Every N Frames**, as in tab 2.
5. Click **Import & Process**.

All the folders you tick go into one batch. Only videos are imported: .mp4, .avi, .mov, .mkv, .flv, .wmv, .webm.

## The progress window

After you create a batch, a window shows the steps.

| Batch type | Steps |
|---|---|
| Images | Upload or Download, Extract, Process, Ready |
| Videos | Download or Upload, Split, Inference, Finalize, Done |
| R2 | Download, Split, Model, Save |

- You can close the window. The import keeps running on the server.
- Video batches show **View partial results** as soon as some frames are ready.
- When it ends, click **View Batch & Start Annotating**.
- If it fails, the window shows the error text.

## Upload files from your PC

With **Direct Upload** you can drop files on the window, or click the drop area to choose them. You can drop many files at once, and you can drop a folder.

| Tab | Files it takes |
|---|---|
| Annotated Frames | Images (`.jpg`, `.jpeg`, `.png`, `.bmp`, `.webp`), their `.txt` label files, and zips of both |
| Raw Videos | Videos (`.mp4`, `.avi`, `.mov`, `.mkv`, `.flv`, `.wmv`, `.webm`) and zips of videos |

- A label file belongs to the image with the same name: `road_01.txt` goes with `road_01.jpg`.
- Files of another type are left out, and the window tells you how many.
- If you drop only videos on the **Annotated Frames** tab, the window moves to **Raw Videos** by itself.
- Images and videos cannot go into one upload. Use the tab for each.
- The limit is 5,000 files in one upload. For more, put them in a zip. A zip is also faster for thousands of small files.
- Each file can be up to **60 GB**.

How the upload works:

- The web app sends each file in pieces of 32 MB, three files at a time. A bar shows how much is sent, the speed and the time left.
- If the connection drops for a short time, the upload waits and continues where it stopped. You do not start again.
- **Keep the window open until the upload ends.** If you close the tab, the upload stops and you must start it again.
- **Cancel upload** stops it and removes the part that is already on the server.
- The server needs free disk space of about two times the file size. If there is not enough, you get an error before the upload starts.

After the upload, the import runs on the server. From then on you can close the window.

## Add data to a batch

You can add more images or videos to a batch that already exists.

1. Open the batch and click **Add data**. Or, in the batch list, move the mouse over the batch card and click the small **+** next to its name.
2. The same window as **New Batch** opens, with the same three tabs and sources.
3. Choose the source and click **Add to Batch**.
4. The progress window shows the same steps as for a new batch. At the end it tells you how many images were added.

What happens to the batch:

| Topic | Rule |
|---|---|
| New images | They arrive **unassigned** and **not started**. Assign them like any other image. |
| Work already done | It is not changed. Assignments, boxes and review results stay. |
| Same file name | An image whose file name is already in the batch is **skipped**. Untick **Skip images whose file name is already in this batch** to add it anyway. |
| Classes | A class is matched by its name. A class the batch does not have is added to the class list. |
| Completed batch | It goes back to **In Progress**, because the new images are not done. |

- You can close the progress window. The batch page then shows a blue line **Adding data** with **View progress** until it ends.
- If it fails, the batch is not changed and the batch page shows the error in a red line.

## Make a classification batch from boxes

A detection project has the button **Make classification data** next to **New Batch**. It cuts every box out of its image and saves the crops as a new batch of a classification project. See [Classification data from boxes](/docs/web-crops).

## What to do next

1. Open the batch and check the classes: [Classes and assigning work](/docs/web-assign).
2. Assign the images to annotators. Until you do, annotators do not see the batch.
