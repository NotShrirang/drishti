# Model training

The **Training** page trains YOLO detection models on the data in Drishti. It is for ML engineers and super admins.

Training works with three things:

| Thing | What it is |
| --- | --- |
| **Job** | A saved recipe: which data, which start model, which settings, how many GPUs |
| **Run** | One execution of a job. A job can have many runs |
| **Queue** | The runs that wait for a free GPU |

A job does nothing by itself. Training starts when you click **Run now**.

## The four tabs

| Tab | What it shows |
| --- | --- |
| **Jobs** | Every job, with its project and its last 8 runs as small coloured marks |
| **Runs** | Every run, grouped by project, newest first, with a status filter |
| **Compare** | The runs of one project side by side: a results table and one chart per metric |
| **Compute** | The GPUs of the server, what ran on them in the last 24 hours, and the queue |

The colours mean the same everywhere:

| Colour | Status |
| --- | --- |
| Light grey | Queued |
| Blue | Running |
| Amber | Stopping |
| Green | Succeeded |
| Red | Failed |
| Dark grey | Stopped |

## Create a job

1. Open **Training** and click **New job**.
2. Give the job a name.
3. **Data**: tick the projects or the single batches to train on.
4. Pick the image statuses to use. The default is **Verified** only.
5. Choose how to pick the validation images (see below).
6. Check the counts and the class list on the right.
7. **Model**: pick the model to start from.
8. **Compute**: pick the number of GPUs and the priority.
9. **Parameters**: change what you need. Each field explains itself.
10. Click **Save job**, or **Save and run** to start the first run at once.

> **Note:** Only detection projects can be picked. Classification projects are not trained here yet.

### Projects or single batches

- A ticked **project** covers all its batches, also batches added to it later.
- A ticked **batch** covers only that batch.

### Validation images

Validation images are not used for training. The model is tested on them after every epoch.

| Choice | How it works |
| --- | --- |
| **A share of all images** | For example 0.1 puts 10% of the images into validation. The **split seed** decides which ones. The same seed picks the same images every time |
| **Whole batches** | The ticked batches are used for validation only. Everything else is for training |

### Class changes

The panel on the right lists every class of the picked batches, with its number of boxes. Classes with the same name in different batches count as one class.

| You want to | Do this |
| --- | --- |
| Leave a class out | Untick it |
| Rename a class | Type a new name in its field |
| Merge two classes | Give both the same name |

The line under the list shows the classes the model will get.

### Start model

| Group | What it is |
| --- | --- |
| **Standard models** | The public YOLO models. "n" is the smallest and fastest, "x" the largest. The server downloads one the first time it is used |
| **Uploaded models** | The `.pt` models of the **Models** page |
| **Best weights of a run** | The result of an earlier run. Use this to train further on new data |

### Parameters and extra arguments

- The form shows the common parameters in three groups: **Basics**, **Optimizer** and **Augmentation**.
- **Reset to default** appears next to a field you changed.
- **Extra arguments** takes any other training argument of ultralytics. Write one `name: value` per line, for example `copy_paste: 0.1`.
- The server checks the names. A wrong name gives an error when you save.

## Run a job

Click **Run now** on a job. A dialog lets you change a few things for this run only:

- Epochs, image size and batch size
- GPUs and priority
- Extra arguments
- The data: a new snapshot, or the snapshot of an older run

The job keeps its saved values. The run opens right away.

## The queue

- A run waits until the number of GPUs it asked for is free.
- A run with a higher priority starts first. Runs with the same priority start in the order they were queued.
- The queue is strict. A small run does not jump ahead of a larger run that is first in line.
- Some GPUs can be kept for auto annotation. The **Compute** tab shows them with stripes.

> **Warning:** If the **Compute** tab says "The trainer is not running", queued runs wait until an admin starts it on the server.

## Data snapshots

When a run starts, it first freezes its data. This is the **Snapshot data** step.

- The snapshot lists the images, the boxes and the classes as they are at that moment.
- Later edits in Drishti do not change a snapshot. The run trains on what it froze.
- Images are not copied, so a snapshot takes little disk space.
- Boxes that reach over the image edge are cut to fit. The run page shows how many.
- Images whose file is not on the server are left out. The run page shows how many.

