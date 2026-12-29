# Android app: offline and sync

The Android app saves every change on the phone first, then sends it to the server. So you can annotate without network.

## The sync pill

The pill is in the top bar, in the drawer, in Settings and on your Profile.

| Pill | Meaning |
|---|---|
| **Synced** | Everything you did is on the server. |
| **Sending N** | N changes are on their way. |
| **Offline** | The server does not answer. Nothing is waiting. |
| **Offline, N waiting** | N changes are saved on the phone and wait for the server. |

In the top bar, the pill is short and shows only the number.

## Download a batch for offline work

Do this while you have network.

1. Open **My Work**.
2. Tap the download button on the batch card (**Download for offline**).
3. The card shows "Preparing", then "Downloading X of Y", then **On this phone**.

Tap the button again during a download to stop it. Later, tap **Check for new images** to get images that were assigned to you after the download.

Only batches in My Work can be downloaded. Every image you open while online is also kept on the phone by itself.

## What works offline

| Works offline | Needs the server |
|---|---|
| My Work and image lists from the saved copy | Sign in |
| Open and annotate any image that is on the phone | Open an image that is not on the phone |
| Save, auto save, **Mark as fixed** | Verify, flag, delete (admins) |
| Set or clear the class of an image (classification) | Raise a ticket against the AI admin |
| Solve a merge conflict that is already on the phone | Notifications |
| Read the last saved copy of Home, Batches, Users, Models and Analytics | Assign, new batch, export, quality check |
| | Trash, change password, AI Verification actions, training |

When a page shows an old copy, it says "You are offline. This is the copy saved on this phone."

If you open an image that is not on the phone while offline, the app says so, and loads the image by itself when the network is back.

## How your work is sent

1. Every save goes to the phone's storage first.
2. The app sends the oldest change first.
3. If the server does not answer, the app tries again after 3 seconds, then waits longer each time, up to 30 seconds.
4. When the network returns, a message says "Back online. Syncing your work."

A box save also carries a short fingerprint of the boxes you started from. If someone else changed the boxes on the server since, the server refuses the save. Nothing is overwritten. Your boxes stay on the phone, and the image gets a merge conflict. See [Merge conflicts](/docs/android-annotate#merge-conflicts).

## Planned server maintenance

The app asks the server once a minute if a maintenance stop is planned. When one is coming, a note at the top shows a countdown, for example "Server maintenance in 4 min 20 s", and what is new after the stop. After a few seconds the note shrinks to a small chip. Tap the chip to read it again.

You can keep working through the stop. Your saves stay on the phone and are sent when the server is back.

> **Note:** The phone does not download images by itself before the stop. If you want to work through it, use **Download for offline** on your batch first.

> **Warning:** The app only sends while it is open. It does not sync in the background. After working offline, open the app with network on and wait until the pill says **Synced**.

Unsent work is never removed by the app. It stays on the phone through log out, and it is sent after the **same user** signs in again.

## Changes that were not accepted

Sometimes the server refuses a change. The usual reason: the image was reassigned or deleted.

- A message says the server refused a change for an image.
- **My Work** shows a card "N changes were not accepted", with up to 5 images and the error.
- The app does not try these again. There is no retry button.

Tell your admin which images are listed before you tap **Clear**. Clear removes the list for good.

## Free up space

Open **Settings**. Under **On this phone** you see the size of the downloaded images.

Tap **Remove downloads** to delete saved images and lists. Unsent work stays.

Every image you open is kept on the phone, so the storage grows over time. Remove downloads when the phone gets full.

## When your login expires

A box **Sign in again** covers the app and says your work is saved on the phone. Type your password. Sending starts again after that.

## Before you change phone or uninstall

1. Open the app with network on.
2. Wait until the pill says **Synced**.
3. Check that My Work shows no card "changes were not accepted".
4. Check that no image in your lists shows "Merge conflict". Solve those first.

Uninstalling the app deletes unsent work.
