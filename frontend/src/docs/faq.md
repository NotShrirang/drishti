# Common questions

## Accounts

### I forgot my password

There is no reset link. Ask an admin. An admin cannot see your old password, and the apps have no screen to reset it. The person who runs the server can set a new one.

### How do I change my password?

On the web, click your name at the bottom of the sidebar. In the Android app, open **Profile**. See [Sign in](/docs/sign-in#change-your-password).

### Can I use the same account on several devices?

Yes. The same username works on the web, the desktop app and the Android app at the same time.

### What is the server address?

`{{SERVER}}`

Type it with the `https://` or `http://` at the start. See [Sign in and server address](/docs/sign-in#the-server-address).

## For annotators

### I see no batches

No images are assigned to you yet. Ask your admin. In the desktop app, click **Refresh**. In the Android app, pull down on the list.

### I cannot draw a box, the class list is empty

The batch has no classes yet. An admin must add them with **Labels** on the batch page of the web app.

### The class I need is missing

Only an admin can add a class, in the web app. Tell your admin the name you need.

### The model's boxes are already correct. What do I do?

- Desktop app: press `Ctrl+S`, then `D`.
- Android app: tap **Save**, then **Next image**.
- Web app: Save does nothing without a change. Move one box a little and back, so there is a change to save.

### How do I skip an image?

Go to the next image without changing anything. There is no skip button. The image stays "In progress".

### Where do I see what the reviewer wants me to fix?

| App | Where |
|---|---|
| Web | Batch page, **Issues** tab |
| Desktop | Batch, **Needs fixing** tab |
| Android | Batch, **Flagged** tab |

After fixing, mark the image as fixed. See [the flag and fix loop](/docs/web-review#the-flag-and-fix-loop).

### What does the blue "Flagged by AI Admin" tag mean?

The AI admin (a program that checks images) found a problem on your image. If you think it is wrong, raise a ticket. See [What annotators see](/docs/web-ai-admin#what-annotators-see).

### I deleted an image by mistake

It is in Trash. Ask an admin to restore it.

### I pasted boxes and my own boxes are gone

Paste replaces all boxes. Press `Ctrl+Z` (desktop) or tap **Undo** (Android) right away, before you go to another image.

### Is my work safe when the network drops?

In the desktop and Android apps, yes. Work is saved on the device first and sent later. See [Desktop: offline and sync](/docs/desktop-offline) and [Android: offline and sync](/docs/android-offline).

In the web app, no. It needs the network to save.

### Why are my speed numbers low or empty?

Breaks longer than 60 seconds are not counted. In the web app, time is only recorded when you save by hand with `Ctrl+S`.

### Why do I see a merge conflict?

Someone changed the boxes of the image after you opened it. It can be a reviewer, the AI admin, or you in another tab or app. The server refused your save, so nothing was overwritten. Pick **Keep mine**, **Take theirs** or **Keep both**. See [Merge conflict](/docs/web-annotate#merge-conflict).

### What is the bell in the sidebar?

**Notifications**. It tells you when the AI admin changed a box on your image, when your ticket is closed, and when your training run is done or failed. Click a message to open the image or the run. See [Notifications](/docs/web-dashboard#notifications).

## For admins

### Annotators do not see the new batch

Assign images to them. Annotators only see batches in which they have images. See [Assigning work](/docs/web-assign#assign-images).

### Can I assign only some of the images now?

Yes. In **Assign**, under **How many to assign**, pick **Percent** or **Number**. The images are taken in import order, and the rest stay unassigned for later. See [Assign images](/docs/web-assign#assign-images).

### How does Speed-Based assigning decide?

It splits the images so that everyone finishes this batch at about the same time. It uses each person's images per day on this project, and the images they already have pending in this batch. See [Speed-Based](/docs/web-assign#speed-based).

### Why are classification speeds shown apart from box speeds?

Classifying is one key per image and takes a second or two. Drawing boxes takes much longer per image. One average of both would be wrong for both tasks. So the Users page, Analytics, the Dashboard and the assign window keep each task apart. See [Users](/docs/web-users#annotator-progress-performance) and [Analytics](/docs/web-analytics#annotator-speed-per-task).

### Who changed this image?

The server keeps a record of every change to every image. The web app has no screen for it yet. Ask the person who runs the server. See [Image history](/docs/web-annotate#image-history).

### My upload fails or stops

The file may be too big. The limit is 500 MB, and it can be about 100 MB through a public internet address. Use a Google Drive link shared as "Anyone with the link", or ask the person who runs the server to import the file on the server.

### The batch has no classes after the import

The zip had no label files next to the images. Add the classes with **Labels**. See [how label files are read](/docs/web-batches#tab-1-annotated-frames).

### Can I delete a class?

No. A saved class cannot be deleted, and its ID cannot be changed. You can rename it.

### Can I run a model on a batch that already exists?

No. A model only runs when a batch is created from videos.

### Can I export in COCO or another format?

No. YOLO is the only export format.

### The export has fewer images than I expected

**Annotated Images** leaves out verified images. Pick **Verified Images** or **All Images**. Also check that **How much** is set to **All**. See [Export](/docs/web-export).

### The batch is too big to export

Export a part of it. In **Download**, under **How much**, pick **Percent** or **Size limit**. See [Export a part of a batch](/docs/web-export#export-a-part-of-a-batch).

### The quality check stopped

It runs in your browser tab, or in the app that started it. Closing the tab or the app stops it. On the web, open the batch page again within 1 hour and it continues.

### How do I turn off an account?

On the web: **Users**, then **Deactivate** in the user's row. See [Deactivate a user](/docs/web-users#deactivate-a-user). In the Android app: **Users**, tap the user, turn off **Can sign in**.

### Can Claude work with Drishti?

Yes, for admins. Connect Claude with the address on your Profile page. See [Use Drishti from Claude (MCP)](/docs/mcp).

### How do I undo "Mark Completed"?

There is no button for it. Ask the person who runs the server.

## Apps

### Is there an app for Mac or iPhone?

No. Use the web app in the browser.

### Does the desktop app update itself?

Yes. See [Desktop app: updates](/docs/desktop-updates).

### Does the Android app update itself?

No. Download the new APK from the [Downloads](/downloads) page and install it over the old app.

### Windows or Android warns that the file is unsafe

The apps are not from an app store and are not code signed, so the system warns. This is expected for files from your own Drishti server at `{{SERVER}}`. Do not install Drishti files from anywhere else.

### How do I move to a new PC or phone?

1. On the old device, connect to the network and wait until everything is synced.
2. Install the app on the new device and sign in.
3. Download your batches for offline work again, if you need that.

Unsent work does not move between devices.
