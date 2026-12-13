# How a batch moves from start to end

This page shows the whole path of a batch, and who does each step.

## The steps

| Step | Who | Where | Details |
|---|---|---|---|
| 1. Upload a model (only for video batches) | Admin | Web: **Models** | [Models](/docs/web-models) |
| 2. Create the batch | Admin | Web: **Projects**, open a project, **New Batch** | [Create and import](/docs/web-batches) |
| 3. Check the classes | Admin | Web: batch page, **Labels** | [Classes](/docs/web-assign) |
| 4. Assign images to annotators | Admin | Web: batch page, **Assign** | [Assigning work](/docs/web-assign) |
| 5. Annotate | Annotator | Desktop app, Android app or web | [Desktop](/docs/desktop-annotate), [Android](/docs/android-annotate), [Web](/docs/web-annotate) |
| 6. Run the quality check | Admin | Web: batch page, **Validate** | [Quality checks](/docs/web-review) |
| 7. Review: verify or flag | Admin | Any app | [Review](/docs/web-review) |
| 8. Fix flagged images | Annotator | Any app | [Review](/docs/web-review#the-flag-and-fix-loop) |
| 9. Export | Admin | Web: batch page, **Download** | [Export](/docs/web-export) |
| 10. Mark the batch completed | Admin | Web: batch page, green tick | [Inside a batch](/docs/web-batch-detail) |

## Batch status

The status badge on a batch tells you where it is.

| Status | Meaning |
|---|---|
| Pending | The batch was created. The import has not started. |
| Downloading | The server is getting the files. |
| Extracting | The server is unpacking the zip. |
| Splitting frames | The server is cutting videos into frames. |
| Inferencing (Running model) | The model is drawing the first boxes. |
| Processing | The last step of the import. |
| Ready | The import is finished. Nothing is assigned yet. |
| In progress | At least one image has been assigned. |
| Completed | An admin marked the batch as completed. |
| Failed | The import failed. The error text is on the batch card. |

## Image status

Every image has a status. It shows how far the annotation is.

| Status | Shown as | Meaning |
|---|---|---|
| Inferred | "Inferred" or "Not started" | The image is imported. Nobody has opened it yet. It may already have boxes from a model or from label files. |
| Being annotated | "In Progress" | Someone opened the image. |
| Annotated | "Annotated" | The boxes were saved. The image counts as done. |
| Verified | "Verified" | An admin confirmed the boxes. |

> **Note:** How an image becomes "Annotated" differs a little between the apps. In the **desktop and Android apps**, pressing Save marks the image as annotated even if you changed nothing. That is how you confirm that the model's boxes are correct. In the **web app**, Save does nothing when there is no change. See [Annotate in the browser](/docs/web-annotate#when-an-image-counts-as-done).

## Review status

The review status is separate from the image status.

| Review status | Meaning |
|---|---|
| Pending (shown as "-") | Nobody has reviewed the image. |
| Verified | An admin confirmed it. |
| Flagged | An admin marked it as wrong and gave a reason. |
| Rectified | The annotator fixed it. It waits for the admin to look again. |

## What "done" means in the numbers

- **Done** or **Completed** = annotated + verified.
- **Pending** on batch cards and in My Work = images that are not done yet.
- **Pending** on the web Dashboard is different. There it means "not verified yet".
