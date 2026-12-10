# Install on Windows

The desktop app runs on Windows 10 and Windows 11, 64-bit. Get the file from the [Downloads](/downloads) page.

## What you need

- Windows 10 or 11, 64-bit, on an Intel or AMD processor.
- A working graphics driver (OpenGL 2 or newer). Every normal PC has this. A virtual machine without a graphics driver may not work.
- About 8 MB of disk space for the app, plus space for the images you keep offline.
- You do **not** need admin rights.

## Install with the installer (recommended)

1. On the [Downloads](/downloads) page, download **Windows installer**. The file is named `drishti-desktop-<version>-windows-x64-setup.exe`.
2. Open the file.
3. Windows may show a blue box "Windows protected your PC". This appears because the installer is not code signed. Click **More info**, then **Run anyway**.
4. Follow the installer. It installs for your Windows user only, into `%LOCALAPPDATA%\Programs\Drishti`. You cannot choose another folder.
5. On the last page, leave **Start Drishti now** ticked and finish.

The installer adds a shortcut named **Drishti** to the Start menu and to the desktop.

Then sign in. See [Sign in and server address](/docs/sign-in).

## Use the portable zip

Use this when you cannot run installers.

1. Download **Windows portable zip**. The file is named `drishti-desktop-<version>-windows-x64.zip`.
2. Unpack it anywhere, for example on the desktop.
3. Open the folder `Drishti-<version>` and run `drishti-desktop.exe`.

The portable version makes no shortcuts. It updates itself the same way as the installed version.

## Update

You do not need to install again. The app checks for a new version by itself. See [Desktop app: updates](/docs/desktop-updates).

If the installer says "Drishti is running. Please close it, then click Retry.", close the app and click **Retry**. Your work is saved, so closing is safe.

## Uninstall

1. Open Windows **Settings**, then **Apps**.
2. Find **Drishti** and click **Uninstall**.

This removes the program, the shortcuts and downloaded updates. It keeps your login, your offline images and your unsent work. To remove those too, see [Reset the app](/docs/desktop-troubleshooting#reset-the-app).

For the portable version, delete the folder you unpacked.

## Where the app keeps its files

| What | Folder |
|---|---|
| Program | `%LOCALAPPDATA%\Programs\Drishti` |
| Settings and login | `%APPDATA%\drishti-desktop\config.json` |
| Offline images, unsent work | `%LOCALAPPDATA%\drishti-desktop\` |
| Downloaded update | `%LOCALAPPDATA%\drishti-desktop\app\` |

To open one of these, press `Win+R`, paste the path and press Enter.
