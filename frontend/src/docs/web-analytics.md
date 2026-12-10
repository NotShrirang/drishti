# Analytics

The **Analytics** page shows how much work was done, by whom, in which batch, and how good it was. Only ML Engineers and Super Admins can open it.

## The controls

| Control | What it does |
|---|---|
| **Time range** | From **Last 1 Hour** to **All Time**. Everything on the page follows it, with the two exceptions below. |
| **Interval** | The size of one point in the charts over time, for example one hour or one day. |
| **Refresh** | Loads the numbers again. |
| **Batch** | Show only one or more batches. |
| **Annotator** | Show only one or more annotators. |

The chosen batches and annotators appear as chips under the bar. Click the X on a chip to remove it.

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
| **Top Annotators by Volume** | Annotators ranked by amount of work. |
| **QA Issues by Annotator** | Quality issues per annotator. |

Hover over a chart to read exact values. The chart toolbar can zoom, and can save the chart as a PNG.

## Two things to know

1. **Top Annotators by Volume** has no dates behind it. It ignores the time range and always shows all time.
2. **QA Issues by Annotator** is counted per person, not per batch. It ignores the batch filter. The page shows a note about this when a batch is selected.

## Analytics and Grafana are different things

- **Analytics** (this page) is about the annotation work.
- **Grafana** is about the server: how many requests, how fast, errors, CPU and disk. It is only for the people who run the server.
