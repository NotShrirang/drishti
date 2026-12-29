# Desktop app: fix problems

## I cannot sign in

| Message | Cause | Fix |
|---|---|---|
| "Cannot reach the server at ..." | Wrong server address, no network, or the server is down. The next lines say which one. See [Why the server cannot be reached](/docs/desktop-offline#why-the-server-cannot-be-reached). | Follow the hint in the message. If the internet works, click **Advanced** and check the address. It must be `{{SERVER}}`. Open that address in a browser to see if the server is up. |
| "Wrong username or password." | The login is not right. | Check Caps Lock. Try the same login on the website. Ask an admin. |
| "Server error ..." | The server had a problem. | Try again in a minute. Tell your admin if it stays. |
| The **Log in** button is grey | A field is empty. | Fill in the username, the password and the server address under **Advanced**. |

## A red ribbon is at the top

The app cannot reach the server. The first line of the ribbon says why.

| Ribbon starts with | What to do |
|---|---|
| "No internet connection on this PC" | Check the network cable or Wi-Fi. Ask a colleague if their PC has internet. If not, the office internet is down. |
| "The internet connection is too slow or keeps dropping" or "The connection to the server broke off" | The network is unstable. Keep working. The app sends your work when the line is stable again. |
| "The server is not answering. It may be restarting" | Wait a few minutes. Tell your admin if it stays. |
| "Server not reachable" | Open `{{SERVER}}` in a browser. If the website works but the app does not, check the server address: log out, click **Advanced** on the sign-in screen and compare. |

Click **Try now** to check again at once. You can keep working on images that are on this PC. See [Offline and sync](/docs/desktop-offline).

## "N to sync" does not go down

- The app is offline. It sends when the server is back.
- Your login has expired. Look for the box **Session expired** and type your password.
- The server has a problem with one change. Changes are sent in order, so the others wait behind it. Tell your admin if the number stays for more than a few minutes while you are online.

Do not delete any app folder to "fix" this. The waiting work is in there.

## An amber ribbon says "merge conflict"

Someone else changed the boxes of an image after you opened it. Your boxes are kept on this PC. Click **Open** in the ribbon, then pick **Keep mine**, **Take theirs** or **Keep both** in the **⚠ Merge conflict** bar above the image. See [Merge conflicts](/docs/desktop-annotate#merge-conflicts).

If you do not see the bar, update the app. From version 0.1.16, **Open** opens the image in a **Merge conflicts** list, so the bar always shows.

## A message says someone else changed the image

The message starts with the file name and says who changed the image and what they did, for example that a reviewer verified it. Your change came after their change to the same image, so the server did not take it. The image now shows the server's version. Look at it again and redo your change if it is still needed.

## An image does not load

| Message | Cause | Fix |
|---|---|---|
| "This image is not saved on this PC and the server is not reachable." | You are offline and the image was never downloaded. | Press `D` for the next image. It loads when the network is back. |
| "Image file not available" | The server has no file for this image. | Tell your admin the file name. |
| "Cannot decode image" | The file is broken, or of a type the app cannot read. | Open the image again. The app downloads it fresh. If it still fails, tell your admin. |

The app reads JPEG, PNG, BMP and WebP images.

## The lists are empty or old

- "No assignments yet": no images are assigned to you. Ask your admin.
- "Could not refresh from the server. Showing the last copy saved on this PC.": you are offline. The numbers may be out of date.
- Click **Refresh** when you are online again.

## The image looks stretched

Tick **Keep aspect ratio** in the right panel of the annotate screen. With it off, the image fills the whole space and can look wider or taller than it is. The boxes are saved correctly in both modes.

## The mouse is slow or the app stutters (Linux)

The PC may be drawing without the graphics card. Run this in a terminal:

```
glxinfo | grep renderer
```

If the answer contains `llvmpipe`, the graphics driver is not working. Ask your IT person to install the right driver.

## Windows says "Windows protected your PC"

The installer is not code signed, so Windows warns. Click **More info**, then **Run anyway**. Only do this for a file you downloaded from your own Drishti server.

## The app opens no second window

That is on purpose. Only one copy runs per user. Starting the app again brings the open window to the front.

## See error messages

The app writes no log file.

- **Linux**: start the app from a terminal with `drishti-desktop`. Messages appear in the terminal.
- **Windows**: there is nothing to look at. Note the message on screen and tell your admin.

`drishti-desktop --version` prints the version. The work list also shows it as **App v...**.

## Reset the app

Try these in order. Close the app before you delete a folder.

### 1. Clear the cache

On the work list, click **⚙ Settings** (or **Manage** next to **Offline cache**). Click **Remove** on one batch, or **Clear everything**. This deletes saved images and lists. Unsent work is kept. This is safe.

### 2. Forget the login and settings

Delete the settings folder:

| System | Folder |
|---|---|
| Linux | `~/.config/drishti-desktop/` |
| Windows | `%APPDATA%\drishti-desktop\` |

The app then asks for the server address and your login again. Unsent work is kept.

### 3. Remove a broken update

Delete only the `app` folder inside the data folder:

| System | Folder |
|---|---|
| Linux | `~/.local/share/drishti-desktop/app/` |
| Windows | `%LOCALAPPDATA%\drishti-desktop\app\` |

The installed version then starts.

### 4. Full reset

Delete the whole data folder:

| System | Folder |
|---|---|
| Linux | `~/.local/share/drishti-desktop/` |
| Windows | `%LOCALAPPDATA%\drishti-desktop\` |

> **Warning:** This folder holds the work that is not on the server yet, and your boxes of images with a merge conflict. Deleting it loses that work for good. Only do this when the badge says **All synced** and there is no merge conflict ribbon, or when an admin tells you to.

## What to tell your admin

When you ask for help, send:

1. The app version (**App v...** on the work list).
2. Your system: Windows 10, Windows 11, or the Linux distro.
3. The exact message on screen. A photo or screenshot is best.
4. The batch name and the image file name.
5. What the connection badge says, and the full text of the ribbon at the top, with the "(Details: ...)" part if there is one.
