# Android app: settings and problems

## Settings

Open the drawer and tap **Settings**. Or open **Profile** and tap **Settings**.

| Section | What it has |
|---|---|
| Account | Your account and the sync pill. |
| **Server** | The server address, and **Check and switch**. |
| **Appearance** | **System**, **Light** or **Dark**. The annotate screen is always dark. |
| **Annotating** | The **Auto save** switch. On by default. |
| **On this phone** | The size of the downloaded images, the number of changes waiting to send, and **Remove downloads**. |
| **Log out** | Signs you out. |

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

## What to tell your admin

1. Your phone model and Android version.
2. The exact message on screen. A screenshot is best.
3. The batch name and the image file name.
4. What the sync pill says.
