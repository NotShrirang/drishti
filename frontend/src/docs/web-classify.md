# Classification projects

A project has one task. In an **object detection** project you draw boxes. In a **classification** project each image gets **one class** and no boxes.

The task is chosen when the project is created (**New Project**, then **Task**). It cannot change later. A batch can only move between projects with the same task.

Everything else works the same: batches, assigning, review, flags, skip and progress.

## Create a batch

Open the project and press **New Batch**. A classification project takes image batches only (a Google Drive folder or a zip file). Video batches are not offered, because they run a detection model.

- Type the classes in the form, or add them later with **Labels** on the batch page.
- If the zip has **one folder per class**, the folder names become the classes. Each image gets the class of its folder as a first draft. Its status stays "Not started" until a person confirms it.
- A zip with only one folder is read as a plain wrapper, not as a class.

## Make a batch from the boxes of a detection project

A detection project can fill a classification batch for you. Each box is cut out and saved as one image with the class of the box. Open the detection project and click **Make classification data**. See [Classification data from boxes](/docs/web-crops).

## Train a classifier

The **Training** page can train a classifier on the images of classification projects. See [Train a classifier](/docs/web-training#train-a-classifier).

## Classify images

**Start Annotating**, an image tile, or **Continue** on My Work opens the classify screen.

- The image is in the middle. The classes are on the right.
- Click a class, or press its number (**1** to **9**). The class is saved and the next image opens.
- **0** clears the class.
- **Left** and **Right** arrows (or **A** and **D**) move without changing anything.
- The chips under the top bar show all images, the images with no class, or the images of one class.

Picking a class marks the image as **Annotated**.

## Review

Reviewers see the same screen with three more buttons: **Verify & Next** (Ctrl+E), **Flag** and **Skip & Next**. A reviewer can also pick another class. A verified image stays verified.

### Grid view

Press **Grid** at the top right. It shows one page of 50 images with their classes. This is the fast way to check one class.

1. Choose a class chip, for example "dog".
2. Click every image that is **not** a dog.
3. Press the right class in **Set class of the selected**.
4. Press **Verify the other N**. It verifies the annotated images on the page that you did not select. Flagged images are left out.

Double click an image to open it in the one by one view.

## Export

**Download** on the batch page gives one folder per class, with the images inside. Images with no class go to `_no_class`. The file `labels.csv` lists every image with its class and status. `classes.txt` lists the classes.

## Other apps

The desktop and Android apps show classification batches from the version that supports them. Older versions do not list these projects and batches at all, so update the app if a project is missing.
