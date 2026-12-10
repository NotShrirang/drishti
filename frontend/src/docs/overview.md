# What Drishti is

Drishti is a tool for drawing boxes on images. A box marks one object, and each box has a class (for example "car" or "person"). The result is training data for object detection models in YOLO format.

Drishti works with **bounding boxes only**. There are no polygons, points or masks.

## The three apps

All three apps talk to the same server. They show the same batches, the same images and the same boxes. You can start on one and continue on another.

| App | Runs on | Best for |
|---|---|---|
| **Web app** | Any browser. This website. | Admin work: create batches, assign images, export data, manage users. Annotating also works. |
| **Desktop app** | Windows 10 and 11, Linux | Annotators who work all day. It is fast on weak PCs and keeps working when the network drops. |
| **Android app** | Android phones and tablets | Annotating and reviewing by touch, and admin work away from the desk. It also works offline. |

Get the desktop and Android apps from the [Downloads](/downloads) page.

## Which app should I use?

1. **I annotate images all day.** Use the desktop app. It saves your work on the PC first, so a bad network does not stop you.
2. **I create batches and assign work.** Use the web app. The desktop app cannot create batches or assign images.
3. **I review work.** Any app. The desktop and Android apps have Verify and Flag. The web app has them too, on a wide screen.
4. **I use a Mac, an iPhone or a Chromebook.** Use the web app. There is no desktop or mobile app for these systems.

## What each app can do

| Task | Web | Desktop | Android |
|---|---|---|---|
| Draw, move, resize and delete boxes | Yes | Yes | Yes |
| Work without network | No | Yes | Yes |
| Fix a flagged image | Yes | Yes | Yes |
| Verify and flag (admins) | Yes | Yes | Yes |
| Quality check (admins) | Yes | Yes | Yes |
| Create a batch | Yes | No | Yes |
| Assign and reassign images | Yes | No | Yes |
| Edit class names and colours | Yes | No | Yes (cannot add a class) |
| Add a new class | Yes | No | No |
| Export a batch | Yes | No | Yes |
| Manage users and models | Yes | No | Yes |
| Analytics | Yes | No | Yes |

## Words used in these pages

- **Batch**: one set of images that belong together. A batch has its own list of classes.
- **Class** (or label): the kind of object a box marks, such as "car".
- **Box** (or annotation): one rectangle on an image, with a class.
- **Assign**: give images of a batch to an annotator. Annotators only see images that are assigned to them.
- **Inferred**: a model has already drawn boxes on the image. A person still has to check them.
- **Verify**: an admin confirms that the boxes on an image are correct.
- **Flag**: an admin marks an image as wrong and writes what to fix.
- **Rectify** (or "Mark as fixed"): the annotator says the flagged image is fixed now.
- **QA issue**: the quality check found a box that is blurry, pixelated or too small.

## Where to go next

1. [Sign in and server address](/docs/sign-in)
2. [How a batch moves from start to end](/docs/workflow)
3. [Roles and what each can do](/docs/roles)
