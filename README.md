# Monk

A Windows time tracker that sees which window is in front, writes it down as notes, sorts the notes into categories, and draws your day as a timeline.

The special part: click any block, or drag over any stretch of time, and press **What did I do here?**. Claude reads the notes inside and tells you in plain words what you did, with minutes, and how much was focused vs distracted.


## Run it

You need Node 20+ on Windows.

```bash
npm install
```

Add your own Claude or OpenAI API key in **Preferences → Your AI key** (or in `.env`, copy `.env.example`). The AI company bills the key owner directly. Claude is used if both are set. Without a key the app still tracks. Summaries are then a simple offline version, and the AI categorizer stays off.

```bash
npm run app
```

The full app (day view + tracker). Closing the window keeps tracking in the tray. Quit from the tray icon menu.

```bash
npm run track
```

Tracker only. No window. Prints every note to the console. Stop with Ctrl+C (the open note is saved first).

```bash
npm test
```

Tests. Synthetic windows only. They never read your real activity.

```bash
npm run dev
```

Only the screen, in a browser, on the synthetic demo day (the preview config `monk`, port 5810).

Other commands:
- `npm start` builds the screen and runs the app without the dev server.
- `node scripts/db-stats.mjs 60` shows counts for the last 60 min, with no titles or URLs.
- Set `MONK_HIDE_TITLES=1` to print app names only in the console (good for screen recording).
- `npm run app -- --debug` opens debug port 9334 (for `scripts/cdp.mjs`) and hides titles in the log.

## Focus, breaks and your own blocks

- **Pause tracking:** the pause button inside the "Now tracking" chip (or the tray menu). It stays paused after a restart.
- **Focus:** top bar → Focus → say what you will do → pick 20 min, 45 min, 1 h, 1 h 30, 2 h or your own minutes. A countdown chip shows the time left, +10 min, and end now. On the timeline the session is a frame around the blocks. What was really tracked stays inside the frame. Time inside it with no app in front (reading, paper, thinking) counts as focus and is drawn hatched.
- **Distraction check:** during focus, if a window the rules call a distraction stays in front for 6 s, a small pop-up asks "Is this a distraction?".
  - **Yes:** a browser tab is closed with Ctrl+W, but only after a fresh check that the same window and the same tab are still in front. For an app, the time is only marked.
  - **No, it is for this task:** that site or app is allowed for the rest of the session and counts as focus.
  - The pop-up never takes focus away from your window.
- **Rename from AI:** open a focus session → "What did I actually do?" → **Rename to …** puts the AI's short name on the session.
- **Break:** top bar → Break → 5 to 60 min. Pink. It replaces what was tracked in that time, counts toward the work day and is never a distraction.
- **Log your own block:** drag over past time → in the panel, "Log this time yourself" → Block (pick a category), Focus or Break, with a description. A block replaces what was tracked there and gets a "Logged" tag. Click it later to edit or delete it.
- Sessions are stored in the `sessions` table. Deleting a focus session or a break never deletes tracked notes.

## Zoom, floating bar, daily report, preferences

- **Zoom:** the − / 1× / + control at the top right of the timeline, or Ctrl + mouse wheel (it keeps the time under the mouse in place). The steps are 0.5× to 4×. At 2× and up the gutter shows :15, :30 and :45, and drag-snapping gets finer (2 min, then 1 min). The zoom is remembered.
- **Floating bar:** a small strip that stays on top of every app. It shows:
  - the app and category you are on, and how long you have been on it (the whole current block, not just the window)
  - today's work time
  - the running focus or break with a countdown, +10 and end, or quick-start buttons (Focus 45, Break 15)

  Drag the bar anywhere. Drag its right edge to make it longer or shorter: it shows more as it grows. Hover it for "open Monk" and "hide". Turn it on and off in Preferences or the tray menu. Its place and length are remembered. It always shows real data, never the demo day.
- **Daily report:** "Daily report" next to the day title, or Reports in the left rail.
  - The AI (OpenAI `gpt-6-luna` with reasoning "low", a step up from the Nano summaries) reads the day: numbers counted on your PC, focus sessions, distractions, breaks and blocks.
  - It writes a headline, a focus score from 0 to 100, the story of the day, focus, distractions, what went well, what to do better, and one tip for tomorrow.
  - Measured on the demo day: 13 s, $0.0005.
  - Reports are saved in the `reports` table (one per day). The Reports tab lists every saved day, with its score.
  - At the time set in Preferences (default 18:00), today's report is written once and opens on its own, if you tracked at least 1 hour.
  - "Send titles to AI" off = no window titles go into the report either.
- **Preferences** (bottom of the left rail):
  - "Always a distraction": type a site or an app, or use the quick-add chips (youtube.com, instagram.com, tiktok.com …). A site covers its subdomains.
  - "Always work", with a category, beats any built-in rule (for example studio.youtube.com as Design & video).
  - Your list beats the built-in rules and the AI. Saved notes are re-sorted at once.
  - Also here: the distraction check (on/off, ask after 3 / 6 / 10 / 20 s), the daily report time, the floating bar, tracking on/off, "Send titles to AI" and the summary model.

