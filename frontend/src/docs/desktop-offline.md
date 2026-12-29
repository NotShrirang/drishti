# Desktop app: offline and sync

The desktop app saves every change on the PC first. Then it sends the change to the server in the background. So you can keep working when the network is slow or gone.

## The connection badge and the red ribbon

The badge is in the top bar of the lists and in the status bar of the annotate screen.

| Badge | Meaning |
|---|---|
| **Online** (green) | The server answers. |
| **All synced** | Everything you did is on the server. |
| **N to sync** | N changes are saved on this PC and wait to be sent. |
| **N rejected** | The server refused N changes. See [Rejected changes](#rejected-changes). |

When the server does not answer, **Online** goes away and a red ribbon shows across the top of every screen. It says:

1. Why the server cannot be reached. See the table below.
2. "You can keep working. Your changes are saved on this PC.", or how many changes are waiting.
3. When the next try is ("Next try in ..."), and a **Try now** button.
4. What you can do about it.

You do not have to click anything to sync. When the server is back, the ribbon goes away and the app sends the waiting changes by itself, oldest first.

## Why the server cannot be reached

The app looks at the network error and tells you the reason in plain words.

| Ribbon says | What it means | What to do |
|---|---|---|
| "No internet connection on this PC" | This PC has no working network. | Check the network cable or Wi-Fi. If other PCs in the office have the same problem, the office internet is down. |
| "No internet connection on this PC (the server's name can not be looked up)" | The PC could not turn the server name into an address. This usually also means no internet. | Same as above. |
| "The internet connection is too slow or keeps dropping" | The server did not answer in time. | The office internet is unstable. It usually comes back by itself. |
| "The connection to the server broke off" | The connection started and then stopped. | Same as above. |
| "The server is not answering. It may be restarting" | The server address answers, but the server refused the connection. | Wait a few minutes. If it stays like this, tell your admin. |
| "Server not reachable" | Any other network problem. | Check the network. If it stays like this, tell your admin. |

The sign-in screen and the image panel show the same reason. At the end they add "(Details: ...)" with the technical error. Send that text to your admin when you ask for help.

## Batches are saved on this PC by themselves

When an annotator opens an image of a batch while online, the app starts to save the whole batch on this PC in the background: the image list, the boxes and the image files. It gets one file at a time and pauses while you wait for an image, so your work does not slow down. After a restart it goes on where it stopped.

So you usually do not need to do anything before the network drops. Admins do not get this. They use **Download for offline**.

## Download a batch for offline work

Use this to save a whole batch at once, with progress. Do this while you are online, before you go offline.

1. On the work list, click **Download for offline** on the batch.
2. The **Offline copy** column counts up. Wait until it shows the full number in green.
3. The message "Download finished: N images ready offline" appears.

To stop a download, click **Cancel download**. Only one download runs at a time. A download you ask for goes before a download the app started by itself. Images that are already on the PC are skipped.

Every image you open while online is also kept on the PC by itself.

## What works offline

| Works offline | Needs the server |
|---|---|
| Open the work list and image lists you loaded or downloaded before | Sign in |
| Open any image that is on this PC | Open an image that is not on this PC |
| Draw, edit, save | **Download for offline** |
| **Mark as Rectified** | The tabs Stats, QA Issues, Flagged and Needs fixing |
| Admins: Verify and Flag | Quality check |
| Raise a ticket against the AI admin | Notifications |
| Solve a merge conflict that is already on this PC | Check for updates |
| Filters and sorting, if the batch was downloaded | |

If you open an image that is not on the PC while offline, the app says "This image is not saved on this PC and the server is not reachable." Press `D` for the next image. The image loads by itself when the network is back.

## What happens to your work

1. You save. The change goes into a file on this PC.
2. The app sends it to the server.
3. If the server does not answer, the app tries once more after 1 second.
4. After two misses in a row, the app goes into offline mode. The red ribbon shows at the top. Everything you save stays on this PC.
5. While offline, the app checks for the server by itself. It waits 1 second, then 2, 4, 8 and so on, up to 512 seconds (about 8 and a half minutes) between checks.
6. When the server answers, the app goes back online and sends what is waiting.

The ribbon shows when the next check is. **Try now** in the ribbon checks right away.

## Safe sending on a bad network

On a bad network, a change can reach the server while the answer gets lost. The app then sends the change again. The server makes sure that it applies each change only once:

1. Each PC has its own id.
2. Each waiting change gets a number the first time it is sent. A retry keeps the same number.
3. The server applies a number from this PC only once. It also never applies an older change after a newer one for the same image.

So a retry never doubles a change, and an old change never overwrites a newer one.

A box save also carries a short fingerprint of the boxes you started from. If someone else changed the boxes since, the server refuses the save and you get a merge conflict. A class, a review or **Mark as Rectified** carries the version of the image you saw. If someone else changed the image first, the server refuses it and the app shows the image as it is now. See [Annotate](/docs/desktop-annotate#when-someone-else-changed-the-image-first).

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

A save sends the full list of boxes of the image. If the server's boxes changed after this PC loaded the image, the server does not take the save. You get a merge conflict and pick which boxes to keep. Nothing is overwritten without your choice. See [Merge conflicts](/docs/desktop-annotate#merge-conflicts).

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

Click **Manage** next to it, or **⚙ Settings** in the top bar. The **Settings** window opens. Under **Saved on this PC** it lists each batch with its **Images** and **Disk** size.

- **Remove**, then **Yes**: deletes the images and boxes of that batch from this PC.
- **Clear everything**: deletes all saved images and lists for your user. It asks "Clear offline cache?" first. It also stops the batches that the app was saving by itself.

Unsent work and rejected changes are always **kept**. After that, images load from the server again.

A batch is also removed by itself once all its images are done and verified, and nothing of it waits to be sent.

## Session expired while offline work is waiting

A login lasts 7 days. When it ends, the box **Session expired** asks for your password. Syncing stops until you type it. Your unsent work stays safe on the PC.
