# Classification data from boxes

A detection project can give data for a classifier. Each box is cut out of its image and saved as one small image, a **crop**. The crop gets the class of its box. The crops go into a new batch of a classification project.

Use this when you want a model that looks at one object and says what kind it is. Train it on the crops on the **Training** page. See [Train a classifier](/docs/web-training#train-a-classifier).

The images of the detection project are not changed.

## Who can do it

Data Admins, ML Engineers and Super Admins. The button shows on a detection project that has at least one batch.

## Make the crops

1. Open the detection project.
2. Click **Make classification data** at the top.
3. **1. Which boxes**: pick the batches, the image statuses and where the boxes come from.
4. **2. How to cut**: pick a crop style and its sizes.
5. Click **Preview** to check the counts and a few sample crops.
6. **3. Where to save**: pick the project, name the new batch, and choose how final the class is.
7. Click **Make crops**.

The sections below explain each part.

## Which boxes

**Batches**: all batches of the project are ticked at the start. Untick the ones you do not want.

**Image statuses**: tick **Verified images**, **Annotated images**, **Being annotated images** or **Not started images**. The default is **Verified images** only.

**Where the boxes come from**

| Choice | Use it for | What happens |
| --- | --- | --- |
| **Use the boxes that are on the images** | Images that people annotated | Every box on the image becomes a crop. Images with no box are left out |
| **Run a model to find the boxes (for images that are not annotated)** | Images that have no boxes yet | A detection model finds the boxes. Each box it finds becomes a crop |

## Use a model when images have no boxes

Pick **Run a model to find the boxes**. Three more fields appear.

| Field | What it does |
| --- | --- |
| **Model** | The detection model that finds the boxes. Only active detection models of the **Models** page are listed |
| **Confidence** | Boxes the model is less sure about are left out. The default is 0.25. A higher number gives fewer, surer boxes |
| **Only images that have no box yet** | On by default. Images that already have boxes are left out |

- When you pick this choice, the status **Verified images** changes to **Not started images**, if it was the only one ticked.
- **The class of a crop is** changes to **A first draft**. A model makes mistakes, so a person should check each class.
- The class of each crop is the class name the model gives.
- The boxes of the model are used only for the crops. They are not saved on the source images.

> **Note:** With a model, the preview shows only the number of images and the class names of the model. The number of boxes is known only after the model ran. The preview shows no sample crops.

## Crop styles

| Style | What the crop looks like |
| --- | --- |
| **Tight** | Exactly the box, nothing around it |
| **Padding** | The box and some of the picture around it |
| **Square** | A square around the box, filled with the real picture around it |
| **Letterbox** | The box in the middle of a square, with grey bars on the short sides. The object keeps its shape |

**Which style to pick**

- **Tight** gives only the object. The crops have different shapes.
- **Padding** adds some context (the area around the object). The crops have different shapes.
- **Square** gives square crops with real picture on all sides. The object keeps its shape.
- **Letterbox** gives square crops with grey bars. Only the box and its padding are real picture.

**Sizes**

| Field | Shows for | What it does |
| --- | --- | --- |
| **Padding (%)** | Padding, Square, Letterbox | Part of the box size added on each side. 10 means 10% of the box width on the left and on the right, and 10% of the box height on the top and on the bottom. The default is 10. The highest is 200 |
| **Result size (pixels)** | Square, Letterbox | Every crop is resized to this side, for example 224. 0 keeps its own size. The default is 0 |
| **Smallest box (pixels)** | All styles | Boxes with a shorter side than this are left out. The default is 16 |

**Near the edge of the picture**

- **Padding** and **Letterbox** stop at the edge. A box at the edge gets less padding on that side.
- **Square** moves back inside the picture, so the box is not in the middle any more.
- **Square** is never larger than the short side of the picture. A very large box can then be cut off.

## Preview

Click **Preview** after you change the options. It shows:

- the number of images, and the number of boxes to cut
- every class with its number of boxes
- up to 8 sample crops, with the class and the size of each

Untick a class to leave it out of the crops. A change in **1. Which boxes** or **2. How to cut** clears the preview. Click **Preview** again to see the new counts.

The box counts include boxes that **Smallest box (pixels)** will leave out, so the real number of crops can be a little lower.

## Where to save

| Field | What it does |
| --- | --- |
| **Project** | **A new classification project**, or a classification project that already exists |
| **Name of the new project** | Only for a new project. The default is the name of the detection project with "crops" after it. No other project can have the same name |
| **Name of the new batch** | The default is "Crops 1". The project cannot already have a batch with this name |
| **The class of a crop is** | How final the class is. See below |

| Choice | Status of the crops | Next step |
| --- | --- | --- |
| **Final, ready for verification** | **Annotated**. The person who made the crops counts as the annotator | A reviewer verifies them |
| **A first draft** | **Not started** | An annotator confirms or changes each class |

The classes of the new batch are made from the class names of the boxes.

## Follow the job

After **Make crops**, the dialog says where the crops go, with a link to open the project.

- The crops are made on the server. You can close the dialog.
- The new batch shows the status **processing** and a line such as "120 of 500 images read, 340 crops made".
- Move the mouse over the batch card and click **View** to follow it live.
- When it ends, the batch is **ready**. The line says how many crops were made from how many images.
- A big batch can take a few minutes.

The file name of a crop is the name of its source image, then the id of the source image and the number of the box. For example `frame_001__5821_2.jpg` comes from image 5821, box 2 (the count starts at 0). So a crop can be traced back to its image.

## When something goes wrong

| Problem | What to do |
| --- | --- |
| "No image matches" | Check the picked batches and the image statuses |
| The batch is **failed** with "No crop was made" | No box was cut. Check the batches, the statuses and **Smallest box (pixels)** |
| The batch stays **processing** for a long time | A restart of the server stops the job. Delete the batch and make the crops again |
| "A project named ... already exists" | Pick another name, or pick the project in the **Project** list |
| "... already has a batch named ..." | Give the new batch another name |
| "The file of model ... is missing on the server" | Upload the model again on the **Models** page, or pick another model |

## What to do next

1. Open the new batch. Check the classes and assign the images: [Classes and assigning work](/docs/web-assign).
2. Review the crops. The grid view is fast for this: [Classification projects](/docs/web-classify).
3. Train a classifier on them: [Train a classifier](/docs/web-training#train-a-classifier).
