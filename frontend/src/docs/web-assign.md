# Classes and assigning work

This page is for admins. Both things are done on the batch page in the web app.

## Classes

A batch has its own list of classes. Annotators pick from this list for every box.

Click **Labels** on the batch page. The window **Edit Class Labels** opens.

### Change a class

- Click the colour to change it.
- Edit the **Label Name** to rename it.
- **Boxes** shows how many boxes use the class.
- The class ID cannot be changed.

### Add a class

1. Under **Add a class**, pick a colour and type the name (up to 100 characters).
2. Click **Add** or press Enter. The new class gets the next free ID.
3. Click **Save Changes**.

> **Warning:** A class cannot be deleted after it is saved, and its ID cannot be changed. You can remove a new class only before you click **Save Changes**. Check the list before you save.

### Where classes come from

| Batch type | Classes at the start |
|---|---|
| Images with label files | One class for each class number found in the label files. |
| Images without label files | None. Add them here before you assign work. |
| Videos and R2 | The class names of the model you picked. |

The class ID is the class number in the YOLO label files of the export. The export also writes the class names into `classes.txt`.

## Assign images

Annotators only see images that are assigned to them. Only users with the role **Data Annotator** can get images.

Click **Assign** on the batch page. The window **Smart Image Assignment** opens.

1. Leave **Only assign unassigned images** ticked to share out the images nobody has yet. Untick it to share out **all** images of the batch again.
2. Pick the **Distribution Algorithm**:

   | Choice | What it does |
   |---|---|
   | **Divide Equally** | Every annotator gets the same number. |
   | **Fixed Count** | You type **Images per annotator**. |
   | **By Percentage** | You set a percent for each annotator. |
   | **Round Robin** | Images are dealt out one by one in turn. |
   | **Speed-Based** | Faster annotators get more images. Speed is each person's boxes per second so far. |

3. Tick the annotators under **Select Annotators**.
4. Check the **Assignment Preview**. It shows the count for each person. Speed-Based has no preview.
5. Click **Assign Images**.

The first assignment changes the batch status from Ready to In progress.

> **Note:** If the window stays open after you click **Assign Images** and nothing happens, the assignment failed. The window does not show an error. Check your choices and try again.

### Assign chosen images to one person

1. On the **Images** tab, set filters if you want, then tick images or click **Select All**.
2. Click **Assign Selected**.
3. Pick the annotator under **Reassign to**.

## Reassign images

Use this when someone is away, or has too much work.

Click **Reassign** on the batch page. The window **Reassign Images** shows the current numbers for each annotator.

1. **Select source annotator**: the person to take images from.
2. **How many images to reassign?** Use the slider or type a number. Leave **Only pending images (not yet annotated)** ticked, so finished work stays with the person who did it.
3. **Reassign to...**: choose **Single Annotator** or **Multiple Annotators**.
4. Pick the target. For several people, pick at least 2 and choose **Equal split** or **Custom percentages**.
5. Click **Preview**, then **Reassign Images**.

## What annotators notice

- A new batch appears inside its project on their Projects page, and in My Work.
- In the desktop and Android apps, it appears after a refresh.
- If you take an image away while someone has unsent changes for it, the server refuses those changes. The apps show them as rejected. See [Desktop: offline and sync](/docs/desktop-offline#rejected-changes).