**New snapshot or old snapshot**

| Choice | Use it when |
| --- | --- |
| **New snapshot** | You want the newest verified images in the training |
| **Snapshot of an older run** | You want to compare two settings on the same data |

## The run page

| Part | What it shows |
| --- | --- |
| **Top** | Status, GPUs, duration, epoch and the best mAP50-95 so far |
| **Steps** | **Snapshot data**, **Train**, then **Validate**, with the time each took |
| **Charts** | One chart per number, per epoch. See below |
| **Log** | Everything the run prints, live |
| **Files** | The weights, plots and other files, with a download button each |
| **Data snapshot** | Image counts and boxes per class |
| **Settings of this run** | The values this run used |
| **Validation** | At the bottom. How good the best weights are, in total and per class. See below |

**Charts**

The row of numbers on top shows the best epoch, how many epochs passed since it, and the time per epoch. While the run is going it also shows about how much time is left.

| Group | Charts | How to read it |
| --- | --- | --- |
| **Accuracy on the validation images** | mAP50-95, mAP50, precision, recall | Higher is better |
| **Loss** | Box, class and DFL loss. Each has a train line and a dashed validation line | Lower is better. When the validation line goes up while the train line still goes down, the model is overfitting (it learns the training images by heart) |
| **Training process** | Learning rate, seconds per epoch, box loss gap | A growing gap is another sign of overfitting |

- **Smooth the lines** makes noisy lines easier to read. The real line stays behind it in a faint colour.
- **Zoom the y axis to the data** shows small changes better. Switch it off to see the axis from zero.
- Move the mouse over a chart to read the values of one epoch.
- Click a name in the legend to hide or show its line.
- The green dashed line marks the best epoch.
- With the keyboard: focus the chart and press **Left** or **Right**.

**Validation**

After training, the **Validate** step checks the best weights (`best.pt`) on the validation images. The results show at the bottom of the page.

| Part | What it shows |
| --- | --- |
| **Numbers on top** | mAP50-95, mAP50, mAP75, precision, recall and F1. **Best confidence** is the confidence threshold with the highest F1. Use it as a start when you run the model |
| **By class** | The same numbers for every class. Click a column name to sort. The weakest class is named above the table |
| **Curves** | Precision and recall, and F1, precision and recall by confidence. The thick dark line is the mean of all classes. Click a class in the table to mark its line |
| **Confusion matrix** | Which class the model mixes up with which. Each column is what the label says, each row what the model said. The **background** row counts missed boxes. The **background** column counts boxes where nothing is labelled |
| **Images** | Validation images with the labels, and the same images with what the model found. Click one to enlarge it |

- A failed **Validate** step does not fail the run. The weights are still saved.
- A run that finished before this step existed shows the numbers from its log, and the pictures the training saved. Click **Validate** in this section to get the full section for such a run.
- **Validate again** runs the check once more on a run that has it already.
- A validation needs one GPU and takes a few minutes. When all GPUs are busy it waits, and starts by itself when one is free. Training runs go first. The page updates by itself.
- A stopped or failed run can be validated too, when it saved weights.

**Add to Models**

A finished run with weights has an **Add to Models** button on top.

1. Click **Add to Models**.
2. Give a name and a version. A name can have each version only once.
3. Choose **Best epoch** (normally what you want) or **Last epoch**.
4. Click **Add to Models**.

The weights are copied to the **Models** page with the class list of the run. After that the model can be picked when you create a batch or add data, and as a start model of a new job. The copy stays when the run is deleted.

**Log**

- The log follows the newest lines.
- Scroll up to read older lines. The log then stays where you are.
- Click **Jump to latest** to follow again.

**Files**

- `train/weights/best.pt` is the model of the best epoch. This is the file you normally want.
- `train/weights/last.pt` is the model of the last epoch.
- `train.log` is the full log.

## The data flow of a job

The job page starts with a picture of the job. It reads from left to right, and you can change it there.

