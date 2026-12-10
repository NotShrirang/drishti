# Desktop app: offline and sync

The desktop app saves every change on the PC first. Then it sends the change to the server in the background. So you can keep working when the network is slow or gone.

## The connection badge

The badge is in the top bar of the lists and in the status bar of the annotate screen.

| Badge | Meaning |
|---|---|
| **Online** (green) | The server answers. |
| **Offline** (red) | The server does not answer. The app keeps trying. |
| **All synced** | Everything you did is on the server. |
| **N to sync** | N changes are saved on this PC and wait to be sent. |
| **N rejected** | The server refused N changes. See [Rejected changes](#rejected-changes). |

You do not have to click anything to sync. When the server is back, the app sends the waiting changes by itself, oldest first.

## Download a batch for offline work

Do this while you are online, before you go offline.

1. On the work list, click **Download for offline** on the batch.
2. The **Offline copy** column counts up. Wait until it shows the full number in green.
3. The message "Download finished: N images ready offline" appears.

To stop a download, click **Cancel download**. Only one download runs at a time. Images that are already on the PC are skipped.

Every image you open while online is also kept on the PC by itself.

## What works offline

| Works offline | Needs the server |
|---|---|
| Open the work list and image lists you loaded or downloaded before | Sign in |
| Open any image that is on this PC | Open an image that is not on this PC |
| Draw, edit, save | **Download for offline** |
| **Mark as Rectified** | The tabs Stats, QA Issues, Flagged and Needs fixing |
| Admins: Verify and Flag | Quality check |
| Filters and sorting, if the batch was downloaded | Check for updates |

If you open an image that is not on the PC while offline, the app says "This image is not saved on this PC and the server is not reachable." Press `D` for the next image. The image loads by itself when the network is back.

## What happens to your work

1. You save. The change goes into a file on this PC.
2. The app sends it to the server.
3. If the server does not answer, the app tries once more after 1 second.
4. After two misses in a row, the app goes into offline mode. The badge shows **Offline**. Everything you save stays on this PC.
5. While offline, the app checks for the server by itself. It waits 1 second, then 2, 4, 8 and so on, up to 512 seconds (about 8 and a half minutes) between checks.
6. When the server answers, the app goes back online and sends what is waiting.

Point at the **Offline** badge to see when the next check is. **Refresh** on My Work checks right away.

## Planned server maintenance

From version 0.1.5, the app asks the server once a minute if a maintenance stop is planned. When one is coming:

1. A yellow bar at the top shows a countdown, for example "Server maintenance in 4 min 20 s". **What's new** in the bar shows what changes after the stop.
2. The app saves your next images on this PC by itself, up to 400 images that are not done yet. The batch you opened last comes first. You do not need to press **Download for offline**.
3. When the server stops, keep working. The app is in offline mode and your saves stay on this PC.
4. When the server is back, the bar goes away, your saves are sent, and a message shows what is new.

Admins get the images of the batch they have open. Annotators get the images of all their batches.

Waiting changes survive closing the app, a crash, a restart of the PC and a log out. They are sent when the **same user** signs in again to the **same server** on **this PC**.

> **Warning:** Unsent work lives only on this PC. It is not sent from another PC or under another user. Before you change PC or hand the PC to someone else, connect to the network and wait for **All synced**.

## Offline boxes can be old

**Download for offline** does not refresh images that are already on the PC. While offline you see the boxes as they were when this PC last loaded the image. Your own unsent edits always show.

A save sends the full list of boxes of the image and replaces what the server has. The app does not merge. So two people should not edit the same image. With normal assignment this does not happen, because each image belongs to one annotator.

## Rejected changes

Sometimes the server refuses a change. The usual reasons: the image was reassigned to someone else, or it was deleted.

- A message appears: "Server rejected a change for image ... It is kept in the failed list on My Work."
- The badge shows **N rejected**.
- The app does not try that change again.

To look at them, click **N rejected changes** on the work list. The window **Changes the server rejected** shows the image, the batch, the change and the error.

- **Close** keeps the list.
- **Dismiss all** deletes these records for good.

> **Warning:** Before you click **Dismiss all**, tell your admin which images are in the list. After that the work cannot be recovered.

## Free up disk space

**Offline cache** on the work list shows how much space the saved images take.

Click **Clear cache** to delete the saved images and lists for your user. Unsent work and rejected changes are **kept**. After that, images load from the server again.

## Session expired while offline work is waiting

A login lasts 7 days. When it ends, the box **Session expired** asks for your password. Syncing stops until you type it. Your unsent work stays safe on the PC.
