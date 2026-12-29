# Android app: settings and problems

## Settings

Open the drawer and tap **Settings**. Or open **Profile** and tap **Settings**.

| Section | What it has |
|---|---|
| Account | Your account and the sync pill. |
| **Server** | The server address, and **Check and switch**. |
| **Appearance** | **System**, **Light** or **Dark**, and the app **Colour**. The annotate screen is always dark. |
| **Annotating** | The **Auto save** switch. On by default. |
| **Notifications** | The **Phone notifications** switch. On by default. |
| **On this phone** | The size of the downloaded images, the number of changes waiting to send, and **Remove downloads**. |
| **Log out** | Signs you out. |

### App colour

Under **Appearance**, **Colour** sets the main colour of the app. Tap a round swatch:

| Swatch | Colour |
|---|---|
| The wallpaper icon | **Phone wallpaper**: the colours of your phone's wallpaper (Android 12 and newer). On an older phone this gives **Drishti blue**, and the name says so. |
| The others | A fixed colour: **Drishti blue**, **Teal**, **Green**, **Amber**, **Rose** or **Purple**. |

The swatch you picked has a check mark, and its name shows above the swatches. The change shows at once.

### Phone notifications

With **Phone notifications** on, new messages from the bell also show in the phone's notification shade, for example a finished model or an answered ticket. Tap one to open its image or training run. If the message is for another account on this phone, the app switches to that account first.

The first time after sign-in, Android asks if Drishti may show notifications. Allow it, or nothing shows in the shade.

> **Note:** The app checks for messages once a minute, only while it runs. Phone notifications work while the app is open or was used in the last few minutes. When Android has stopped the app, nothing arrives.

### Auto save

With **Auto save** on, the app saves 1.5 seconds after each change. With it off, the app still saves when you go to another image, leave the screen, or switch to another app.

### Change the server address

Use this when the same server gets a new address. For example, the office Wi-Fi address and the internet address of one server.

1. Settings, **Server**.
2. Type the new **Server address**.
3. Tap **Check and switch**.

The app tests the address with your login first.

| Result | Meaning |
|---|---|
| "Now using ..." | It worked. Your downloads and unsent work stay. |
| "Could not reach ... Use it anyway?" | The address did not answer. **Use anyway** keeps it, and the app keeps trying. |
| "This server does not know your login." | It is a different server. Log out, then sign in on the new server. |
| "That address answered, but it is not a Drishti server." | Check the address. |

### Log out

Tap **Log out**. If changes are not sent yet, the app tells you how many. They stay on the phone and are sent after you sign in again as the same user. Downloads also stay on the phone.

## Problems

### I cannot sign in

| Message | Fix |
|---|---|
| "Enter your username and password." | Fill in both fields. |
| "Wrong username or password." | Check for typing mistakes. Try the same login on the website. |
| "Cannot reach the server at ..." | Tap **Advanced** and check the server address. It must be `{{SERVER}}`. Check the Wi-Fi or mobile data. |

The most common mistake is the start of the address. If the server uses `https://`, you must type `https://`. Without it the app uses `http://`.

### The pill stays on "Offline"

1. Open `{{SERVER}}` in the phone's browser. If that fails too, the problem is the network or the server.
2. If the website works, check the address under Settings, **Server**.
3. You can keep working on images that are on the phone.

### "N waiting" does not go down

- You are offline. It sends when the server is back.
- Your login expired. Look for the box **Sign in again**.
- Keep the app open. It does not send in the background.

### An image does not open

"This image is not on this phone and the server is not reachable." You are offline and the image was never downloaded. Tap **Try again** when the network is back. Next time, download the batch on My Work before you go offline.

### I drew a box when I wanted to move one

Tap the box first to select it, then drag it. Tap **Undo** to remove the box you drew by mistake.

### I cannot draw small boxes

Zoom in with two fingers first. A very small drag makes no box.

### My finger covers the spot

Look at the round magnifier. It shows the area under your finger while you draw.

### The phone is full

Settings, **On this phone**, **Remove downloads**. Unsent work stays.

### "App not installed" when I update

See [Install on Android](/docs/install-android#update). Do not uninstall before your work is synced.

### "Your role is not allowed to do this."

Your account does not have the right for this action. See [Roles](/docs/roles).

### A message says "Someone else changed the boxes"

The image has a merge conflict. Open it and tap **Merge conflict**, then pick **Keep mine**, **Take theirs** or **Keep both**. See [Merge conflicts](/docs/android-annotate#merge-conflicts).

### I get no phone notifications

1. Check that **Phone notifications** is on in Settings.
2. Check that Android allows notifications for Drishti (Android settings, Apps, Drishti, Notifications).
3. Open the app now and then. It only checks for messages while it runs.

The bell in the top bar always has all messages.

### Help in the app

The drawer has **Help** and **Downloads**. They open these help pages and the download page in the phone's browser.

## What to tell your admin

1. Your phone model and Android version.
2. The exact message on screen. A screenshot is best.
3. The batch name and the image file name.
4. What the sync pill says.