| Part | What it shows |
| --- | --- |
| **Batches going in** (left) | Every batch of the job, with its classes and the number of boxes |
| **Model** (middle) | The start model, the number of images going in and the number of classes coming out |
| **Classes of the model** (right) | The class list the model will have, with the class id of each |

A coloured line runs from each used class, through the model, to its class on the right. Move the mouse over a class to see only its lines.

**What you can change**

| To do this | Do this |
| --- | --- |
| Leave a class of one batch out | Untick it |
| Use only a part of a batch | Move the slider of the batch, for example to 50% |
| Join classes | Give them the same class of the model: pick it in the list next to the class, or drag the class onto it |
| Make a new class with your own name | Pick **New class…** in the list next to a class and type the name |
| Rename a class of the model | Click its name on the right. The name of another class joins the two |
| Change the start model | Pick it in the **Model** box |
| Change a class in every batch at the same time | Tick **Change a class in all batches at once** first |

Click **Save** when you are done. **Run now** always uses the saved version.

- A batch at 50% always uses the same half of its images, so two runs get the same data.
- With a share below 100%, the image and box counts here are estimates. The data snapshot of a run shows the real numbers.
- A job with more than three batches shows them closed. Click a batch to open its class list.
- The class changes of the edit form apply to all batches. A choice made here for one batch wins over them.

## Compare runs

Runs belong to the project their images come from. The **Runs** tab lists them per project, and the **Compare** tab puts the runs of one project next to each other.

- A job that uses two projects gets its own group, named after both.
- Open it from the **Compare** tab, or click **Compare these runs** in the **Runs** tab.

| Part | What it shows |
| --- | --- |
| **Project** | Which project to compare. The one with the newest run is picked first |
| **Runs table** | One row per run: status, epochs, the results of its best epoch, start model, image size, batch and duration |
| **Charts** | One chart per metric, with one line per run. Accuracy, validation loss, training loss and learning rate |
| **Settings that differ** | Only the settings that are not the same in all shown runs |

**How to use it**

1. Tick or untick a run in the table to show or hide its line in every chart.
2. Move the mouse over a row to make the other lines pale.
3. Click a column name to sort the table. Click again to turn the order around.
4. Move **Smooth the lines** to the right when the lines are noisy. It changes only the drawing, not the numbers in the table.
5. Move the mouse over a chart to read the values of all runs at one epoch.

Green in the table marks the best value among the shown runs. A run that failed before its first epoch is listed, but it has no line.

The tab loads the newest 40 runs of a project.

## Stop and continue

| Button | When | What it does |
| --- | --- | --- |
| **Stop run** | Queued or running | A queued run leaves the queue. A running run stops within a few seconds |
| **Continue from checkpoint** | Failed or stopped, with saved weights | The same run goes back into the queue and continues after its last finished epoch |
| **Run again** | Finished | A new run with the same settings and a new data snapshot |
| **Run again on the same data** | Finished | A new run with the same settings and the snapshot of this run |
| **Delete** | Finished | Deletes the run and all its files |

- A stopped run keeps the weights it saved so far.
- A run that finished all its epochs cannot be continued. Start a new run that begins from its best weights.

> **Warning:** **Delete** removes the weights, the log, the plots and the snapshot from the server. This cannot be undone.

A run cannot be deleted while another run uses its snapshot or starts from its weights. Delete that other run first.

## Edit, clone and delete a job

| Button | What it does |
| --- | --- |
| **Edit** | Changes the saved recipe. Old runs keep the values they ran with |
| **Clone** | Makes a copy of the job and opens it for editing |
| **Delete** | Removes the job and its runs from the lists. A job with a queued or running run cannot be deleted |

## Common problems

| Problem | What to do |
| --- | --- |
| A run stays **Queued** | Open **Compute**. Either all GPUs are busy, or the trainer is not running |
| "The snapshot has no validation images" | Raise the validation share, or pick a validation batch |
| "The snapshot has no training images" | Check the picked batches and statuses. Maybe no image is verified yet |
| The loss becomes NaN | Turn off **Mixed precision** under **Optimizer**, or lower the start learning rate |
| The run fails with "out of memory" | Lower the batch size or the image size, or pick a smaller model |
