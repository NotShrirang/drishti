# Roles and what each can do

Every account has one role. An admin picks it when the account is created.

| Role | For whom |
|---|---|
| **Data Annotator** | People who draw boxes. |
| **Data Admin** | People who run batches: create, assign, review. |
| **ML Engineer** | Same as Data Admin, plus Analytics and permanent deletes. |
| **Super Admin** | Same rights as ML Engineer, with a few gaps (see below). |

In these pages, "admin" means Data Admin, ML Engineer and Super Admin together.

## What an annotator sees

- Only batches in which images are assigned to them.
- Inside a batch, only their own images. The counts are also only their images.
- Pages: Dashboard, Projects, My Work, Profile, Downloads, Help, and the **Notifications** bell.

Only Data Annotators can get images assigned. Admins cannot be picked in the assign window.

## Rights table

| Action | Annotator | Data Admin | ML Engineer | Super Admin |
|---|---|---|---|---|
| Draw and edit boxes | Yes | Yes | Yes | Yes |
| Mark a flagged image as fixed | Own images | Yes | Yes | Yes |
| See all batches and all images | No | Yes | Yes | Yes |
| Create a batch | No | Yes | Yes | Yes |
| Edit classes | No | Yes | Yes | Yes |
| Assign and reassign images | No | Yes | Yes | Yes |
| Verify and flag images | No | Yes | Yes | Yes |
| Run the quality check | No | Yes | Yes | Yes |
| [AI Verification](/docs/web-ai-admin) page | No | Yes | Yes | Yes |
| Raise a ticket against the AI admin | Own images | No | No | No |
| [Connect Claude (MCP)](/docs/mcp) | No | Yes | Yes | Yes |
| Export a batch | No | Yes | Yes | Yes |
| Mark a batch completed | No | Yes | Yes | Yes |
| Upload and manage models | No | Yes | Yes | Yes |
| Create users | No | Yes | Yes | Yes |
| Deactivate a user | No | Annotators only | Annotators only | Anyone except yourself |
| Open Trash and restore images | No | Yes | Yes | Yes |
| Delete a batch | No | No | Yes | Yes |
| Delete images forever | No | No | Yes | Yes |
| Model training | No | No | Yes | Yes |
| Analytics | No | No | Yes | Yes |
| Rename a batch, a model or a username (web) | No | Yes | Yes | No |

## Things to know

1. **Any admin can create a user of any role**, also a Super Admin.
2. **A Super Admin cannot rename** batches, models or usernames in the web app. The pencil icon only shows for Data Admins and ML Engineers.
3. **A Data Admin sees the "Delete Forever" button in Trash, but it fails** with "Failed to permanently delete images". Only ML Engineers and Super Admins can delete forever.
4. **The web app has no screen to change a user's role** or reset another user's password. It can turn an account off with **Deactivate** on the Users page. See [Users](/docs/web-users#deactivate-a-user). The Android app can also turn an account off with the switch **Can sign in**. For the rest, ask the person who runs the server.
