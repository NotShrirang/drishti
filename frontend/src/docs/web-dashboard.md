# Dashboard and My Work

These are the first two pages you see after signing in to the web app.

## The sidebar

| Item | Who sees it |
|---|---|
| Dashboard, Projects, My Work | Everyone |
| Models, Users, Trash | Admins |
| Analytics | ML Engineers and Super Admins |
| Downloads, Help | Everyone |
| Your name (opens Profile), Logout | Everyone |

The menu icon at the top makes the sidebar narrow or wide. On a phone, the menu icon in the top bar opens the sidebar.

## Dashboard

The heading says "Welcome back" with your name. Below it are four cards.

| Card | Meaning |
|---|---|
| **Total Batches** | Batches you can see. |
| **Total Images** | Images in those batches. |
| **Verified** | Images an admin has verified, with the percent of the total. |
| **Pending** | Images that are **not verified yet**. This is total minus verified. |

> **Note:** "Pending" here does not mean "not annotated yet". An annotated image still counts as pending until an admin verifies it.

**Recent Batches** lists 5 batches with image count, status and percent done. Click one to open it. **View all** opens the Projects page.

### For annotators

**My Assigned Work** shows **Assigned**, **Completed** and **Pending**, and one row for each batch ("x/y done"). Click a row to start annotating in that batch. **View all** opens My Work.

### For admins

**Quick Actions** has two links:

- **Upload New Batch** opens the Projects page. Open a project and click **New Batch** there.
- **View Annotator Progress** opens the Users page.

## My Work

My Work lists the images that are assigned to you.

| Card | Meaning |
|---|---|
| **Total Assigned** | All images assigned to you. |
| **Completed** | Your images that are annotated or verified. |
| **Pending** | Your images that are not done yet. |
| **Overall Progress** | Completed as a percent of assigned. |

**Assigned Batches** has one row per batch, with a progress bar, "x/y done", and a **Continue** button.

### Continue

1. Click **Continue** on a batch. The annotate screen opens at the image you had open last in this batch, in this browser. The first time, it opens at the first image.
2. In the right panel of the annotate screen, click **Continue** again. This jumps to your first image that is not done.

If the page says "No assignments yet", no images are assigned to you. Ask your admin.

Admins see an empty My Work page. Images can only be assigned to Data Annotators.
