# Analytics

The **Analytics** page shows how much work was done, by whom, in which batch, and how good it was. Only ML Engineers and Super Admins can open it.

## The controls

| Control | What it does |
|---|---|
| **Time range** | From **Last 1 Hour** to **All Time**. Everything on the page follows it, with the two exceptions below. |
| **Interval** | The size of one point in the charts over time, for example one hour or one day. |
| **Refresh** | Loads the numbers again. |
| Task | **All tasks**, **Drawing boxes** or **Classification**. Show only batches of that task. Choosing a task removes the batch filter. |
| **Batch** | Show only one or more batches. |
| **Annotator** | Show only one or more annotators. |

The chosen batches and annotators appear as chips under the bar. Click the X on a chip to remove it. **Clear all** removes every filter.

The filters are kept in the address of the page. So you can copy the link and send the same view to a colleague.

## Drill down

1. In the **By Batch** table, click a row. The whole page now shows only that batch.
2. In an annotator table, click a row. The whole page now shows only that person.
3. Combine both to see one person's work in one batch.
4. Remove a chip to go back up.

## The sections

| Section | What it shows |
|---|---|
| **By Batch** | One row per batch: total images, done, done in the time range, verified, flagged, number of annotators, progress. |
| **Annotations Over Time** | Boxes created per interval. |
| **Images Completed Over Time** | Images finished per interval. |
| **Annotator Activity Over Time** | Work per annotator per interval. |
| **Quality Distribution** | Boxes that are okay, blurry, pixelated or too small. |
| **Class Distribution (Top 15)** | Boxes per class, for the 15 biggest classes. |
| **Flagged Images Trend** | Flagged images per interval. |
| **Batch Status Overview** | Number of batches in each status. |
| **Annotator speed, per task** | One row per person and task: images, boxes, time in hours and **Avg s/frame** (seconds per image). See below. |
| **QA Issues by Annotator** | Quality issues per annotator. |

Hover over a chart to read exact values. The chart toolbar can zoom, and can save the chart as a PNG.

## Annotator speed, per task

This table has two groups: **Drawing boxes** and **Classification**. A person who did both kinds of work has one row in each group.

- The two tasks are never mixed. Classifying is one key per image (a second or two). Drawing boxes takes much longer per image. A mixed average would be wrong for both.
- **Avg s/frame** is the total time divided by the total images. It is not an average of the batch averages, so a small batch does not count as much as a big one.
- The colour compares the person with the middle speed of the same task. Green is the middle speed or faster. Amber is up to 1.5 times slower. Red is slower than that. Hover over the number to see the middle speed.
- To see only one task, pick it in the task filter.

## Two things to know

1. **Annotator speed, per task** has no dates behind it. It ignores the time range and always shows all time. It does follow the task, batch and annotator filters.
2. **QA Issues by Annotator** is counted per person, not per batch. It ignores the batch filter. The page shows a note about this when a batch is selected.

## Analytics and Grafana are different things

- **Analytics** (this page) is about the annotation work.
- **Grafana** is about the server: how many requests, how fast, errors, CPU and disk. It is only for the people who run the server.
