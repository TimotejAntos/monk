# Monk — plan

Status (5 Dec 2026): **Phases A–F are built and tested in safe mode. Phase G (go live) is not started.** Nothing is installed on the PC. See section 6 for what is built and what is not live.
Date: 4 Dec 2026. Based on `Desktop\Claude Code\blocker-teardown\FINDINGS.md` and `PLAN.md` (the "Lockbox" plan).

Monk = Tim's own blocker for his Windows PC.
- **Porn shield:** porn and all 18+ content blocked. Always on. No off switch in the app.
- **Focus sessions:** Tim picks sites, topics and apps, plus a time. They are blocked until the time ends.
- **The key:** a random unlock code. Only the partner gets it, by email. Tim never sees it.
- **The app:** a copy of Hindsight (Tim's own Rize-style tracker), renamed Monk. Same look, same tracking, plus the blocker.

Labels: **[seen]** = from the teardown code. **[docs]** = from vendor docs. **[check]** = I believe this is true, but I test it in the build before I trust it.

---

## 0. What I found on this PC (4 Dec)

| Fact | Why it matters |
|---|---|
| Windows 10 **Home** 22H2 (build 19045) | No Group Policy editor, no AppLocker, no Windows Sandbox, no Hyper-V, no BitLocker. Chrome still reads policies from the registry, so that part works. |
| Tim's daily account is the **built-in Administrator** (SID ends in `-500`). It is the **only** admin account. | Today Tim can undo any blocker. Windows does not let you take the built-in Administrator out of the Admins group. So the fix is a **new normal account** for daily use (see section 3). |
| Chrome 158 installed. No Chrome policies set yet. | Clean start. |
| Node 24 installed. Go, .NET, Deno, Supabase CLI are not installed. | Go goes into `~/tools` as a zip (no admin needed). |

---

## 1. Architecture — 6 layers

Think of a castle.
- **Wall** = stops the site (DNS, extension).
- **Bolts** = stop Tim from taking the wall down (policies, guard, normal account).
- **Key** = opens a lock early (server + partner email).

```
                 ┌──────────────────────── Supabase (partner owns it) ───────────────┐
                 │  edge function "monk"  ·  monk_ tables  ·  Resend email → PARTNER  │
                 └───────────────▲───────────────────────────────────────────────────┘
                                 │ HTTPS, signed answers, server time
   Windows PC  ┌─────────────────┴──────────────┐
               │ 4. Monk Guard (Windows service, │◄── named pipe ──► 6. Monk app (Electron UI)
               │    runs as SYSTEM, every 5 s)   │
               └──┬─────────┬──────────┬────────┘
                  │         │          │ native messaging
     repairs ────►│         │          ▼
   3. Chrome/Edge policies  │   2. Monk extension (MV3) inside Chrome
     (registry, HKLM)       │      declarativeNetRequest + page-word check
                            ▼
                1. NextDNS (CLI service on the PC) ──► NextDNS cloud: porn list, SafeSearch, bypass block
```

### Layer 1 — NextDNS, the outer wall
What it does: every app asks DNS "where is site X?" before it can open it. NextDNS answers "nowhere" for porn. This covers every browser and every app, on PC and iPhone, with one list.

- **Same profile as the iPhone.** Settings:
  - Parental Control → **Porn** category on. Also gambling, dating if Tim wants.
  - **SafeSearch** forced (Google, Bing, DuckDuckGo…). **YouTube Restricted Mode** on.
  - **Block Bypass Methods** on (blocks VPN, proxy and other-DNS sites).
  - Security → **block newly registered domains** and **parked domains**.
  - Extra lists: OISD NSFW, StevenBlack porn (in NextDNS "Denylist"/blocklists).
- **On the PC: the official NextDNS CLI**, installed as a Windows service (`nextdns install -profile <id>` + `-auto-activate`). It sends all DNS over encrypted DoH to the profile and points Windows to itself (127.0.0.1).
  - Why the CLI, not plain DNS numbers: plain IPs need "linked IP" updates on a home connection and are easy to change. The CLI needs no linked IP and survives Wi-Fi changes, hotspots and travel.
  - Why not Windows' own DoH: on Windows 10 there is no proper DoH setting. **[check]**
- **Windows Firewall rules** (set as admin, Tim cannot change them): block outgoing port 53 and 853 to every address except through the NextDNS service. So no app can quietly use another DNS server.
- **Who holds the NextDNS password: the partner.** Otherwise Tim logs in and turns the porn switch off. (The iPhone guide already says this.)

### Layer 2 — the Monk Chrome extension, the inner wall
Manifest V3. One extension does both jobs.

**Engine: `declarativeNetRequest`** — BlockSite's engine **[seen]**. Chrome itself blocks the request before the page loads. Better than LeechBlock's tab swap, where the page starts to load first.
- **Porn shield = static ruleset** shipped inside the extension. One rule can hold a long `requestDomains` list, so ~100k porn domains fit in a few rules. **[check]** size limits in the build. It is a second copy of the DNS wall, for the day DNS fails.
- **Focus session = dynamic rules** (`updateDynamicRules`). Tim's chosen sites go in when a session starts and come out when the server says it ended.
- Blocked page → redirect to the extension's own `blocked.html` (Monk look, shows time left, never the code).

**Topic check: LeechBlock's `checkKeyword` idea [seen].** A content script reads the page title, meta tags and visible text.
- Porn shield: an 18+ word list in **English + Slovak**, with a score. One word is not enough ("breast cancer" must pass). A high score → block page.
- Focus topics: Tim's own words ("football", "crypto"…). A hit → block page.
- YouTube and X are single-page apps. So the script also watches title changes (`MutationObserver`) and checks each new video or post.

**Talks to the guard** through **native messaging** (`connectNative`). A small `monk-host.exe` is started by Chrome and passes messages to the guard's pipe.
- Why native messaging, not a localhost web port: no open port that other programs can poke. The open connection also keeps the MV3 service worker awake.
- The extension sends a **heartbeat every 10 s**. No heartbeat for 60 s while Chrome runs → the guard closes Chrome. (Cold Turkey's rule [docs].)

**Install it as "unlisted" on the Chrome Web Store.**
- Why: on a Windows PC that is not in a company domain, Chrome only force-installs extensions **from the Web Store**. A self-hosted extension is ignored. **[docs]**
- Cost: a $5 one-time Web Store developer account. Review takes a few days.
- Other way: enroll the PC in Chrome Enterprise Core (free, needs a Google admin account with a domain). More setup. I do not pick it.
- While building: load it unpacked into a **separate test browser**, never Tim's real Chrome.

### Layer 3 — Chrome and Edge policies, the bolts
Written to `HKLM\SOFTWARE\Policies\Google\Chrome` (and `…\Microsoft\Edge`). Only an admin can write there. Chrome must obey them.

| Policy | Value | Why |
|---|---|---|
| `ExtensionInstallForcelist` | `<monk-id>;https://clients2.google.com/service/update2/crx` | Installs Monk. It cannot be removed or switched off. |
| `ExtensionSettings` | allow list: Monk + Tim's current extensions; block all others (`"*": blocked`) | Stops VPN and proxy extensions. |
| `IncognitoModeAvailability` | `1` (off) | Incognito skips extensions. |
| `BrowserGuestModeEnabled` | `0` | Guest windows skip extensions. |
| `BrowserAddPersonEnabled` | `0` | No new clean profiles. |
| `DnsOverHttpsMode` + `DnsOverHttpsTemplates` | `secure` + `https://dns.nextdns.io/<profile-id>` | Chrome's own DNS goes to NextDNS too. Even if Windows DNS breaks, Chrome still filters. Better than "off". |
| `ProxySettings` | `{"ProxyMode":"direct"}` | No proxy tricks. |
| `ForceGoogleSafeSearch` / `ForceBingSafeSearch` / `ForceYouTubeRestrict` | `1` / `2` / `1` (moderate) or `2` (strict) | SafeSearch also at browser level. |
| `SafeSitesFilterBehavior` | `1` | Google's own adult filter, a free extra wall. |
| `DeveloperToolsAvailability` | `0` (default) | Dev tools work for Tim's work, but not on force-installed extensions. |

- Note: Chrome will show "Managed by your organization". That is normal.
- **Edge cannot be uninstalled from Windows.** So Edge gets the same policies (`InPrivateModeAvailability=1`, guest off, DoH to NextDNS, Monk force-installed from the Chrome store **[check]**). If that check fails, the guard closes Edge windows instead. Apps that use Edge inside (`msedgewebview2.exe`) are never touched.
- **Firefox, Brave, Opera, Tor and others:** the guard closes them (layer 4). Firefox policies are an option later.

### Layer 4 — Monk Guard, a Windows service as SYSTEM (Cold Turkey's idea [docs])
A small program that starts with Windows, before Tim logs in. A normal user cannot stop it, change it or delete it.

**Language: Go.** One small `.exe`, no runtime to swap, built-in Windows service support (`golang.org/x/sys/windows/svc`), low memory, fast start. The NextDNS CLI is Go too.
- Other way: Node packed as one exe + WinSW wrapper. Same language as the app, but bigger, and two parts to guard. I do not pick it.

**Every 5 seconds it checks:**

| Check | How | If wrong |
|---|---|---|
| DNS | NextDNS service running; adapters point to 127.0.0.1; `test.nextdns.io` answers with our profile id; a known porn domain resolves to 0.0.0.0 | Restart service, reset adapter DNS, log tamper |
| Policies | Read the registry values, compare with the signed config | Write them back, log tamper |
| Extension | Heartbeat from each open Chrome; extension files match the pinned hash | Close Chrome after 60 s, log tamper |
| Browsers | New process list: file version info (product name), not the exe name, so renamed copies are caught | Close non-allowed browsers (Firefox, Brave, Opera, Tor, portable Chromium…) |
| Chrome start switches | Read the command line of `chrome.exe` | Close it if it has `--disable-extensions`, `--proxy-server`, `--host-resolver-rules`, `--remote-debugging-port`, `--load-extension` |
| Hosts file | Hash of `C:\Windows\System32\drivers\etc\hosts` | Put it back, log tamper |
| Clock | Compare PC time with server time | Re-sync time, log tamper. (Locks never use the PC clock anyway.) |
| Focus apps | Process names Tim picked (Steam, Discord…) during a session | Close them |
| Server | Signed state every 30 s | Offline → keep the last state, stay locked |

- Service recovery is "restart on failure". It is also registered under `SafeBoot\Network`, so it runs in Safe Mode too.
- The device secret lives in `C:\ProgramData\Monk\` with an ACL for SYSTEM only. Tim's account cannot read it.
- **The guard owns the state. The app is only a screen.** If Tim kills the app, nothing changes.

### Layer 5 — the lock server (Supabase + email)
**One edge function `monk` + 5 tables**, all with RLS on and no public access. Only the function (service role) can read or write.

| Table | Holds |
|---|---|
| `monk_devices` | device id, hash of the device secret, last seen |
| `monk_locks` | kind (`focus`), sites, topics, apps, `ends_at` (server time), status |
| `monk_codes` | lock id, **hash** of the code, tries, used at |
| `monk_events` | append-only log: start, extend, unlock, wrong code, tamper, silence |
| `monk_allow_requests` | a site Tim says is wrongly blocked; waits for the partner |

**Routes:** `GET /state` · `POST /focus/start` · `POST /focus/extend` · `POST /unlock` · `POST /event` · `POST /allow/request` · `GET /allow/approve?t=…` (link in the partner's email).

**The code**
1. Tim starts a focus session. The server makes a random 8-character code (`7F3K-9QXA`, no 0/O/1/I), from `crypto.getRandomValues`.
2. It emails the code **only to the partner**. The partner email is a function secret (`PARTNER_EMAIL`), **never in code, never in the app**.
3. It saves only `HMAC-SHA256(pepper, code)`. The real code is forgotten. A database leak does not give the code.
4. 5 wrong tries → 1 hour wait + email to the partner.
5. After an unlock the code is dead. The next lock gets a new code.

**Rules the server enforces**
- **Time = server time.** The PC clock does nothing.
- **A lock can only get longer.** `extend` only moves `ends_at` later. Nothing moves it earlier, except a correct partner code. (LeechBlock's "only grow" rule [seen].)
- **Offline = still locked.** The guard keeps the last signed state. A focus session that ends while the PC is offline ends when the PC is back online.
- **Answers are signed (Ed25519).** The public key is inside the guard. A fake local server cannot unlock anything.
- **Tamper events are logged and emailed** ("Chrome policy removed at 23:14").
- **Silence alarm:** a `pg_cron` job checks every 15 min. No heartbeat for 2 h during a session, or 24 h at any time → email to the partner. This is how a Windows reinstall gets noticed.

**Porn shield and the code.** The porn shield has no "unlock". The partner code is only for:
- ending a focus session early,
- approving one wrongly blocked site (an allow request → the partner gets an email with an Approve link),
- the uninstall (also needs the admin password, which the partner holds).

**Email: Resend.** It needs a domain Tim owns (Resend's test sender can only mail the account owner, not a partner). Tests use a **mock mail server** that only saves emails to a file.

**Who owns the server: the partner.** Whoever owns the Supabase project can change any row. So: a new Supabase org + project, Resend and NextDNS accounts under the partner's email and password. Tim builds it, then the partner changes the passwords and turns on 2FA.

### Layer 6 — the Monk app (from Hindsight)
- `Desktop\Claude Code\rize-clone` is copied to `Desktop\Claude Code\monk`. **The `rize-clone` folder is never changed.**
- Renamed Monk everywhere (app name, window title, `%APPDATA%\Monk\monk.db`, package name). Hindsight's own look stays: black instrument panel, violet `#8b6cff`, Onest font, pill tabs. No Rize name, logo or assets.
- Kept: tracking, timeline, Overview, Reports, Preferences, AI summaries, `.electron-dist` start (old Avast lock), no `-EncodedCommand`.
- **New tab "Monk" (the lock / focus screen):**
  - Shield panel: 6 layer lights (DNS, extension, policies, guard, server, account) — green, amber or red.
  - Start focus: time (25 m / 50 m / 2 h / until 18:00 / custom), sites (presets: YouTube, X, Reddit, Instagram, news, plus your own), topics (words), apps.
  - Running session: big countdown ring (server time), "Make it longer", "Ask partner for the code", code box.
  - Tamper log and unlock history.
  - Partner card: shows "Partner: set ✓" only. Never the email, never a code.
- Hindsight's soft "Is this a distraction?" pop-up stays for normal days. Monk focus sessions are the hard version.
- The app talks to the guard over a named pipe `\\.\pipe\monk`. Tim's account can only ask for things that make it **stricter** (start, extend) or send a code attempt.

---

## 2. Gaps and attack list

"Normal account" = Tim's daily account is not an admin, and the partner holds the admin password (section 3).

| # | Escape | Fix | Left over |
|---|---|---|---|
| 1 | Admin rights | Daily normal account. Partner holds the admin password. UAC asks for it. | **None of the fixes below hold without this.** |
| 2 | Safe Mode | A normal account is still normal in Safe Mode. Guard and NextDNS are registered for Safe Mode. Changing DNS needs admin. | Small |
| 3 | Reinstall Windows / boot a USB stick | BIOS password and boot order locked by the partner. Silence alarm emails the partner. | **Cannot block.** Only detect. Takes hours and leaves a trail. |
| 4 | Edge | Same policies, or the guard closes it. | Small |
| 5 | Other browsers (Firefox, Brave, Opera) installed per user, no admin needed | Guard closes them by file version info. DNS still blocks porn in them. | Small |
| 6 | Portable or renamed browsers | Guard reads version info, not the file name. DNS still blocks porn. | A self-built browser with fake version info passes the guard, but not DNS. |
| 7 | VPN apps | Install needs admin (drivers). NextDNS blocks VPN sites. | Small |
| 8 | Proxy apps with no install (Psiphon-style) | Chrome `ProxySettings` = direct, other browsers closed, NextDNS bypass block. | Small |
| 9 | Tor Browser | Guard closes it (it is Firefox inside). Tor goes by IP, so DNS cannot stop it. | Medium, only if the guard misses it. |
| 10 | Hosts file | Needs admin. Guard checks it. | None |
| 11 | System clock | A normal user cannot change the time. Locks use server time. | None |
| 12 | Task Manager | A normal user cannot kill a SYSTEM service. Killing the app or `monk-host` does nothing (heartbeat stops → Chrome closes). | None |
| 13 | Uninstall | Needs admin. Uninstall without the partner code → tamper email. | None |
| 14 | New Chrome profile or `--user-data-dir` | `BrowserAddPersonEnabled=0`. Machine policies apply to every profile anyway. | None |
| 15 | Chrome start switches (`--disable-extensions` …) | Guard reads the command line and closes Chrome. | None |
| 16 | Chrome's own DoH or another DoH | DoH policy points to NextDNS. Firewall blocks other DNS. NextDNS blocks known DoH servers. | Small |
| 17 | Microsoft Store apps (no admin needed on Home) | `RemoveWindowsStore` does not work on Home. Guard closes Store browsers. DNS covers the rest. | Small |
| 18 | A second Windows account | Making one needs admin. HKLM policies, DNS and guard cover all accounts. Guest account stays off. | None |
| 19 | Editing the extension files | Chrome checks Web Store extension files and repairs them. Guard checks the pinned hash. | None |
| 20 | Pushing a "fake" extension update as the Web Store owner | Guard pins the extension hash. A new version needs the partner to approve the new hash. | None |
| 21 | Tim logs into NextDNS, Supabase or Resend | Partner owns those accounts and passwords. | None, if the passwords really move. |
| 22 | Pulling the network cable | Offline = still locked. Events queue and send later. | None |
| 23 | 18+ content inside normal sites (X, Reddit, Telegram web) | Page-word check, SafeSearch, optional full block of X / Reddit. | **Medium.** DNS cannot block part of a site. An image check (nsfwjs) is a later phase. |
| 24 | Desktop apps (Telegram, Discord) | DNS does not see inside them. Guard can block chosen apps, always or during focus. | Medium |
| 25 | Another device (laptop, TV, friend's PC) | iPhone has its own guide. | **Cannot fix.** |
| 26 | Asking the partner nicely | Every code is logged. | Human, not tech. |
| 27 | "Reset this PC" from the recovery screen | Needs admin from Settings. From the recovery screen **[check]**. Silence alarm catches it. | Detect only. |

**The honest core.** If Tim stays admin, Monk is a speed bump: strong, loud, but he can always remove it. With a normal daily account and the partner holding every admin password, the only ways out take hours (new Windows, other device) and the partner gets an email. That is as good as any PC blocker can be.

---

## 3. The account problem (must decide)

Tim works every day as the **built-in Administrator**. Windows does not allow removing that account from the Admins group.

The fix:
1. Make a **new normal account** (e.g. `Tim`) for daily use.
2. Move the working files: `Desktop\Claude Code`, `~/tools`, git and SSH keys, Claude Code settings, npm globals. Chrome sync brings the browser back.
3. The partner sets a new password on `Administrator` and keeps it.
4. Admin jobs (installs) then need the partner. Option for later: the partner code opens a **15-minute admin window** (the guard adds Tim to Admins, then removes him, and emails the partner).

Cost: about half a day of moving things, then some friction for installs. I do this only with Tim's yes, at the very end.

---

## 4. Build order

Each phase ends with a test. Nothing touches Tim's real Chrome, registry, DNS or accounts until the "Go live" phase, and each step there needs his yes.

| Phase | What | Decision and why | Test |
|---|---|---|---|
| **A. App copy** | Copy `rize-clone` → `monk` (no `node_modules`, no `.git`, no `.env` secrets), rename, run `npm run app`. | Same app, different features. Hindsight is already approved by Tim. | App starts from `.electron-dist`, demo data only. |
| **B. Design gate** | One new screen: the Monk lock / focus screen, with `impeccable`. Show Tim. | Tim rejects plain screens. One approved screen first. | **Tim's yes before phase C.** |
| **C. Lock server** | Edge function logic + SQL migration + mock mail server. Runs locally first (Node mock of the same routes). | Logic is tested before any real project exists. | Unit tests: only-grow, wrong-code limit, hash only, server time, offline stays locked, signatures. |
| **D. Extension** | MV3: static porn rules, dynamic focus rules, page-word check, `blocked.html`, native messaging. | BlockSite engine + LeechBlock keyword idea. | Loaded unpacked in a **separate test browser profile**, on a local test site with fake "adult" words. |
| **E. Guard** | Go service, `--console --dry-run` first: it only reports what it would do. Policy writer uses a **test registry key**. Native host `monk-host.exe`. | Go: one small exe, real service API. | Dry run on the real PC kills nothing and writes nothing to HKLM. |
| **F. Wiring** | App ↔ guard pipe, focus flow end to end, tamper log in the app. | Guard owns state; app is a screen. | Full flow in safe mode with mock server + mock mail. |
| **G. Go live** (each step = Tim's yes) | 1. Partner accounts (Supabase, Resend, NextDNS). 2. Web Store unlisted upload. 3. NextDNS CLI + firewall. 4. Policies in HKLM. 5. Guard as a service. 6. New normal account + move. 7. Partner takes the passwords. 8. Dev escape hatch removed. | One step at a time, so nothing locks Tim out by surprise. | Every attack in section 2 is tried once on purpose. |

**Dev escape hatch (until step G8).** Built as: while `.dev/dev-escape.key` holds the secret whose hash is in the guard config, the guard is forced into dry run and closes nothing (`guard/guard.mjs` `devEscapeCheck`). Still to build at go-live: `monk-guard escape`, which removes the policies, stops the guard and puts DNS back, with no code. Step G8 deletes the key and flips the flag, only after Tim says "final lock may go live".

---

## 5. Open questions for Tim

1. **Partner email.** Who is it? It goes only into the server config (a Supabase secret), never into code or the app.
2. **Who owns the server and the NextDNS account?**
   - (a) The partner, after I set it up. **I recommend this.** Otherwise Tim can change the database.
   - (b) Tim's own Supabase. Easier, but Tim can undo locks in the dashboard.
3. **Email provider.**
   - (a) Resend with a domain Tim owns (which domain?). **I recommend this.**
   - (b) A new Gmail account with an app password (SMTP). No domain needed, but more often lands in spam.
4. **How strict is a focus session?** **Tim chose Soft (4 Dec):** wait 2 minutes, type a sentence, and the partner gets an email. The partner code also ends it.
5. **The escape hatch while building.** OK to keep the dev key until you say "final lock may go live"? (Recommended: yes.)
6. **The account move** (section 3). Do it at the end (recommended), or stay admin and accept "speed bump" strength?
7. **Edge.** Same policies (recommended) or always closed?
8. **$5 Chrome Web Store developer account** for the unlisted extension. OK?

---

## 6. Built and tested (5 Dec 2026) — and what was NOT live then (see section 7)

### Built
| Part | Where | Test (all pass) |
|---|---|---|
| Lock server rules | `supabase/functions/_shared/monk-core.js` (+ memory store, Supabase store, edge function `monk/index.ts`, migration `20261205000000_monk.sql`) | `test/lockserver.test.mjs` — 13 tests: only-grow, hash only, signatures, server time, soft end (wait + sentence), 5 wrong codes = 1 h lockout, tamper mail limit, allow link, silence alarm |
| Mock server + mock mail | `server/mock-app.mjs`, `npm run mock` (127.0.0.1:5811, mail as files in `.mock-mail/`) | used by all tests below |
| Chrome extension "Monk shield" | `extension/` (MV3; seed list `extension/lists/porn-seed.txt` → `npm run build:ext`) | `test/ext-rules.test.mjs` (8) + `npm run test:ext` — 17 checks in real Chrome 158, throw-away profile, every host mapped to a local test server |
| Browser rules writer | `guard/policy.mjs`, `guard/reg.mjs` (reg.exe) | `test/policy.test.mjs` (5): write, read, tamper, repair on `HKCU\Software\Monk\TestPolicies` only, then deleted. Refuses HKLM without `allowLive`. |
| Guard (Node, not Go) | `guard/core.mjs`, `guard/guard.mjs` (`npm run guard:enroll`, `npm run guard`), pipe `\\.\pipe\monk-guard-dev` | `test/guard.test.mjs` (11): dry run, enforce with fakes, dev escape, renamed browser, heartbeat, focus apps, clock jump, rules repair, replay, forged signature, full pipe chain |
| Native host | `guard/native-host.mjs`, `guard/host/monk-host.bat`, `guard/host/com.monk.host.template.json` | in the full chain test above (real process, real framing) |
| Lock screen wired to the guard | `electron/guard-link.js`, `lock:request` in `main.js`/`preload.cjs`, `LockPage.jsx` (live when the guard answers, demo otherwise) | `npm run test:e2e` — 17 checks clicking the real app: start, +30 min, wrong code, partner code from the mock inbox, soft end with the 2-min wait on server time. Screens in `design/live/`. |

The guard is in **Node for now**, not Go: Go is not installed and a download needs Tim's yes. The logic is the same; the service wrapper comes at go-live.

### NOT live yet (each one needs Tim's yes)
1. **No real lock server.** No Supabase project, no migration applied, edge function not deployed. Only the mock runs.
2. **No real email.** No Resend account or domain. The partner email is not set anywhere (it goes only into a Supabase secret).
3. **No Web Store upload.** The extension only ran unpacked in a throw-away test profile. It is not in Tim's Chrome.
4. **No NextDNS.** No account, no CLI service, no firewall rules. The DNS wall shows "Down".
5. **No browser rules in HKLM.** Only the test key was written (and removed). Chrome and Edge are unchanged.
6. **No guard service.** The guard runs only when started by hand, as Tim's user, in dry run. It closes nothing.
7. **Native host not registered.** No `NativeMessagingHosts` key.
8. **No account move.** Tim is still the built-in Administrator.
9. **Dev escape key is ON** (`.dev/dev-escape.key`). It forces dry run until Tim says "final lock may go live".

### Known limits to fix before go-live
- Any local program can connect to the guard pipe and send fake heartbeats. The real service must set a pipe ACL (SYSTEM + the native host only) or sign heartbeats.
- The guard's last state (`.dev/guard-state.json`) is plain JSON. In the service it must live in a SYSTEM-only folder.
- `DeveloperToolsAvailability = 1` and `ExtensionDeveloperModeSettings = 1` stop unpacked extensions and DevTools on the shield. Tim's other extensions (for example Claude in Chrome) must go on the keep list before strict mode is on.
- The porn seed list is short (60 domains). NextDNS is the main wall; the page-word check is the backup.

## 7. Go live, free (5 Dec 2026, later) — Tim: "use AI Stuff, mail the partner email, no paying"

What changed from the plan above. Tim's steps are in **MONK-SETUP.md**.

| Part | Now | Checked |
|---|---|---|
| Lock server | **LIVE**: Supabase "AI Stuff" (project ref in .live/server.json), edge function `monk` v2, JWT off, tables `monk_*` (+ `monk_config`, `monk_outbox`), RLS on with no policies. Settings in `monk_config`, not in code. Cron `monk-silence` every 15 min (pg_net). | `scripts/live-smoke.mjs`: 8/8 on the real server (register, signature, wrong secret 401, start, second lock 409, wrong code, right code, code dead after use). Test rows deleted. Cron call answered `{"mailed":0}`. |
| Email | Free Google Apps Script (`.live/MonkMailer.gs`, fixed TO + secret). Until Tim deploys it, mails wait in `monk_outbox`; `scripts/set-mail-url.mjs <url>` sends a test mail and only then saves the URL. | bad URL / bad token refused. Real send not tested: needs Tim's Google account. |
| DNS wall | **NextDNS dropped.** Cloudflare for Families 1.1.1.3 / 1.0.0.3 (+ IPv6) on physical adapters (`guard/dns.mjs`, `dnsset.ps1`), plus Chrome/Edge DoH policy `family.cloudflare-dns.com`. Guard checks every 30 s and puts it back. | `test/dns.test.mjs`; `nslookup` showed adult names → 0.0.0.0 on 1.1.1.3. |
| Shield | Loaded by hand from `C:\ProgramData\Monk\shield`. Fixed ID `cmidboikmpffeeddnjgcfhkbgkfngphn` (manifest `key`, private key in `.live/`). No force-install. Rules re-enforced every heartbeat. Test door only with `dev.flag` (never shipped). | `npm run test:ext` 20/20 |
| Guard | Scheduled task `Monk\Guard` as SYSTEM (boot, logon, every 5 min, restart on failure), enforce mode, local TCP 127.0.0.1:5812. Each new Chrome/Edge start gets 60 s to connect the shield. Edge startup boost and background mode off. | `npm test` 73/73, `npm run test:e2e` 17/17 |
| Installer | `install/install.cmd` (admin), `uninstall.cmd`, `monk-pause.cmd` / `monk-resume.cmd` (escape key `.live/escape.key`). | `install.mjs --test-files <dir>` builds the right files; the copied guard loads. The real install was NOT run: it needs Tim's UAC click. |

Not done on purpose: account move (Tim stays the only admin), strict extension list, partner = a friend.
