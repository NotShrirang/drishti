# Use Drishti from Claude (MCP)

You can connect Claude to Drishti. Then you can ask Claude in plain words about your projects, batches and training runs, and ask it to start some jobs for you.

This works through **MCP** (Model Context Protocol). MCP is a standard way for an AI app to use the tools of another program. Drishti has its own MCP server with a set of tools for Claude.

It works with:

- Claude on the web (claude.ai)
- the Claude desktop and mobile apps
- Claude Code (the command line tool)

## Who can connect

Only admins: Data Admin, ML Engineer and Super Admin. Annotators cannot connect.

Claude acts **as you**, with your own role. It can do only what you can do in the web app. For example, a Data Admin cannot start training from Claude, because a Data Admin cannot start training in the web app either.

## Find the address

1. In the web app, click your name at the bottom of the sidebar to open **Profile**.
2. Find the card **Claude connections**.
3. Copy the address with **Copy**. It ends in `/mcp`.

If the card says "The MCP server is not set up on this server yet.", ask the person who runs the server.

> **Note:** The MCP address can be different from the web app address `{{SERVER}}`. Always use the address from the Profile page.

## Connect Claude on the web or in the apps

1. In Claude, open **Settings**, then **Connectors**.
2. Add a custom connector. Paste the address from your Profile page.
3. Claude opens a page **Sign in to Drishti**. It lists what Claude will be able to do.
4. Type your normal Drishti username and password. Click **Sign in and allow**.

The sign-in uses OAuth (a standard way to give an app access without giving it your password). Claude never sees your password.

## Connect Claude Code

1. Run this command. Put the address from your Profile page at the end:

   ```
   claude mcp add --transport http drishti <address from Profile>
   ```

2. In Claude Code, type `/mcp` and choose drishti to sign in.
3. The **Sign in to Drishti** page opens in your browser. Sign in with your Drishti account.

## What Claude can do

Claude can read data and start some work. **No tool deletes anything**, and no tool manages users.

**Read**

| Area | What Claude can read |
|---|---|
| Projects and batches | All projects, the batches of a project, the image counts per status, and the boxes and images per class. |
| Image history | Every change to one image: who, from which app, and what. |
| Training | Training jobs, runs, their numbers per epoch, the training log, the queue, and a preview of the data a job would get. |
| Crops | The crop options, and a preview of how many crops per class a crop job would make. |
| AI admin | Whether the judge model runs, the queue, and the recent results. See [AI Verification](/docs/web-ai-admin). |

**Change**

| Area | What Claude can do |
|---|---|
| Training | Create, change and copy a training job. Start, stop and retry a run. Check a run again on its validation images. Save a run as a model. |
| Crops | Start a crop job (a new classification batch made from the boxes of detection batches). |
| AI admin | Turn the judge model on or off. Set a batch to Off, Test run or Live, and set its labelling rules. Make it check a project or batch again. |

Tools that change something are marked as such, so Claude asks you before it uses them. "Check again" for the AI admin only counts the images first, unless you tell Claude to go ahead.

## Good to know

1. Claude reads Drishti data as data. A note or a class name in Drishti cannot give Claude orders.
2. Claude renews its access by itself while you use it. After 30 days without use, sign in again.
3. If your account is turned off, or you are no longer an admin, the connection stops working at once.
4. Too many wrong passwords block sign-in for 15 minutes.

## See and end connections

The card **Claude connections** on your Profile page shows:

| Part | What it shows |
|---|---|
| **Connected** | Each Claude app that is connected, when it was connected and when it was last used. |
| **Recent tool calls** | The last tools Claude used, with a green tick or a red cross. Hover over a row to see the details. |

Click **End connection** to cut off a Claude app. To use it again, connect again from Claude.

A Super Admin sees and can end the connections of every user. Other admins see only their own.
