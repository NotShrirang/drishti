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

The heading is today's date. The sentence below it sums up the day so far. The page loads new numbers every minute. The button at the top right loads them now.

"Today" is your own day: it starts at midnight on your computer's clock.

### For admins

| Part | What it shows |
|---|---|
| **Needs attention** | Things to act on, each with a link: annotators who run out of work, images that wait for review, flagged images, images nobody is assigned to, failed imports, and training runs. |
| **Today, hour by hour** | One row per annotator and one cell per hour. The number in a cell is the images that person finished in that hour. A darker cell means more images. |
| **Open work** | One bar per project and per batch that still has work. The colours show where the images are: not assigned, assigned, in progress, waiting for review, verified, skipped. |
| **Last 14 days** | Images annotated and verified per day. |

The columns next to the hours:

| Column | Meaning |
|---|---|
| **Today** | Images finished today. |
| **Usual day** | The average of the days this person worked in the last week. |
| **Left** | Assigned images that are not done yet. |
| **Last image** | How long ago this person finished an image. |

- A dot in **Needs attention** is red for a failure, amber for something to act on soon, and grey for information.
- An annotator is listed there when the images left are less than half of a usual day.
- The desktop app can work offline. Images done offline show up when the app syncs, so **Last image** can look old for a person who is working.
- Projects where every image is verified are not listed under **Open work**. The line at the bottom counts them.

### For annotators

| Part | What it shows |
|---|---|
| **Continue your work** | Your batches that still have images, with a **Continue** button. |
| **Your day, hour by hour** | The images you finished in each hour of today. |
| **Your last 14 days** | The images you finished per day. |

A yellow note at the top tells you when a reviewer flagged images of yours.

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
