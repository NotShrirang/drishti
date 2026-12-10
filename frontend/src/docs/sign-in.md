# Sign in and server address

You use one account in all three apps. An admin creates it for you. There is no sign-up page and no "forgot password" link.

## Your account

- Ask an admin for your **username** and your first **password**.
- The same username and password work on the web, in the desktop app and in the Android app.
- If you forget your password, ask an admin. See [Common questions](/docs/faq#i-forgot-my-password).

## Sign in on the web

1. Open `{{SERVER}}` in a browser.
2. Click **Sign In**.
3. Type your username and password, then click **Sign In**.

You stay signed in for 7 days. After that the site sends you back to the sign-in page.

## The server address

The desktop and Android apps need to know where the server is. You type this once.

The server address for this site is:

```
{{SERVER}}
```

Type it exactly like this, with the `https://` or `http://` at the start.

> **Note:** If you leave out the start, the apps add `http://` by themselves. A server that needs `https://` then does not answer. So always type the full address.

The apps add `/api` at the end by themselves. You do not need to type it. Both apps show the final address under the field, so you can check it before you sign in.

## Sign in to the desktop app

1. Start **Drishti**.
2. Click **Advanced**. The field **Server address** appears.
3. Type the server address from above.
4. Type your **Username** and **Password**.
5. Click **Log in**.

The app remembers the server address, your username and your login. Next time it opens straight on your work.

## Sign in to the Android app

1. Open **Drishti**.
2. Tap **Advanced**. The card **Server** appears.
3. Type the server address from above into **Server address**.
4. Type your **Username** and **Password**.
5. Tap **Sign in**.

## Change your password

| App | Where | Rule |
|---|---|---|
| Web | Click your name at the bottom of the sidebar, then **Change Password** | At least 8 characters |
| Android | Drawer, **Profile**, **Change password** | At least 8 characters |
| Desktop | Not possible in the app. Use the web. | |

Change the first password an admin gave you. The new password works in all three apps.

## When the login expires

A login lasts 7 days.

- **Web**: you are sent to the sign-in page.
- **Desktop**: a box **Session expired** asks for your password. Your unsent work stays on the PC and is sent after you sign in.
- **Android**: a box **Sign in again** asks for your password. Your unsent work stays on the phone.

In the desktop and Android apps you must sign in again as the **same user**. To switch to another user, log out first.

## Sign-in problems

| Message | What it means | What to do |
|---|---|---|
| "Wrong username or password." | The server does not accept this login. | Check for typing mistakes and Caps Lock. Ask an admin to check your account. |
| "Cannot reach the server at ..." | The app got no answer from that address. | Check the server address under **Advanced**. Check your network. Open `{{SERVER}}` in a browser to see if the server is up. |
| "That address answered, but it is not a Drishti server." (Android) | The address belongs to something else. | Fix the address. |
| "That is a different user." | You tried to sign in again as another user after a login expired. | Log out first, then sign in. |
