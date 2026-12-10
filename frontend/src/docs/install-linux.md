# Install on Linux

The desktop app runs on 64-bit Linux (x86_64). Get the file from the [Downloads](/downloads) page.

## What you need

- A 64-bit Intel or AMD processor. There is no ARM build.
- A distro from about 2014 or newer (glibc 2.17 or newer).
- X11 or Wayland, and a working OpenGL driver.
- About 8 MB of disk space for the app, plus space for the images you keep offline.

## Ubuntu, Debian, Linux Mint, Pop!_OS (.deb)

1. On the [Downloads](/downloads) page, download **Ubuntu and Debian package (.deb)**. The file is named `drishti-desktop_<version>_amd64.deb`.
2. Open a terminal in the folder with the file. Usually that is `~/Downloads`:

   ```
   cd ~/Downloads
   ```

3. Install it. Replace `<version>` with the number in the file name:

   ```
   sudo apt install ./drishti-desktop_<version>_amd64.deb
   ```

4. Start **Drishti** from the app menu.

The `./` before the file name is needed. Without it, apt looks for the package on the internet and does not find it.

## Other distros (.tar.gz)

Use this on Fedora, Arch, openSUSE and any other distro.

1. Download **Other Linux (.tar.gz)**. The file is named `drishti-desktop-<version>-linux-x86_64.tar.gz`.
2. Unpack it and run the install script:

   ```
   cd ~/Downloads
   tar xzf drishti-desktop-<version>-linux-x86_64.tar.gz
   cd drishti-desktop-<version>
   ./install.sh
   ```

3. Start **Drishti** from the app menu.

`./install.sh` installs for your user only, into `~/.local`. It needs no password. To install for all users of the PC, run `sudo ./install.sh`. That installs into `/usr/local`.

## Sign in

See [Sign in and server address](/docs/sign-in).

## Update

You do not need to install again. The app checks for a new version by itself, and needs no sudo for it. See [Desktop app: updates](/docs/desktop-updates).

## Uninstall

| Installed with | Command |
|---|---|
| .deb | `sudo apt remove drishti-desktop` |
| `./install.sh` | `./install.sh --remove` in the unpacked folder |
| `sudo ./install.sh` | `sudo ./install.sh --remove` |

Uninstalling keeps your login, your offline images and your unsent work. To remove those too, see [Reset the app](/docs/desktop-troubleshooting#reset-the-app).

## Where the app keeps its files

| What | Folder |
|---|---|
| Program (.deb) | `/usr/bin/drishti-desktop` |
| Program (install.sh) | `~/.local/bin/drishti-desktop` or `/usr/local/bin/drishti-desktop` |
| Settings and login | `~/.config/drishti-desktop/config.json` |
| Offline images, unsent work | `~/.local/share/drishti-desktop/` |
| Downloaded update | `~/.local/share/drishti-desktop/app/` |

## If the app does not start

Start it from a terminal to see the error:

```
drishti-desktop
```

`drishti-desktop --version` prints the version. More help is in [Desktop app: fix problems](/docs/desktop-troubleshooting).