## Filming

Press **Demo day** in the top bar. The screen then shows only a synthetic workday (with two focus sessions, a caught distraction, a pink lunch break and a logged block), and the live chip shows a demo window. Your real notes are still saved in the background, but nothing private is on screen. Press it again to go back to your real day.

To film the distraction pop-up without opening YouTube, start the app with `--debug` and run:
`node scripts/cdp.mjs eval "monk.previewNudge()"`. The sample pop-up closes nothing and saves nothing.

## Where the data lives

`%APPDATA%\Monk\monk.db` (SQLite). Tables:
- `events`: the notes.
- `learned_rules`: rules the AI wrote.
- `summaries`: the AI summary cache.
- `ai_calls`: what each AI call cost.
- `settings`: your settings (titles switch, AI model, paused, your own rules, floating bar, report time).
- `sessions`: focus sessions, breaks and blocks you logged.
- `reports`: daily reports (the AI text as JSON, plus the numbers counted on your PC).

Nothing leaves your PC except the AI calls. Cloud sync is not built. It stays off.

## The 4 layers

| Layer | What it does | Files |
|---|---|---|
| 1. Tracking (the eyes and the heartbeat) | Reads app, title, and browser URL of the window in front. Ticks every 15 s, and also wakes on every window change through a Windows hook, so quick switches are not missed. Starts a new note when app, title or URL changes, or when the note is 180 s old. Idle over 5 min closes the note back at the time input stopped, and writes an idle note. Lock and sleep close the note. Incognito / InPrivate windows keep no title or URL. | `electron/tracker.js`, `core/note-machine.js`, `electron/win-watch.js`, `electron/browser-url.js` |
| 2. Sorting (the librarian) | Regex rules on app name, URL and title. URL rules first, a title rule narrows, the most specific wins, else "miscellaneous". Unknown windows go to Claude once, in a batch, and each answer is saved as a rule, so we never pay twice. | `rules/default-rules.json`, `core/categorize.js`, `electron/ai.js` (`categorizeUnknown`) |
| 3. Storage | Every closed note is written to local SQLite at once. | `electron/db.js` |
| 4. The day view | A block = notes next to each other in the same category, with gaps under 2 min. A short visit to another category stays inside the block. Idle is drawn as a striped gap. Click a block or drag a range to open the AI panel. | `core/blocks.js`, `renderer/src/*` |

### The AI summary

- Only a compact list is sent: start time, minutes, app, window title, domain, category. Repeats are merged first (the same title back to back = one line). Max about 200 lines (`core/compact.js`).
- **Send titles to AI** switch in the panel. Off = only app names and minutes are sent. The same switch also controls whether the categorizer sees titles.
- The answer streams in. It is cached by a hash of exactly what was sent, so a second click is instant and free.
- Focused vs distracted minutes are counted on your PC from the categories, not guessed by the AI.
- Model: Claude Haiku 5.5 (`claude-haiku-5-5`), no thinking, low effort. Change it with `MONK_MODEL`.
- OpenAI instead: set `OPENAI_API_KEY`. Pick the model in the panel: **Nano** (`gpt-5.4-nano`, default, about 1.2 s and $0.0001 a summary) or **Luna** (`gpt-6-luna` with reasoning off, about 2 s). Same prompt, same cache, same cost log. `MONK_OPENAI_MODEL` sets any other model.
- The answer ends with a "Name:" line (2 to 6 words). The panel hides it and offers it as a session name.
- HTTPS on PCs with an antivirus that inspects traffic (Avast): the app trusts the Windows certificate store and `NODE_EXTRA_CA_CERTS`, because Electron ignores `NODE_EXTRA_CA_CERTS` on its own.

## Build steps (for the video)

1. Tracker prints notes to the console: `npm run track` (`core/note-machine.js`, `electron/tracker.js`).
2. Notes saved to SQLite: `electron/db.js`, then `node scripts/db-stats.mjs`.
3. Rules sort them: `rules/default-rules.json`, `core/categorize.js`.
4. Timeline UI: `npm run app` (`renderer/src/components/Timeline.jsx`).
5. AI summary panel: `renderer/src/components/InsightPanel.jsx`, `electron/ai.js` (`summarize`).
6. AI categorizer for unknowns: `electron/ai.js` (`categorizeUnknown`), the queue in `electron/main.js`.

## Known limits

- Browser URLs come from the address bar through Windows UI Automation (Chrome, Edge, Brave, Firefox, Opera, Vivaldi), in a hidden PowerShell that runs the plain script `electron/browser-url.ps1`. It is best effort: if it takes over 1.5 s, the note has no URL. Before 2026-11-17 it never worked (the script waited for input forever). A browser window with no URL is never sent to the AI categorizer.
- Avast removed `electron.exe` from `node_modules` once on 2026-11-17, while the reader still ran as an encoded PowerShell command. It now runs a plain `.ps1` file. If Avast removes it again, restore it from Avast's Virus Chest, or run `npm install` again.
- Incognito is detected from the window title. Chrome does not always put "Incognito" in the title, so some private windows can still be recorded with their title.
- No installer yet. Run from source.
