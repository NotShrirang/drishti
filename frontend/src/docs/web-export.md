# Export and download

Export gives you the images and their boxes in YOLO format. Only admins can export. A classification batch is exported as one folder per class. See [Classification projects](/docs/web-classify).

## Export a batch

1. Open the batch.
2. Optional: set filters, or tick images, if you want only a part.
3. Click **Download**. The window **Download Batch** opens.
4. Type the **Export Name**. The default is the batch name.
5. Pick the **Export Scope**:

   | Scope | What you get |
   |---|---|
   | **All Images** | Every image of the batch. |
   | **Annotated Images** | Images with the status Annotated. |
   | **Verified Images** | Images with the status Verified. |
   | **Filtered Images** | The images that match your filters. Only shown when filters are set. |
   | **Selected Images** | The images you ticked. Only shown when images are ticked. |

6. Optional: under **How much**, export only a part of the scope. See [Export a part of a batch](#export-a-part-of-a-batch).
7. Optional: tick **Save to server only (skip local download)**. Then the export is written on the server and nothing is sent to your PC.
8. Click **Download**.

The window shows "Downloading... x / y", then "Creating zip archive...", then "Download Complete". The zip opens in a new browser tab. The button **Download to Local Machine** stays in the window, in case the browser blocked the new tab.

> **Warning:** **Annotated Images** does not include verified images. For reviewed data, pick **Verified Images**. For everything that is done, export twice, or pick **All Images**.

## Export a part of a batch

Use this when the whole batch is too big, or when you need a sample. **How much** works on the scope you picked in **Export Scope**.

| Choice | What you get |
|---|---|
| **All** | Every image of the scope. |
| **Percent** | A percent of the scope. Use the slider or type a number from 1 to 100. |
| **Size limit** | As many images as fit in "At most ... GB of images". |

With **Percent** or **Size limit**, a list asks how to pick the images:

| Pick | What it does |
|---|---|
| **Spread evenly** | Every n-th image. For video frames, the export then covers the whole drive. |
| **Random** | A random choice. |
| **First by file name** | The first images in file name order. |

The line below shows what you will get before you start, for example "1,200 of 12,000 images, about 2.4 GB (2 MB per image)". The size is an estimate from the average file size of the scope.

- The images in the export are always in file name order, whatever the pick.
- **Size limit** is grey when the server can not measure the files (for example, when the images are not stored on the server itself). Use **Percent** then.
- The size counts only the images. The label files are small and are not counted.

## What is in the export

```
<export name>_<date and time>/
    images/        the image files
    labels/        one .txt file per image
    classes.txt    the class names
```

Each line of a label file is one box, in YOLO format:

```
<class number> <x centre> <y centre> <width> <height>
```

The four numbers are fractions of the image size, from 0 to 1.

The same folder is kept on the server, in the `downloads` folder.

## Limits

- YOLO is the only export format for boxes.
- One export per batch can run at a time. A second one gives "An export is already in progress for this batch".
- A big batch makes a big zip. If the download is slow or breaks, export a part with **How much**. Or tick **Save to server only** and ask the person who runs the server for the folder.

## Other things you can save

- The chart on the **Stats** tab has a toolbar that saves it as a PNG image.
