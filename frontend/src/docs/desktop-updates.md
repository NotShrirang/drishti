# Desktop app: updates

The desktop app updates itself. You do not need to download an installer again, and you need no admin rights or sudo.

## When the app checks

1. About 20 seconds after it starts.
2. After each sign-in.
3. Every 6 hours while it is open.
4. When you click **Check for updates**. The button is on the work list and on the sign-in screen.

Next to **App v...** you see the result:

| Text | Meaning |
|---|---|
| "Checking for updates..." | The check is running. |
| "Up to date" | You have the newest version that the server offers. |
| "v... available" | A newer version is ready to download. |
| "Update check failed" | The server did not answer. Hover over the text to see the reason. |
| "(auto update off)" | This copy of the app cannot update itself. Install a normal release from the [Downloads](/downloads) page. |

## Install an update

1. A popup **Update available** says "Version X is out. You have version Y." It also lists what is new.
2. Pick one:

   | Button | What it does |
   |---|---|
   | **Update now** | Downloads the new version and restarts the app. |
   | **Later** | Closes the popup. It comes back the next time you start the app. |
   | **Skip this version** | Never asks again for this version. |

3. After **Update now**, the window **Updating** says the app restarts by itself when it is done. Your work is saved first.
4. To keep working during the download, click **Keep working**. When the download is ready, a blue button **Restart to update** appears. Click it when you have a moment.

If you never click **Restart to update**, the new version starts the next time you open the app.

The popup does not open while you are on the annotate screen. It waits until you go back to a list.

To get a skipped version after all, click **Update to v...** in the top bar of the work list.

## Is it safe?

Yes. The app only installs an update that is signed with the publisher's key, which is built into the app. A fake or damaged download is thrown away.

Your work is saved before the app restarts. Unsent changes stay on the PC and are sent by the new version.

## If an update fails

A popup **Update failed** shows the reason and says "Nothing changed. You can keep using this version." Click **Try again** or **Close**.

| Reason | What to do |
|---|---|
| "server not reachable" | Check the network. Try again later. |
| "download failed" | Try again. |
| "signature check failed. The update was not installed." | Do not try to get around this. Tell your admin. |
| "could not save update" | The disk may be full. Free some space. |

If the new version cannot start, the installed version starts in its place.

As a last resort, download the installer from the [Downloads](/downloads) page and install it over the old version. Your work stays.

## What came in recent versions

The newest version is 0.1.16. Update to get all of these.

| From version | What is new |
|---|---|
| 0.1.11 | The AI admin's colours and results on the boxes, `Ctrl+I`, tickets against the AI admin, the bell with notifications, merge conflicts, batches saved on the PC by themselves, and the **⚙ Settings** window with the disk use per batch. |
| 0.1.12 | Class buttons in classification batches are easier to read. |
| 0.1.13 | The red ribbon says why the server cannot be reached. |
| 0.1.14 | Changes are sent safely on a bad network, so a retry never doubles a change. |
| 0.1.15 | The merge conflict ribbon has an **Open** button. |
| 0.1.16 | **Open** opens a **Merge conflicts** list, so the conflict bar always shows on the image. |

If you see a merge conflict ribbon but no conflict bar on the image, you have an older version. Update the app.

## The app never goes back

The app only moves to a higher version number. If a release was bad, the fix comes as a new, higher version.
