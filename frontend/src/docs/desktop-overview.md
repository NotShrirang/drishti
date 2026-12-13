# Desktop app: screens

Drishti Desktop is the app for annotating on a PC. It is small and fast, also on weak PCs, and it keeps working when the network drops.

To install it, see [Windows](/docs/install-windows) or [Linux](/docs/install-linux). To sign in, see [Sign in and server address](/docs/sign-in).

## What the app can and cannot do

| Can | Cannot |
|---|---|
| Draw and edit boxes | Create batches or upload data |
| Work offline and sync later | Add or edit classes |
| Fix flagged images | Assign or reassign images |
| Admins: verify, flag, quality check, stats | Export |
| Update itself | Manage users or models |

For everything in the right column, use the web app.

The app has five screens: sign-in, the project list, the work list of a project, the image list of a batch, and the annotate screen. Only one copy of the app runs at a time. Starting it again brings the open window to the front.

## The project list

This is the first screen after sign-in. A project is a group of batches. Every batch belongs to one project.

- Annotators see the projects where they have assigned images. Admins see the projects that have batches.
- Each row shows the project name, the number of batches, the images (**Assigned** for annotators), **Done**, **Pending** (annotators) or **Verified** (admins), and a progress bar.
- **Open**, or a double-click on the row, shows the batches of that project.
- A **Classification** tag after the name means that each image gets one class and no boxes. See [Classification batches](/docs/desktop-annotate).
- The summary line and the top bar are the same as on the work list below.

On an older server that has no projects, all batches are under one project named **General**.

## The work list

This screen shows the batches of the project you opened. Annotators see **My Work**. Admins see **Batches**. The numbers in the summary line are for this project only.

**Projects** in the top bar goes back to the project list. The app stays in this project while it is open, also when you go into a batch and come back.

**Top bar, right side**

- The connection badge: **Online** (green) or **Offline** (red), and **N to sync** or **All synced**.
- Your name and role.
- **Refresh**: loads the list again from the server.
- **Log out**.
- **Update to v...**: only when a new version is out. See [Updates](/docs/desktop-updates).

**Summary line**

| Annotators | Admins |
|---|---|
| **Assigned**, **Completed**, **Pending** and a progress bar | **N batches**, **Images**, **Annotated**, **Verified**, **QA issues** |

Then, for everyone: **Offline cache** (size of the images kept on this PC), **Clear cache**, **N rejected changes** (only if there are any), **App v...** and **Check for updates**.

**The table**

| Column | Meaning |
|---|---|
| **Batch**, **Type** | Name and kind of the batch. |
| **Assigned**, **Done**, **Pending** (annotators) | Your images in the batch. |
| **Status**, **Images**, **Annotated**, **Verified**, **QA issues** (admins) | The whole batch. |
| **Progress** | Percent done. |
| **Offline copy** | "n/total": how many images are on this PC. Green when the whole batch is here. |
| **To sync** | Changes in this batch that are not sent yet. |

Each row has two buttons:

- **Open**: opens the image list of the batch.
- **Download for offline**: saves the whole batch on this PC. See [Offline and sync](/docs/desktop-offline).

If the list says "No assignments yet", no images are assigned to you. Ask your admin.

## The image list of a batch

**Top bar**: **My Work** (or **Batches**) goes back to the batches of the project. Then the batch name, "done/total done", **Refresh**, and **Continue**.

**Continue** opens the image you had open last in this batch, also when it is on another page. The app remembers it when you go back to the list or to My Work, and after a restart. If that image has left your list, the next one after it opens. If you have not opened an image yet, the first image on this page that still needs work opens. This is the same for reviewers.

Annotators do not see **verified** images in this list. A verified image comes back only when a reviewer flags it. Flagged images are in the **Needs fixing** tab.

### Tabs

| Annotators | Admins |
|---|---|
| **Images** | **Images** |
| **Needs fixing (n)** | **Stats** |
| | **QA Issues (n)** |
| | **Flagged (n)** |

The admin tabs are explained in [Review for admins](/docs/desktop-review). **Needs fixing** is explained in [Annotate](/docs/desktop-annotate#fix-a-flagged-image).

### Filters

| Filter | Choices |
|---|---|
| **Status** | Any, Not started, In progress, Annotated, Verified |
| **Review** | Any, Not reviewed, Verified, Flagged, Rectified |
| **Boxes** | Any, 0, 1-5, 6-10, 11-20, 21+ |
| **Quality** | Any, Has issues, No issues |
| **Classes** | Tick several. An image matches when it has any of them. |
| **Filename** | Type a part of the name. |
| **Annotator** (admins) | One person, or Anyone |

**Clear filters** resets them. Filters also work offline when the batch was downloaded.

The app remembers the filters and the sort order of each batch while it is open. Going to My Work or to another batch and back shows the list the same way. They reset when you close the app or log out.

### The table

Columns: **#**, **Filename**, **Status**, **Review**, **Boxes**, **Classes**, **Size**, **Annotated by**, **QA**, **Flag reason**, **On this PC**.

- In a classification batch the **Classes** column is named **Class** and shows the one class of the image. **Boxes** shows "-".
- Click a column header to sort. Click again to reverse. A third click goes back to the normal order.
- **On this PC** shows **Saved** when the image is kept offline, and **Not synced** when it has changes that are not sent yet.
- Double-click a row, or select it and press Enter, to open the image.
- Up and Down move the selection.

The list has 100 images per page. Use **Previous page** and **Next page** at the bottom.

## The annotate screen

See [Desktop app: annotate](/docs/desktop-annotate).

## Log out

Click **Log out**. If changes are not sent yet, the app tells you. They stay on this PC, and they are sent when the **same user** signs in again on this PC.
