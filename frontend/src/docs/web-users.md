# Users

The **Users** page is for admins. It shows who has an account, and how the annotators are doing.

## Add a user

1. Click **Add User**. The window **Create New User** opens.
2. Fill in the fields:

   | Field | Rule |
   |---|---|
   | **First Name**, **Last Name** | Optional |
   | **Username** | Required. The user signs in with it. Use lower case with no spaces, so it is easy to type. |
   | **Email** | Optional |
   | **Password** | Required, at least 6 characters |
   | **Role** | Data Annotator (default), Data Admin, ML Engineer or Super Admin |

3. Click **Create User**.
4. Give the user their username, their password and the server address. Point them to the [Downloads](/downloads) page for the apps.
5. Ask them to change the password after the first sign-in. See [Sign in](/docs/sign-in#change-your-password).

See [Roles](/docs/roles) for what each role can do. Any admin can create a user of any role.

## What you cannot do on this page

The web app has no screen for these:

- Reset the password of another user.
- Delete an account. You can only switch it off. See [Deactivate a user](#deactivate-a-user).
- Change a role, a name or an email.

The Android app can edit a user. See [Android app: admin tools](/docs/android-admin#users). For a password reset, ask the person who runs the server.

A username can be changed with the pencil icon in the table, on a wide screen. Only Data Admins and ML Engineers see the pencil.

## The count cards

**Super Admins**, **ML Engineers**, **Data Admins**, **Data Annotators**: the number of accounts with each role.

## Annotator Progress & Performance

One row for each annotator, over all batches.

| Column | Meaning |
|---|---|
| **Batches** | Batches in which the person has images. |
| **Annotated** | Their images with the status Annotated. |
| **Verified** | Their images that an admin verified. |
| **Pending** | Their images that are not done yet. |
| **Progress** | Done as a percent of assigned. |

Click **Show Speeds** for more columns. **Hide Speeds** hides them again.

| Column | Meaning |
|---|---|
| **Per Image (boxes)** | Average time for one image in box batches. |
| **Per Image (classify)** | Average time for one image in classification batches. |
| **Per Box** | Average time for one box. |
| **Boxes/min** | Boxes per minute. |
| **Total Boxes** | Boxes made in box batches. |
| **Total Time** | Work time of both tasks together. |

"N/A" means the person has no recorded work of that kind. Hover over a per image number to see how many images it is based on.

The two tasks are kept apart because classifying is one key per image. It takes a second or two. Drawing boxes takes much longer. One average of both would be wrong for both tasks.

> **Note:** Breaks longer than 60 seconds are not counted as work time. In the web app, time is only recorded when the annotator saves by hand with Ctrl+S. The desktop and Android apps send the time with every save. So speed numbers of people who annotate in the browser can be too low or missing.

## All Users

The tabs **All**, **SUPER ADMIN**, **ML ENGINEER**, **DATA ADMIN** and **DATA ANNOTATOR** filter the table by role.

| Column | Meaning |
|---|---|
| **User**, **Email**, **Role** | The account. |
| **Annotations** | Boxes the user made. |
| **QA Validated** | Boxes of the user that the quality check has looked at. |
| **QA Issues** | Boxes that the quality check marked. |
| **Error Rate** | QA issues as a percent of QA validated. |
| **Status** | Active. Deactivated users are not listed. |

## Deactivate a user

Use this when someone leaves the team. The account is switched off, not deleted.

1. Click **Deactivate** in the user's row.
2. If the user still has unfinished images, the window shows how many. Keep the box ticked to unassign them, so you can give them to someone else.
3. Click **Deactivate user**.

What happens:

- The user is signed out at once on the web, desktop and Android apps, and can not sign in again.
- The user leaves the Users page and every list for assigning work.
- Finished work, boxes and stats of the user stay as they are.

Who can do it:

| You are | You can deactivate |
|---|---|
| Super Admin | Anyone except yourself |
| ML Engineer, Data Admin | Data annotators |

**You can not undo this in the app.** Only the admin panel can bring a user back:

1. Open `/admin/` on the server and sign in. You need an account with staff access.
2. Go to **Users** and set the filter **Active** to **No**.
3. Tick the user, choose the action **Reactivate selected users** and click **Go**.

The user can sign in again with the old password. Images that were unassigned do not come back by themselves. Assign them again.
