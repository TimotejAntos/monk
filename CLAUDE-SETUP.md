# Monk setup, run by Claude Code

This file is for Claude Code. The user pasted a short prompt that points here.
Do the steps in order. Do the work yourself. The user only gives what is listed in "Ask the user for".

## Rules

- This is the user's own Windows PC. They asked for this setup. It changes DNS, browser rules and adds a scheduled task. Do nothing else on the PC.
- Never print secrets. Do not show the contents of `.live\config.sql`, `.live\server.json`, `.live\MonkMailer.gs`, `.live\supabase-token.txt` or the access token. Do not paste them into chat.
- Never commit `.live\`. It is in `.gitignore`.
- Use plain short sentences with the user. Say which step you are on (1 to 8).
- If a step fails, read the error, fix the cause and try again. Ask the user only when you need something from them.
- The escape hatch stays: `install\monk-pause.cmd`, `install\monk-resume.cmd`, `install\uninstall.cmd`.

## Ask the user for (only these)

1. **Partner email.** The person who gets the unlock codes and alerts. Tell them: if it is their own email, they can unlock themselves.
2. **Supabase access token.** They make it at https://supabase.com/dashboard/account/tokens (sign up free first if needed). Name it "monk". It starts with `sbp_`.
3. **First name** (used in the mails). Find the time zone yourself with `node -e "console.log(Intl.DateTimeFormat().resolvedOptions().timeZone)"`.
4. Later, in step 6: the **Apps Script web app URL**.
5. Clicks only the user can do: the Windows admin "Yes", and loading the shield in the browser.

Save the token to `.live\supabase-token.txt` with the Write tool (make the `.live` folder first). Do not echo it in a shell command.
For Supabase CLI calls in PowerShell, load it in the same command:
`$env:SUPABASE_ACCESS_TOKEN = (Get-Content .live\supabase-token.txt -Raw).Trim(); npx --yes supabase <command>`

## 1. Check the PC

- Windows 10 or 11. Node.js 22 or newer (`node -v`). Git. Chrome and/or Edge.
- If Node is missing: `winget install OpenJS.NodeJS.LTS`, then ask the user to restart Claude Code.
- In the monk folder: `npm install`, then `npm test`. It must end with `fail 0`.
- If `extension\rules` is empty: `npm run build:ext`.
- If `.live\server.json` already exists, this PC was set up before. Ask the user: reuse it (skip to step 6) or start fresh (rename `.live` to `.live-old`).

## 2. Supabase project

- List orgs: `npx --yes supabase orgs list` (with the token loaded).
- Make a project named `monk` on the free plan in the nearest region (Europe: `eu-central-1`, US: `us-east-1`):
  `npx --yes supabase projects create monk --org-id <ORG_ID> --db-password <random 24 chars> --region <REGION>`
  Make the password with `node -e "console.log(require('crypto').randomBytes(18).toString('base64url'))"`. Nobody needs it later.
- The free plan allows 2 projects. If the limit is hit, ask the user which existing project to use. That is safe: every Monk table starts with `monk_`.
- Get the 20-letter project ref from `npx --yes supabase projects list`. Wait until the project is healthy (about 1 to 2 minutes). Test with `node scripts/run-sql.mjs --ref <REF> --sql "select 1"` until it says OK.

## 3. Secrets

`node scripts/live-secrets.mjs --ref <REF> --partner <PARTNER_EMAIL> --name <FIRST_NAME> --tz <TIME_ZONE>`

It writes `.live\server.json`, `.live\config.sql` and `.live\MonkMailer.gs`.

## 4. Database

Run these 3, in this order:

```
node scripts/run-sql.mjs --ref <REF> --file supabase/migrations/20261205000000_monk.sql
node scripts/run-sql.mjs --ref <REF> --file .live/config.sql
node scripts/run-sql.mjs --ref <REF> --file supabase/setup/silence-cron.sql
```

Then delete `.live\config.sql`. It holds the private key, and Supabase has it now.
Check: `node scripts/run-sql.mjs --ref <REF> --sql "select count(*) from monk_config" --show` must show 9 or more.

## 5. Deploy the server

`npx --yes supabase functions deploy monk --project-ref <REF> --no-verify-jwt` (with the token loaded).
If the CLI asks for `supabase\config.toml`, run `npx --yes supabase init` once (answer No to the extra questions) and deploy again.
`--no-verify-jwt` is on purpose: the PC signs in with its own device secret.

Check: `curl.exe -s -o NUL -w "%{http_code}" https://<REF>.supabase.co/functions/v1/monk/state` must give **401**. 401 = the server runs and wants a device. 404 or 5xx = not deployed.

## 6. Free mailer (the user does the clicks)

1. Copy the script to the clipboard: `Get-Content .live\MonkMailer.gs -Raw | Set-Clipboard`
2. Open: `Start-Process https://script.google.com/create`
3. Tell the user, one line each:
   - Sign in with the Google account that will SEND the mails.
   - Delete the sample code. Press Ctrl+V. Press Ctrl+S.
   - Pick `testMail` at the top. Click Run. Click Review permissions and allow. On "Google hasn't verified this app": Advanced, then Go to (unsafe). It is their own script.
   - Check the partner inbox (and spam) for "Monk: test mail".
   - Deploy, New deployment, gear icon, Web app. Execute as: Me. Who has access: Anyone. Deploy. Copy the URL that ends in `/exec` and paste it here.
4. Run `node scripts/set-mail-url.mjs <URL>`. It must say OK. The server saves the URL only after a test mail went out.

## 7. Install on the PC (the user does 2 things)

1. Tell the user first: "A Windows admin popup comes now. Click Yes. A black window opens. At step 8 it waits for you."
2. Run: `Start-Process -FilePath "$PWD\install\install.cmd"`
3. Tell the user how to load the shield, while the black window waits:
   - Chrome: open `chrome://extensions`. Switch on Developer mode (top right). Load unpacked. Pick `C:\ProgramData\Monk\shield`.
   - Edge: `edge://extensions`, Developer mode (left side), same.
   - Do it in every Chrome profile they use. A browser without the shield closes 60 seconds after it opens.
   - If Chrome says "Manifest is not valid JSON. Access denied": load the `extension` folder inside the monk folder instead. It is the same shield.
   - Then press Enter in the black window.
4. Wait for the user to say done. Then check: `node scripts/monk-status.mjs`. It must say `OK: all walls are on.` and `"online": true`.
   If a wall is off, read `C:\ProgramData\Monk\guard.log` (the last 40 lines) and fix the cause.

## 8. Finish

- Delete `.live\supabase-token.txt`.
- Tell the user to delete the "monk" token at https://supabase.com/dashboard/account/tokens. It is not needed any more.
- Tell the user to keep the `.live` folder private. It holds the device keys and the escape hatch key.
- Tell the user how to use it: `npm run app`, open the Lock tab (it must say Live), start a focus lock. The unlock code goes to the partner by mail.
- Tell the user the escape hatch: `install\monk-pause.cmd` (guard off), `install\monk-resume.cmd` (guard on), `install\uninstall.cmd` (remove all, then remove the shield by hand).
- Give a short report: project ref, what works, anything that did not work.
