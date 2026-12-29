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

Click **Assign** on the batch page. The window **Smart Image Assignment** opens. The line under the title shows how many images are available.

1. Leave **Only assign unassigned images** ticked. The server only gives out images that nobody has yet (see the note below).
2. Under **How many to assign**, choose how many of the available images to give out now:

   | Choice | What it does |
   |---|---|
   | **All** | Every available image. |
   | **Percent** | A percent of the available images. Use the slider or type a number. |
   | **Number** | A fixed number of images. |

   The line below says, for example, "500 of 2,000 images will be assigned". With **Percent** or **Number**, the first images in import order are taken. The rest stay unassigned for later. Each person gets images that are next to each other (for a video, one stretch of the drive). **Round Robin** is the exception: it deals the images out one by one.
3. Pick the **Distribution Algorithm**. It splits the images from step 2:

   | Choice | What it does |
   |---|---|
   | **Divide Equally** | Every annotator gets the same number. |
   | **Fixed Count** | You type **Images per annotator**. |
   | **By Percentage** | You set a percent for each annotator under **Set Percentages**. |
   | **Round Robin** | Images are dealt out one by one in turn. |
   | **Speed-Based** | Everyone finishes this batch at about the same time. See [Speed-Based](#speed-based). |

4. Tick the annotators under **Select Annotators**. Each card shows the person's speed. See [Speed under each name](#speed-under-each-name).
5. Check the **Assignment Preview**. See [The preview](#the-preview).
6. Click **Assign Images**. The button is grey when no annotator is ticked, or when the number to assign is 0.

The first assignment changes the batch status from Ready to In progress.

> **Note:** **Only assign unassigned images** only changes the counts in the window. The server always gives out images that nobody has, also when the box is not ticked. It never takes images away from a person here. To move images from one person to another, use [Reassign](#reassign-images).

> **Note:** If the window stays open after you click **Assign Images** and nothing happens, the assignment failed. The window does not show an error. Check your choices and try again.

### Speed under each name

Each annotator card in **Select Annotators** has one short line:

| Part | Meaning |
|---|---|
| "40 s/img" | Seconds per image. It comes from this project when the person has done at least 20 images here. Else it comes from all their work of the same task (drawing boxes or classification). A star (*) means the number is not from this project. "no speed yet" means there is no recorded time. |
| "150/day" | Images the person saved or classified on this project per working day, over the last 7 days. Days with no work are not counted. "idle 7d" means no work here in the last 7 days. |
| "30 pending here" | Images of this batch that are assigned to the person and not done yet. Only shown when there are some. |

Speeds of box batches and classification batches are never mixed. Classifying is one key per image, so it is much faster than drawing boxes.

### The preview

**Assignment Preview** has one row per ticked annotator:

| Column | Meaning |
|---|---|
| **New images** | Images this person gets now. |
| **Work time** | New images times the person's seconds per image. "–" when there is no speed yet. |
| **Done with this batch in** | Days until the person finishes this batch: the images already pending for them in this batch plus the new ones, at their images per day. |

- **Total** shows the images in the preview against the images to assign. It is green when they match, and amber when they do not (for example with **Fixed Count** or percents that do not add up to 100).
- A star (*) after the days means the person did no work on this project in the last 7 days. Then the days use their seconds per image over the team's usual hours of work in a day. With no speed at all, 30 seconds per image is used.
- The line under the table says when everyone is done. The slowest person sets this date.
- Only this batch is counted. Work in other batches is not part of the days.

### Speed-Based

**Speed-Based** splits the images so that everyone finishes this batch at about the same time.

1. For each person it takes their images per day (the same number as in the preview).
2. It counts the images that person already has pending in this batch.
3. A faster person, or a person with fewer pending images, gets more new images.
4. A person who already has a lot pending can get 0 new images.

The preview shows the same split that the server makes.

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
