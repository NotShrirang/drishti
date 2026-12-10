# Export and download

Export gives you the images and their boxes in YOLO format. Only admins can export.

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

6. Optional: tick **Save to server only (skip local download)**. Then the export is written on the server and nothing is sent to your PC.
7. Click **Download**.

The window shows "Downloading... x / y", then "Creating zip archive...", then "Download Complete". The zip opens in a new browser tab. The button **Download to Local Machine** stays in the window, in case the browser blocked the new tab.

> **Warning:** **Annotated Images** does not include verified images. For reviewed data, pick **Verified Images**. For everything that is done, export twice, or pick **All Images**.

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

- YOLO is the only export format.
- One export per batch can run at a time. A second one gives "An export is already in progress for this batch".
- A big batch makes a big zip. If the download is slow or breaks, tick **Save to server only** and ask the person who runs the server for the folder.

## Other things you can save

- The chart on the **Stats** tab has a toolbar that saves it as a PNG image.
