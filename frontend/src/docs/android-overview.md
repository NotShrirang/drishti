# Android app: screens

The Android app lets you annotate and review by touch. It works offline, and admins can also run batches from it.

To install it, see [Install on Android](/docs/install-android). To sign in, see [Sign in and server address](/docs/sign-in).

## Moving around

**Bottom bar**: the third tab is the main job of your role.

| Role | Bottom bar |
|---|---|
| Data Annotator | **Home**, **Projects**, **My Work** |
| Data Admin, Super Admin | **Home**, **Projects**, **Review**, **Users** |
| ML Engineer | **Home**, **Projects**, **Training**, **Users** |

**Top bar**: the menu button, the **Search** field, the bell for [notifications](#notifications), the sync pill and your avatar.

**Drawer** (menu button): the tabs of the bottom bar, then two groups.

| Group | Items |
|---|---|
| **Manage** (admins) | **My Work** (for roles without a My Work tab), **Training** (Super Admins), **AI Verification**, **Models**, **Analytics** (ML Engineers and Super Admins), **Trash** |
| **You** (everyone) | **Profile**, **Settings**, **Help** and **Downloads** |

**Help** and **Downloads** open these pages of the web app in the phone's browser.

Tips:

- Pull down on most lists to refresh them.
- Tap the tab you are on to go back to its first screen.
- The Back button closes the drawer, then goes back in the tab, then goes to Home, then leaves the app.

## Home

The heading says "Hi" with your name. Your role is below it.

**Annotators see**

- **Images you did today**: the count, a comparison with yesterday, boxes drawn, your streak and the last 14 days.
- **Continue**: the batch with the most work left. Tap it to open its image list. When nothing is left it says "You are all done".
- **Needs attention**: only when you have flagged images.
- **Recent batches**, with **See all**.

**Admins see**

- **Images annotated today**.
- **Where the images are**: Not assigned, Waiting to start, Being annotated, Waiting for review, Verified.
- **Needs attention**: batches that are busy or failed, images that are not assigned, images flagged as wrong. Or "All clear".
- **Team today** and **Recent batches**.
- **Team dashboard**: opens the full team view. See [Admin tools](/docs/android-admin#team-dashboard).
- The button **New batch**.

For Data Admins and Super Admins, a tap on flagged images opens the **Review** tab.

## Notifications

The bell is in the top bar. A badge on it shows the number of unread messages.

1. Tap the bell. The **Notifications** page opens.
2. Unread messages have a coloured background and a dot.
3. Tap a message. If it is about an image, the image opens on the annotate screen. If it is about a training run, the run opens.
4. **Mark all as read** clears the badge.

Messages are about AI admin fixes, tickets and finished training runs. Annotators also see a card at the top, for example "The AI admin fixed 3 of your boxes and flagged 1 of your images. You raised 1 ticket and won 0."

The app checks for new messages once a minute while it runs. New messages can also show in the phone's notification shade. See [Settings](/docs/android-settings#phone-notifications).

## Review (Data Admins and Super Admins)

The **Review** tab lists the work waiting for you to check. See [Admin tools](/docs/android-admin#the-review-tab).

## Training (ML Engineers)

The **Training** tab lists training jobs and runs. Super Admins open it from the drawer. See [Admin tools](/docs/android-admin#training).

## Projects

A project is a group of batches. Every batch belongs to one project.

The **Projects** page shows one card per project. The card has the name and the counts **batches**, **images**, **done** and **pending**. Tap a card to open the batches of that project. **Back** returns to the project list.

Annotators only see projects in which images are assigned to them. The counts are then their own images.

A project is for detection (boxes) or for classification (one class per image). Classification projects and their batches show the word **Classification** on the card. In their image lists, each image shows its class name where a detection batch shows the box count.

## Batches

The batch list opens when you tap a project. Each card shows three preview images, the name, the status, and the counts **images**, **done**, **pending** and **QA issues**. Tap a card to open the batch.

Annotators only see batches in which images are assigned to them.

## Inside a batch

**Tiles at the top**: **Assigned to you** (admins: **Total**), **Not started**, **In progress**, **Annotated**, **Verified**.

**Tabs**

| Tab | What it shows |
|---|---|
| **Images** | A grid of thumbnails. Tap one to annotate it. **Start annotating** opens the first image that is not done. |
| **Stats** | Boxes per class, annotator progress, quality by annotator. |
| **QA issues** | Boxes that failed the quality check. Only shown when there are any. |
| **Flagged** | Flagged and fixed images, with the reason. Tap one to open it. |

**Filter the images**

Tap the **Filters** chip. The sheet **Filter images** has **Status**, **Boxes**, **Quality** and **Has class**. Admins also get **Assignment** and **Assigned to**. Tap **Show images** to apply, or **Clear all**.

**Select images**

Long press a thumbnail to start selecting. Then tap more, or tap **All N**. The bar at the bottom shows what you can do with the selection.

## My Work

My Work lists the projects with images assigned to you. Tap a project to see your batches in it. Annotators find it in the bottom bar. Other roles find it in the drawer, under **Manage**.

- The card **Left to annotate** shows "N of M done, in K batches".
- Each project card shows the number of batches and "N of M done".
- Each batch card has a download button for offline work. See [Offline and sync](/docs/android-offline).
- Tap a card to open the image list.

### The image list

- The chips **All**, **Not started**, **In progress** and **Annotated** filter the list. **Flagged** shows the images a reviewer sent back.
- Annotators do not see verified images here. Admins also get a **Verified** chip.
- Each row shows the number, the file name, the status, the box count and the size. A red line shows the flag reason. An icon shows that the image is on this phone.
- A line "Merge conflict: open the image to pick a version" means someone else changed the boxes after you edited them. See [Merge conflicts](/docs/android-annotate#merge-conflicts).
- Tap a row to annotate that image.
- The list has 100 images per page. The pager is at the bottom.
- **Continue annotating** opens the image you had open last in this batch. If you have not opened one yet, it opens the first image that is not done. This is the same for reviewers.

## Search

Tap the **Search** field in the top bar. You can find pages, settings and batches by name. Admins also find users, models and actions such as "New batch".

The microphone uses the voice typing of your phone.

## Profile and several accounts

Tap your avatar at the top right.

- **Manage your profile**: your name, username and role, and **Change password**.
- **Add another account**: sign in a second user on the same phone.
- Tap another account to switch to it. With two or more accounts, you can also swipe the avatar down or up to switch.
- **Sign out of ...**: signs the current account out.

Each account keeps its own downloads and its own unsent work.
