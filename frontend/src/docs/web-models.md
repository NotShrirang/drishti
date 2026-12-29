# Models and auto annotation

A model here is a YOLO model file. Most models are detection models. Drishti uses them to draw the first boxes on video frames, so annotators only have to correct them.

A model can also be a **classifier**, which gives a whole image one class. Classifiers come from the **Training** page. See [Classifiers](#classifiers).

The **Models** page is for admins.

## How auto annotation works

1. An admin uploads a model on the **Models** page.
2. An admin creates a batch from **Raw Videos** or **Cloudflare R2** and picks the model.
3. The server cuts the videos into frames and runs the model on every frame.
4. The frames arrive in the batch with boxes, and with the status **Inferred**.
5. Annotators check each frame: fix wrong boxes, add missing ones, delete extra ones.

> **Note:** The model only runs when a batch is created. There is no button to run a model on a batch that already exists.

## Upload a model

1. Open **Models** and click **Upload Model**.
2. **Model File**: drop the file in the box, or click to browse. Only `.pt` and `.onnx` files are accepted.
3. **Model Name**: filled in from the file name. Change it if you want.
4. **Version**: the default is "1.0".
5. **Description**: optional.
6. **Class Names**: one name per line.
7. Upload.

**About class names**

The order of the lines gives the class numbers. Line 1 is class 0, line 2 is class 1, and so on. This order must match the order the model was trained with. A batch made with this model gets these classes.

**Limits**

- The same name and version cannot be uploaded twice. Raise the version for a new file.
- The upload size limit is the same as for batches: 500 MB, and possibly less through a public address.

## Add a model you trained here

A model that was trained on the **Training** page does not need an upload. Open its run and click **Add to Models**. See "The run page" in the Model training help.

## Classifiers

A classifier is added from a classification run of the **Training** page, with **Add to Models**. An uploaded model always counts as a detection model.

- Its card has a purple **Classifier** tag.
- It is not offered when you create a batch or add data, because it does not find boxes.
- It is not offered in **Make classification data** either. That needs a detection model. See [Classification data from boxes](/docs/web-crops).
- It can be the start model of a new classification job on the **Training** page.

## The model cards

Each card shows the name, version, file type, date, size, number of classes and the first 5 class names. An active model has a green tick.

| Button | What it does |
|---|---|
| **Deactivate** / **Activate** | Only active models can be picked when a batch is created. Deactivate old models to keep that list short. |
| Document icon | Opens the details: file type, size, who uploaded it, the description, and the **Class Names** box. Edit the names and click **Save Changes**. |
| Bin icon | Deletes the model, after a confirm. |
| Pencil icon | **Edit model name**. Only Data Admins and ML Engineers see it. |

Changing the class names of a model affects batches you create afterwards. Batches that already exist keep their own classes. Change those with **Labels** on the batch page.
