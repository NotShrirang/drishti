# Dashboard and My Work

These are the first two pages you see after signing in to the web app.

## The sidebar

| Item | Who sees it |
|---|---|
| Dashboard, Projects, My Work | Everyone |
| Models, AI Verification, Users, Trash | Admins |
| Training, Analytics | ML Engineers and Super Admins |
| Downloads, Help | Everyone |
| **Notifications**, your name (opens Profile), **Logout** | Everyone |

The menu icon at the top makes the sidebar narrow or wide. On a phone, the menu icon in the top bar opens the sidebar.

## Notifications

**Notifications** is the bell at the bottom of the sidebar. A blue number shows how many messages you have not read. The app checks for new messages every 30 seconds.

You get a message when one of the things below happens. The "AI admin" is the program that checks annotated images by itself. See [AI Verification](/docs/web-ai-admin).

| Message | Who gets it | A click opens |
|---|---|---|
| The AI admin changed a box on your image | The annotator of the image | The image |
| Your ticket about an AI admin result is closed | The person who raised the ticket | The image |
| A training run you started is done, with its score | The person who started the run | The run page |
| A training run you started failed, with the reason | The person who started the run | The run page |

- Click a message to open it. It is then marked as read.
- **Mark all as read** marks every message as read.
- Unread messages have a blue dot.
- Annotators also see one line at the top of the list: how many of their boxes the AI admin fixed, how many of their images it flagged, and how many tickets they raised and won.
- A stopped training run does not send a message.

## Dashboard

The heading is today's date. The sentence below it sums up the day so far. The page loads new numbers every minute. The button at the top right loads them now.

"Today" is your own day: it starts at midnight on your computer's clock.

### For admins

| Part | What it shows |
|---|---|
| **Needs a decision** | Things to act on, each with the numbers and a link. See the list below. |
| **Today, hour by hour** | One row per annotator and one cell per hour. The number in a cell is the images that person finished in that hour. A darker cell means more images. Reviewers have their own rows in green, for the images they verified. |
| **Open work** | One bar per project and per batch that still has work. The colours show where the images are: not assigned, assigned, in progress, waiting for review, verified, skipped. |
| **Last 14 days** | Images annotated and verified per day. |

The columns next to the hours:

| Column | Meaning |
|---|---|
| **Today** | Images finished today. |
| **Against usual** | Today compared with what this person has usually done by this time of day. The line in the bar marks the usual amount. "Usual" is the average of the days the person worked in the last week. |
| **Left** | Assigned images that are not done yet. Hover to see how many are not started, how many were opened, and how many are boxes or classification. |
| **Enough for** | How long the images left last at this person's usual speed. |
| **Last image** | How long ago this person finished an image. |

**Against usual** and **Enough for** count each task at its own speed. Classifying an image is much faster than drawing its boxes. So the dashboard works out a normal day for each task apart:

- **Enough for** adds up the days for the box images left and the days for the classification images left.
- **Against usual** compares today's work as a part of a normal day. So 1,000 classified images and 20 images with boxes can be compared. A person who moves from classifying to drawing boxes does not look slow.
- Hover over the bar or the days to see the person's normal day, for example "boxes 180 a day, classify 2,400 a day".
- **Enough for** is empty when a task with work left has no speed yet.

What **Needs a decision** can list:

| Item | When it shows |
|---|---|
| An annotator runs out of images | The images left are enough for less than 2 days, each task at its own speed. |
| Review is falling behind | Images wait for more than a day, or far more were annotated than verified today, or the queue is longer than a usual day of review. |
| Someone has not finished an image today | The person has images left, and usually has done at least 40 by this time. |
| Someone is well below the usual pace | Today is under 60% of what the person has usually done by this time, as a part of a normal day of each task. |
| Flagged images are not fixed | With the names of the people who have them. |
| Images were opened and not finished | There are more of them than images finished today. |
| Images are not assigned to anyone | Always, when there are some. |
| An import or a training run failed | A failed run leaves the list when the job is started again. |

- The line on the left of an item is red for a failure, amber for something to act on, and grey for information.
- The numbers count the work of people only. Imported data that arrives as annotated or verified is not counted as work of a day.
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
