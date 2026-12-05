# Monk — go live (free)

Everything is free:

- **Lock server:** Supabase "AI Stuff" (free tier). It is already live and tested.
- **Porn filter:** Cloudflare for Families DNS (1.1.1.3). No account needed.
- **Mail:** a Google Apps Script that you own. It sends from your Gmail.

Codes and alerts go to **the partner email**.

Do the 3 steps in this order. Each takes about 5 minutes.

---

## Step 1 — the free mailer (Google Apps Script)

1. Open https://script.google.com and sign in. Any Google account works.
2. Click **New project**.
3. Delete the sample code. Paste all of this file in its place:
   `C:\Users\Administrator\Desktop\Claude Code\monk\.live\MonkMailer.gs`
4. Click **Save** (the disk icon).
5. At the top, pick the function **testMail**. Then click **Run**.
   - Google asks for permission. Click **Review permissions** and pick your account.
   - "Google hasn't verified this app": click **Advanced**, then **Go to … (unsafe)**. This is your own script.
   - Click **Allow**.
   - A mail "Monk: test mail" comes to the partner email
6. Click **Deploy** → **New deployment**.
   - Gear icon → **Web app**.
   - Execute as: **Me**.
   - Who has access: **Anyone**. The secret in the script keeps strangers out.
   - Click **Deploy**. Copy the **Web app URL**. It ends in `/exec`.
7. Plug it in. Run this in a terminal (paste your URL):

```powershell
cd "C:\Users\Administrator\Desktop\Claude Code\monk"; node scripts/set-mail-url.mjs PASTE_THE_EXEC_URL_HERE
```

You see `OK` and get a second test mail. If not, it tells you why.

> Before this step, mails wait in the `monk_outbox` table. They go out by themselves after step 1.

---

## Step 2 — install Monk on the PC

1. Double-click this file:
   `C:\Users\Administrator\Desktop\Claude Code\monk\install\install.cmd`
2. Windows asks for admin. Click **Yes**.
3. The installer does these steps:
   - It stops an old Monk guard, if one runs.
   - It copies Monk to `C:\ProgramData\Monk`.
   - It registers this PC with the lock server. You get a "new device" mail.
   - It sets the browser rules for Chrome and Edge:
     - no Incognito or InPrivate, no guest windows, no new profiles,
     - no proxy and no background running,
     - family DNS inside the browser,
     - safe search on Google, YouTube and Bing.
   - It sets the Windows DNS to the family filter (1.1.1.3 / 1.0.0.3).
   - It lets the Monk shield talk to the guard.
   - It locks the folder rights.
4. The installer then stops and waits. Do **step 3** now, then press **Enter** in the installer window.
5. The installer starts the guard and shows its status. All walls should say **on**.

---

## Step 3 — load the Monk shield (by hand)

Do this in **Chrome** and in **Edge**. Do it while the installer waits at step 2.

**Chrome**
1. Go to `chrome://extensions`.
2. Switch on **Developer mode** (top right).
3. Click **Load unpacked**.
4. Pick the folder `C:\ProgramData\Monk\shield`.
5. Check that "Monk shield" shows the ID `cmidboikmpffeeddnjgcfhkbgkfngphn`.

**Edge**
1. Go to `edge://extensions`.
2. Switch on **Developer mode** (left side).
3. Click **Load unpacked**.
4. Pick the same folder: `C:\ProgramData\Monk\shield`.

Important:

- Without the shield, the guard closes Chrome or Edge 60 seconds after it opens. Load the shield in both browsers.
- Other browsers (Firefox, Brave, Opera, and others) are closed at once. They have no shield.

---

## Use it

- Open the Monk app:

```powershell
cd "C:\Users\Administrator\Desktop\Claude Code\monk"; npm run app
```

- Go to **Lock**. It must say **Live**.
- Start a focus lock there. Pick the sites, topics and apps to block.
- The unlock code comes by mail. It is never shown on the screen.
- **Soft end:** wait 2 minutes, then type the sentence. You get a mail about it.

## Escape hatch (stays until you say the final lock may go live)

| File (in `monk\install\`) | What it does |
|---|---|
| `monk-pause.cmd` | The guard closes and repairs nothing. The DNS filter and browser rules stay. |
| `monk-resume.cmd` | The guard is on again. |
| `uninstall.cmd` | Removes everything: the task, the rules, the native host and the folder, and sets DNS back to automatic. Then remove the shield by hand in both browsers. |

The pause key is `monk\.live\escape.key`.

## Files you must keep private (`monk\.live\`, never in git)

- `server.json`: the server URL, the public key and the enroll token.
- `escape.key`: the pause key.
- `MonkMailer.gs`: the mail secret.
- `extension-key.pem`: it keeps the shield ID the same.

The private signing key and the pepper (the secret that protects the stored codes) are only in Supabase, in the `monk_config` table.

## Honest limits

- **The codes go to your own mail.** You can read them yourself. So a focus lock is a strong speed bump, not a jail. To make it real, put a friend's mail in `monk_config` (the `partner_email` row).
- **You are the only admin.** An admin can run `uninstall.cmd`. A second admin account that only a friend knows is the real fix. I did not do this, because it changes how you log in.
- **Tailscale or a VPN** can bring its own DNS. The browser rules still force the family DNS inside Chrome and Edge.
- **Other apps** with a built-in browser are not checked. One example is the Claude app's browser pane.
- **Any program on this PC can talk to the guard's local port (127.0.0.1:5812).** It cannot unlock anything, because the server signs every state. But it can fake a shield heartbeat.
