// Monk main process: wires the 4 layers together.
//   1. Tracker (eyes + heartbeat)  →  2. Rules (+ AI for unknowns)  →  3. SQLite  →  4. Day view (renderer)
//
// Run modes:
//   npm run track   → no window, prints every note to the console (build step 1)
//   npm run app     → the full app with the day view

import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, Notification, Tray, nativeImage, safeStorage, screen, session, shell } from 'electron';
import { activeWindow } from 'get-windows';
import dotenv from 'dotenv';
import { openDb } from './db.js';
import { Tracker } from './tracker.js';
import { compileRules, makeCategorizer, unknownKey } from '../core/categorize.js';
import { makeDemoDay, makeDemoSessions } from '../core/demo-day.js';
import { domainOf } from '../core/compact.js';
import { summarize, categorizeUnknown, hasKey, modelId, provider, setModel, modelOptions, dailyReport, reportModel, resetClients, checkKey } from './ai.js';
import { composeDay } from '../core/sessions.js';
import { dayStats } from '../core/stats.js';
import { demoDayStats } from '../core/demo-history.js';
import { reportInput } from '../core/report-input.js';
import { parseTarget } from '../core/prefs.js';
import { SessionRunner } from './sessions.js';
import { isBrowser } from './browser-url.js';
import { foregroundHwnd, pressCtrlW } from './win-keys.js';
import { createGuardLink } from './guard-link.js';

const guardLink = createGuardLink();

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

// HTTPS trust: Electron's Node ignores NODE_EXTRA_CA_CERTS. Antivirus tools that inspect HTTPS (Avast on
// this PC) sign traffic with their own root, which sits in the Windows store. So: trust Node's default
// roots + the Windows store + any extra file named in NODE_EXTRA_CA_CERTS. Without this, AI calls fail
// with "Connection error" (unable to verify the first certificate).
try {
  const extraFile = process.env.NODE_EXTRA_CA_CERTS;
  const extra = extraFile && fs.existsSync(extraFile)
    ? fs.readFileSync(extraFile, 'utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []
    : [];
  let system = [];
  try { system = tls.getCACertificates('system'); } catch { /* older Node: default + extra only */ }
  tls.setDefaultCACertificates([...new Set([...tls.getCACertificates('default'), ...system, ...extra])]);
} catch (err) {
  console.error('[monk] could not load extra HTTPS roots:', err.message);
}

app.setName('Monk');
if (process.platform === 'win32') app.setAppUserModelId('app.monk.tracker');
// .env next to the project (dev) or in the user data folder (installed app).
dotenv.config({ path: path.join(root, '.env'), quiet: true });
dotenv.config({ path: path.join(app.getPath('userData'), '.env'), quiet: true });

const TRACK_ONLY = process.argv.includes('--track-only');
const DEV_URL = process.argv.includes('--dev') ? 'http://localhost:5810' : null;

// Only one Monk at a time. A second copy must stop BEFORE it opens the database:
// two copies writing the same file is how a database gets damaged.
const GOT_LOCK = app.requestSingleInstanceLock();
if (!GOT_LOCK) app.quit();

let win = null;
let tray = null;
let db;
let tracker;
let sessions;
let quitting = false;
let lastStatus = { tracking: false, state: 'starting' };

// ---------- rules (layer 2) ----------
const ruleJson = JSON.parse(fs.readFileSync(path.join(root, 'rules', 'default-rules.json'), 'utf8'));
const rules = compileRules(ruleJson);
const learned = new Map();
let userRules = []; // from Preferences, stored in settings "userRules"
let categorize = makeCategorizer(rules, learned, userRules);
function rebuildCategorizer() {
  categorize = makeCategorizer(rules, learned, userRules); // the tracker reads this variable on every new note
}

// ---------- AI categorizer queue (build step 6) ----------
const queue = new Map(); // key -> sample window
let flushTimer = null;
let lastFailure = 0;

function enqueueUnknown(note) {
  if (!note.unknown || note.idle) return;
  // A browser with no address (URL read failed, new tab, settings page) says nothing about the site.
  // Asking the AI about "app:Chrome" would label every Chrome window at once, so never do that.
  if (isBrowser(note.exe) && !domainOf(note.url)) return;
  const key = unknownKey(note);
  if (learned.has(key) || queue.has(key) || db.hasLearned(key)) return;
  const sendTitles = db.getSetting('sendTitles', true);
  queue.set(key, { key, appName: note.appName, domain: domainOf(note.url), title: sendTitles ? note.title : null });
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flushUnknown, queue.size >= 10 ? 0 : 8000);
}

async function flushUnknown() {
  if (!queue.size || !hasKey() || Date.now() - lastFailure < 10 * 60e3) return;
  const items = [...queue.values()].slice(0, 25);
  try {
    const results = await categorizeUnknown(items, db);
    let fixed = 0;
    for (const it of items) {
      queue.delete(it.key);
      // Every key we asked about is saved, even "miscellaneous", so we never pay twice.
      const cat = results.find((r) => r.key === it.key)?.category || 'miscellaneous';
      db.learn(it.key, cat, 'ai');
      learned.set(it.key, cat);
      if (cat !== 'miscellaneous') fixed += db.recategorize(it.key, cat);
      console.log(`[ai-rule] ${it.key} → ${cat}`);
    }
    rebuildCategorizer();
    if (fixed) notifyEvents();
  } catch (err) {
    lastFailure = Date.now();
    console.error('[ai-rule] failed, will retry in 10 min:', err.message);
  }
  if (queue.size) flushTimer = setTimeout(flushUnknown, 2000);
}

// ---------- renderer link ----------
let notifyTimer = null;
function notifyEvents() {
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => broadcast('events:changed'), 250);
}

function broadcast(channel, payload) {
  for (const w of [win, widgetWin]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
}

function sendStatus(s) {
  lastStatus = s;
  broadcast('status', s);
  guardCheck(s);
}

function notifySessions() {
  broadcast('sessions:changed');
}

// ---------- floating bar: a small always-on-top strip over every app ----------
let widgetWin = null;
const WIDGET_H = 56;
function widgetBounds() {
  const saved = db.getSetting('widgetBounds', null);
  const wa = screen.getPrimaryDisplay().workArea;
  const width = Math.max(240, Math.min(900, saved?.width || 420));
  const x = saved ? Math.max(wa.x, Math.min(saved.x, wa.x + wa.width - width)) : wa.x + Math.round((wa.width - width) / 2);
  const y = saved ? Math.max(wa.y, Math.min(saved.y, wa.y + wa.height - WIDGET_H)) : wa.y + 12;
  return { x, y, width, height: WIDGET_H };
}
let saveBoundsTimer = null;
function showWidget() {
  if (widgetWin && !widgetWin.isDestroyed()) { widgetWin.showInactive(); return; }
  widgetWin = new BrowserWindow({
    ...widgetBounds(),
    frame: false,
    transparent: true,
    resizable: false, // width changes through the grip on its right edge (transparent windows cannot resize)
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  widgetWin.setAlwaysOnTop(true, 'floating');
  if (DEV_URL) widgetWin.loadURL(DEV_URL + '#widget');
  else widgetWin.loadFile(path.join(root, 'dist', 'index.html'), { hash: 'widget' });
  widgetWin.once('ready-to-show', () => widgetWin?.showInactive());
  const save = () => {
    clearTimeout(saveBoundsTimer);
    saveBoundsTimer = setTimeout(() => {
      if (widgetWin && !widgetWin.isDestroyed()) {
        const b = widgetWin.getBounds();
        db.setSetting('widgetBounds', { x: b.x, y: b.y, width: b.width });
      }
    }, 400);
  };
  widgetWin.on('moved', save);
  widgetWin.on('resized', save);
  widgetWin.on('closed', () => { widgetWin = null; });
}
function hideWidget() {
  if (widgetWin && !widgetWin.isDestroyed()) widgetWin.close();
  widgetWin = null;
}
function setWidget(on) {
  db.setSetting('widget', Boolean(on));
  if (on) showWidget(); else hideWidget();
  tray?.setContextMenu(buildTrayMenu());
  broadcast('prefs:changed');
}

// ---------- daily report ----------
function dayEvents(dayStart, demo) {
  const events = db.getDay(dayStart, demo);
  if (!demo && tracker) {
    const open = tracker.openNote();
    if (open && open.startedAt >= dayStart && open.startedAt < dayStart + 24 * 3600e3) events.push({ ...open, id: 'live' });
  }
  return events;
}
let reportBusy = null;
async function makeReport(dayStart, demo) {
  if (reportBusy) return reportBusy;
  reportBusy = (async () => {
    const sessionsOfDay = db.getSessions(dayStart, demo);
    const composed = composeDay(dayEvents(dayStart, demo), sessionsOfDay, Date.now());
    const { text, numbers } = reportInput(composed, sessionsOfDay, { day: dayStart, sendTitles: db.getSetting('sendTitles', true) });
    const res = await dailyReport({ text }, db);
    const saved = db.putReport(dayStart, demo, { report: res.report, numbers, model: res.model, costUsd: res.costUsd });
    console.log(`[report] ${new Date(dayStart).toDateString()}${demo ? ' (demo)' : ''}: ${res.model}, $${res.costUsd.toFixed(5)},${(res.ms / 1000).toFixed(1)} s`);
    broadcast('reports:changed');
    return saved;
  })();
  try { return await reportBusy; } finally { reportBusy = null; }
}

// At the time set in Preferences (default 18:00), write today's report once and show it.
function startReportClock() {
  setInterval(async () => {
    const at = db.getSetting('reportTime', '18:00');
    if (!at || !hasKey()) return;
    const [h, m] = at.split(':').map(Number);
    const now = new Date();
    if (now.getHours() * 60 + now.getMinutes() < h * 60 + m) return;
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const dayStart = today.getTime();
    if (db.getReport(dayStart, false) || db.getSetting('reportTried', 0) === dayStart) return;
    db.setSetting('reportTried', dayStart);
    const work = db.getDay(dayStart, false).filter((e) => !e.idle).reduce((s, e) => s + (e.endedAt - e.startedAt), 0);
    if (work < 60 * 60e3) return; // less than 1 h tracked: no report
    try {
      await makeReport(dayStart, false);
      win?.show();
      win?.webContents.send('report:open', { day: dayStart, demo: false });
      if (Notification.isSupported()) {
        const n = new Notification({ title: 'Your daily report is ready', body: 'Open Monk to see how today went.' });
        n.on('click', () => { win?.show(); win?.focus(); win?.webContents.send('report:open', { day: dayStart, demo: false }); });
        n.show();
      }
    } catch (err) {
      console.error('[report] failed:', err.message);
    }
  }, 60 * 1000);
}

// ---------- focus guard: "is this a distraction?" ----------
// During a focus session, a window the rules call a distraction gets a small pop-up after a few seconds.
//   Yes → the browser tab is closed (Ctrl+W, after a fresh check), or for an app it is only marked.
//   No  → this site or app is allowed for the rest of the session and counts as focus time.
const graceMs = () => Math.max(2, Math.min(60, Number(db.getSetting('guardGraceSec', 6)) || 6)) * 1000; // a quick pass does not trigger it
const REASK_MS = 2 * 60 * 1000; // after "yes", ask again only if it is still open 2 min later
const guard = { pending: null, showing: null, asked: new Map() };
let nudgeWin = null;

function focusNow() {
  const a = sessions?.active();
  return a && a.kind === 'focus' ? a : null;
}

function guardCheck(st) {
  const focus = focusNow();
  const cur = st?.current;
  const isDistraction = focus && db.getSetting('guardEnabled', true) && st.tracking && cur && cur.category === 'entertainment';
  const key = isDistraction ? unknownKey(cur) : null;
  if (!isDistraction || focus.allowed.includes(key)) {
    cancelPending();
    hideNudge();
    return;
  }
  if (guard.showing?.key === key) return;
  if (guard.showing) hideNudge();
  if (Date.now() - (guard.asked.get(key) || 0) < REASK_MS) return;
  if (guard.pending?.key === key) return;
  cancelPending();
  guard.pending = {
    key,
    timer: setTimeout(() => {
      guard.pending = null;
      const now = lastStatus?.current;
      const f = focusNow();
      if (!f || !now || now.category !== 'entertainment' || unknownKey(now) !== key || f.allowed.includes(key)) return;
      showNudge({ key, cur: now, focus: f });
    }, graceMs()),
  };
}

function cancelPending() {
  if (guard.pending) clearTimeout(guard.pending.timer);
  guard.pending = null;
}

function nudgeBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const w = 420, h = 196;
  return { x: wa.x + wa.width - w - 18, y: wa.y + wa.height - h - 18, width: w, height: h };
}

function ensureNudgeWindow() {
  if (nudgeWin && !nudgeWin.isDestroyed()) return nudgeWin;
  nudgeWin = new BrowserWindow({
    ...nudgeBounds(),
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false, // clicking it never takes focus away from the window you were on
    show: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  nudgeWin.setAlwaysOnTop(true, 'screen-saver');
  if (DEV_URL) nudgeWin.loadURL(DEV_URL + '#nudge');
  else nudgeWin.loadFile(path.join(root, 'dist', 'index.html'), { hash: 'nudge' });
  return nudgeWin;
}

function showNudge({ key, cur, focus }) {
  const domain = domainOf(cur.url);
  const info = {
    key,
    name: domain ? domain.replace(/^www\./, '') : cur.appName,
    appName: cur.appName,
    title: cur.title,
    hwnd: cur.hwnd,
    canClose: Boolean(domain && isBrowser(cur.exe)),
    focusTitle: focus.title,
    focusEndsAt: focus.plannedEnd,
    focusId: focus.id,
    shownAt: Date.now(),
  };
  guard.showing = info;
  guard.asked.set(key, Date.now());
  const w = ensureNudgeWindow();
  const send = () => {
    w.webContents.send('nudge:show', { ...info, hwnd: undefined });
    w.setBounds(nudgeBounds());
    w.showInactive();
  };
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', send);
  else send();
}

function hideNudge() {
  guard.showing = null;
  if (nudgeWin && !nudgeWin.isDestroyed() && nudgeWin.isVisible()) nudgeWin.hide();
}

async function answerNudge(answer) {
  const info = guard.showing;
  if (!info) return { ok: false };
  hideNudge();
  if (info.preview) return { ok: true, preview: true }; // the sample pop-up changes nothing
  if (answer === 'no') {
    sessions.allow(info.focusId, info.key);
    console.log(`[focus] ${info.key} allowed for this session`);
    return { ok: true, allowed: true };
  }
  let closed = false;
  if (info.canClose) {
    // Fresh check: the same browser window and the same tab must still be in front.
    const now = await activeWindow().catch(() => null);
    if (now && Number(now.id) === info.hwnd && now.title === info.title && foregroundHwnd() === info.hwnd) {
      pressCtrlW();
      closed = true;
    }
  }
  sessions.addDistraction(info.focusId, { key: info.key, appName: info.appName, at: Date.now(), closed });
  guard.asked.set(info.key, Date.now());
  console.log(`[focus] distraction ${info.key}: ${closed ? 'tab closed' : 'marked'}`);
  return { ok: true, closed };
}

function sessionDoneToast(s, why) {
  if (why !== 'time' || !Notification.isSupported()) return;
  const mins = Math.round((s.endedAt - s.startedAt) / 60000);
  const title = s.kind === 'focus' ? 'Focus session done' : 'Break is over';
  const body = s.kind === 'focus' ? `${s.title || 'Focus'} · ${mins} min. Open Monk to see what you did.` : `${mins} min break. Back to it.`;
  const n = new Notification({ title, body, silent: false });
  n.on('click', () => { win?.show(); win?.focus(); });
  n.show();
}

function deviceId() {
  let id = db.getSetting('deviceId', null);
  if (!id) {
    id = crypto.randomUUID();
    db.setSetting('deviceId', id);
  }
  return id;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#121114',
    title: 'Monk',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.once('ready-to-show', () => { if (!START_HIDDEN) win.show(); });
  // Page errors show up in the terminal too.
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error' || e.level === 3) console.error('[ui]', e.message);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('close', (e) => {
    // Closing the window keeps tracking in the tray. Quit from the tray menu.
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(root, 'dist', 'index.html'));
}

function trayIcon() {
  // 16×16 dot drawn in memory (no image file needed).
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(x - 7.5, y - 7.5);
    const i = (y * size + x) * 4;
    const a = d < 6 ? 255 : d < 7 ? 128 : 0;
    buf[i] = 0xff; buf[i + 1] = 0x9b; buf[i + 2] = 0x7c; buf[i + 3] = a; // BGRA → #7C9BFF
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function setPaused(p) {
  tracker.setPaused(Boolean(p));
  db.setSetting('paused', Boolean(p));
  tray?.setContextMenu(buildTrayMenu());
  tray?.setToolTip(p ? 'Monk is paused' : 'Monk is tracking');
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Open Monk', click: () => { win?.show(); win?.focus(); } },
    { label: tracker.paused ? 'Resume tracking' : 'Pause tracking', click: () => setPaused(!tracker.paused) },
    { label: 'Floating bar', type: 'checkbox', checked: Boolean(db.getSetting('widget', true)), click: (item) => setWidget(item.checked) },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]);
}

// ---------- your own AI key ----------
// Each person pastes their own OpenAI or Claude key in Preferences. It is encrypted with Windows'
// own protection (safeStorage, tied to this Windows account) and stored in the local database.
// The installer never contains a key; the AI company bills the key's owner directly.
const KEY_ENV = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY' };
const keySource = { openai: process.env.OPENAI_API_KEY ? 'env' : null, anthropic: process.env.ANTHROPIC_API_KEY ? 'env' : null };
function loadStoredKeys() {
  const stored = db.getSetting('keys', {});
  for (const which of Object.keys(KEY_ENV)) {
    const enc = stored[which];
    if (!enc) continue;
    try {
      const key = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(enc, 'base64')) : null;
      if (key) { process.env[KEY_ENV[which]] = key; keySource[which] = 'app'; }
    } catch (err) {
      console.error(`[keys] could not read the saved ${which} key:`, err.message);
    }
  }
  resetClients();
}
function keyStatus() {
  const out = {};
  for (const which of Object.keys(KEY_ENV)) {
    const v = process.env[KEY_ENV[which]];
    out[which] = v ? { set: true, last4: v.slice(-4), source: keySource[which] || 'env' } : { set: false };
  }
  return { ...out, provider: provider(), model: hasKey() ? modelId() : null, canEncrypt: safeStorage.isEncryptionAvailable() };
}

// ---------- start with Windows ----------
const START_HIDDEN = process.argv.includes('--hidden');
function setStartAtLogin(on) {
  db.setSetting('startAtLogin', Boolean(on));
  // Only the installed app registers itself; a dev run would register the bare electron.exe.
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: Boolean(on), args: ['--hidden'] });
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.handle('day:get', (_e, dayStart, demo) => {
    const events = db.getDay(dayStart, demo);
    if (!demo) {
      const open = tracker.openNote();
      if (open && open.startedAt >= dayStart && open.startedAt < dayStart + 24 * 3600e3) events.push({ ...open, id: 'live' });
    }
    return events;
  });

  ipcMain.handle('day:seedDemo', (_e, dayStart) => {
    db.replaceDemoDay(dayStart, makeDemoDay(new Date(dayStart)).map(({ id, ...e }) => e));
    db.replaceDemoSessions(dayStart, makeDemoSessions(new Date(dayStart)).map(({ id, deviceId, ...x }) => x));
    notifySessions();
    return db.getDay(dayStart, true);
  });

  ipcMain.handle('sessions:get', (_e, dayStart, demo) => db.getSessions(dayStart, demo));
  ipcMain.handle('session:start', (_e, args) => {
    if (tracker.paused) setPaused(false); // a focus session is tracked time
    return sessions.start(args);
  });
  ipcMain.handle('session:end', (_e, id) => sessions.end(id));
  ipcMain.handle('session:extend', (_e, id, minutes) => sessions.extend(id, minutes));
  ipcMain.handle('session:log', (_e, args) => sessions.log(args));
  ipcMain.handle('session:update', (_e, id, patch) => sessions.update(id, patch));
  ipcMain.handle('session:delete', (_e, id) => sessions.remove(id));
  ipcMain.handle('status:get', () => lastStatus);

  // Lock screen -> Monk guard (named pipe). The guard talks to the lock server.
  ipcMain.handle('lock:request', (_e, op, args) => guardLink.request(String(op), args));

  // Preferences
  ipcMain.handle('prefs:get', () => ({
    userRules,
    guardEnabled: db.getSetting('guardEnabled', true),
    guardGraceSec: db.getSetting('guardGraceSec', 6),
    widget: db.getSetting('widget', true),
    reportTime: db.getSetting('reportTime', '18:00'),
    reportModel: hasKey() ? reportModel() : null,
  }));
  ipcMain.handle('prefs:set', (_e, key, value) => {
    if (key === 'guardEnabled') db.setSetting('guardEnabled', Boolean(value));
    if (key === 'guardGraceSec') db.setSetting('guardGraceSec', Number(value));
    if (key === 'reportTime') db.setSetting('reportTime', value || null);
    if (key === 'widget') setWidget(value);
    broadcast('prefs:changed');
  });
  const applyRules = () => {
    db.setSetting('userRules', userRules);
    rebuildCategorizer();
    const changed = db.recategorizeAll(categorize);
    console.log(`[prefs] ${userRules.length} rules of your own, ${changed} saved notes re-sorted`);
    notifyEvents();
    broadcast('prefs:changed');
    return { userRules, changed };
  };
  ipcMain.handle('rules:add', (_e, input, category) => {
    const t = parseTarget(input);
    if (!t) throw new Error('Type a website (youtube.com) or an app name (Steam).');
    userRules = userRules.filter((r) => !(r.kind === t.kind && r.value.toLowerCase() === t.value.toLowerCase()));
    userRules.push({ id: crypto.randomUUID(), ...t, category: category || 'entertainment', createdAt: Date.now() });
    return applyRules();
  });
  ipcMain.handle('rules:remove', (_e, id) => {
    userRules = userRules.filter((r) => r.id !== id);
    return applyRules();
  });

  // Daily reports
  ipcMain.handle('report:get', (_e, dayStart, demo) => db.getReport(dayStart, demo));
  ipcMain.handle('report:list', (_e, demo) => db.listReports(demo));
  ipcMain.handle('report:make', (_e, dayStart, demo) => makeReport(dayStart, demo));

  // Overview: per-day stats for `count` days ending at `lastDay` (oldest first).
  // Past real days are cached; today is always fresh. Demo: a synthetic history, plus the seeded demo day for today.
  const statsCache = new Map();
  ipcMain.handle('stats:days', (_e, lastDay, count, demo) => {
    const out = [];
    const today = new Date(); today.setHours(0, 0, 0, 0);
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(lastDay); d.setDate(d.getDate() - i); d.setHours(0, 0, 0, 0);
      const day = d.getTime();
      const isToday = day === today.getTime();
      if (demo && !isToday) { out.push(demoDayStats(day)); continue; }
      const key = `${day}|${demo ? 1 : 0}`;
      if (!isToday && statsCache.has(key)) { out.push(statsCache.get(key)); continue; }
      const sess = db.getSessions(day, demo);
      const s = dayStats(composeDay(dayEvents(day, demo), sess, Date.now()), sess, day);
      if (!isToday) statsCache.set(key, s);
      out.push(s);
    }
    return out;
  });

  // Floating bar
  ipcMain.handle('widget:width', (_e, width) => {
    if (!widgetWin || widgetWin.isDestroyed()) return;
    const b = widgetWin.getBounds();
    const wa = screen.getDisplayMatching(b).workArea;
    const w = Math.round(Math.max(240, Math.min(900, width, wa.x + wa.width - b.x)));
    widgetWin.setBounds({ ...b, width: w, height: WIDGET_H });
    db.setSetting('widgetBounds', { x: b.x, y: b.y, width: w });
  });
  ipcMain.handle('widget:open', () => { win?.show(); win?.focus(); });
  ipcMain.handle('widget:hide', () => setWidget(false));
  ipcMain.handle('nudge:answer', (_e, answer) => answerNudge(answer));
  // A sample pop-up for filming and checks. Its answers close nothing and save nothing.
  ipcMain.handle('nudge:preview', () => {
    const f = focusNow();
    showNudge({
      key: 'domain:youtube.com',
      cur: { url: 'https://www.youtube.com/', appName: 'Chrome', exe: 'chrome.exe', title: null, hwnd: 0 },
      focus: f || { id: 0, title: 'Record the Monk demo', plannedEnd: Date.now() + 32 * 60e3 },
    });
    guard.showing.preview = true;
    guard.asked.delete('domain:youtube.com');
    return true;
  });

  ipcMain.handle('settings:get', () => ({
    sendTitles: db.getSetting('sendTitles', true),
    hasKey: hasKey(),
    model: modelId(),
    models: modelOptions(),
    paused: tracker.paused,
    userName: db.getSetting('userName', ''),
    startAtLogin: db.getSetting('startAtLogin', false),
    packaged: app.isPackaged,
    dataFile: path.join(app.getPath('userData'), 'monk.db'),
  }));
  ipcMain.handle('keys:status', () => keyStatus());
  ipcMain.handle('keys:save', async (_e, which, raw) => {
    if (!KEY_ENV[which]) return { ok: false, error: 'Unknown provider.' };
    const key = String(raw || '').trim();
    if (key.length < 20 || /s/.test(key)) return { ok: false, error: 'That does not look like a full API key.' };
    const problem = await checkKey(which, key);
    if (problem) return { ok: false, error: problem };
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Windows could not encrypt the key on this account, so it was not saved.' };
    const stored = db.getSetting('keys', {});
    stored[which] = safeStorage.encryptString(key).toString('base64');
    db.setSetting('keys', stored);
    process.env[KEY_ENV[which]] = key;
    keySource[which] = 'app';
    resetClients();
    lastFailure = 0;
    console.log(`[keys] ${which} key saved (encrypted)`);
    broadcast('prefs:changed');
    return { ok: true, status: keyStatus() };
  });
  ipcMain.handle('keys:remove', (_e, which) => {
    if (!KEY_ENV[which]) return keyStatus();
    const stored = db.getSetting('keys', {});
    delete stored[which];
    db.setSetting('keys', stored);
    if (keySource[which] === 'app') { delete process.env[KEY_ENV[which]]; keySource[which] = null; }
    resetClients();
    broadcast('prefs:changed');
    return keyStatus();
  });
  ipcMain.handle('settings:set', (_e, key, value) => {
    if (key === 'sendTitles') db.setSetting('sendTitles', Boolean(value));
    if (key === 'userName') db.setSetting('userName', String(value || '').trim().slice(0, 40));
    if (key === 'startAtLogin') setStartAtLogin(value);
    if (key === 'aiModel') {
      setModel(value);
      db.setSetting('aiModel', value);
      console.log(`[monk] AI model: ${modelId()}`);
    }
  });

  ipcMain.handle('tracking:pause', (_e, p) => {
    setPaused(p);
    return tracker.paused;
  });

  ipcMain.handle('summary:run', async (e, { requestId, events, sendTitles, from, to }) => {
    const send = (text) => e.sender.send('summary:delta', { requestId, text });
    return summarize({ events, sendTitles, from, to }, send, db);
  });
}

// ---------- start ----------
// Open the database. If it is damaged, move it aside (never delete) and start a fresh one,
// so the app keeps working; the old file stays in a "damaged-…" folder for rescue.
function openDbSafely(dataDir) {
  const file = path.join(dataDir, 'monk.db');
  try {
    const d = openDb(file);
    const check = d.raw.prepare('PRAGMA quick_check').get();
    const verdict = Object.values(check)[0];
    if (verdict === 'ok') return { db: d, moved: null };
    d.close();
    throw new Error(String(verdict).slice(0, 200));
  } catch (err) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const aside = path.join(dataDir, `damaged-${stamp}`);
    fs.mkdirSync(aside, { recursive: true });
    for (const ext of ['', '-wal', '-shm']) {
      if (fs.existsSync(file + ext)) fs.renameSync(file + ext, path.join(aside, 'monk.db' + ext));
    }
    console.error(`[monk] the database was damaged (${err.message}); moved to ${aside}, starting fresh`);
    return { db: openDb(file), moved: aside };
  }
}

// One backup copy per day (VACUUM INTO writes a clean, compact copy), the last 7 are kept.
function dailyBackup(dataDir) {
  try {
    const dir = path.join(dataDir, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const name = `monk-${new Date().toISOString().slice(0, 10)}.db`;
    const target = path.join(dir, name);
    if (!fs.existsSync(target)) {
      db.raw.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
      console.log(`[monk] backup: ${name}`);
    }
    const all = fs.readdirSync(dir).filter((f) => /^monk-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    for (const old of all.slice(0, Math.max(0, all.length - 7))) fs.rmSync(path.join(dir, old), { force: true });
  } catch (err) {
    console.error('[monk] backup failed:', err.message);
  }
}

app.whenReady().then(() => {
  if (!GOT_LOCK) return;
  const dataDir = app.getPath('userData');
  fs.mkdirSync(dataDir, { recursive: true });
  const opened = openDbSafely(dataDir);
  db = opened.db;
  dailyBackup(dataDir);
  setInterval(() => dailyBackup(dataDir), 6 * 3600e3);
  if (opened.moved) {
    app.once('browser-window-created', () => setTimeout(() => {
      if (Notification.isSupported()) new Notification({ title: 'Monk started a fresh database', body: 'The old one was damaged. It was kept in your Monk folder, not deleted.' }).show();
    }, 1500));
  }
  for (const r of db.learnedRules()) learned.set(r.key, r.category);
  loadStoredKeys();
  setModel(db.getSetting('aiModel', null));
  sessions = new SessionRunner(db, deviceId());
  sessions.init();
  sessions.on('changed', notifySessions);
  sessions.on('ended', (s, why) => {
    sessionDoneToast(s, why);
    if (guard.showing?.focusId === s.id) hideNudge();
  });
  userRules = db.getSetting('userRules', []);
  rebuildCategorizer();

  tracker = new Tracker({ categorize: (w) => categorize(w), deviceId: deviceId(), log: true });
  tracker.on('note', (note) => {
    db.addEvent(note); // written the moment the note closes
    enqueueUnknown(note);
    notifyEvents();
  });
  tracker.on('status', sendStatus);

  console.log(`[monk] data: ${path.join(dataDir, 'monk.db')}`);
  console.log(`[monk] AI: ${hasKey() ? `${provider()} ${modelId()}` : 'no AI key yet → offline summaries; add one in Preferences'}`);

  if (!TRACK_ONLY) {
    if (!DEV_URL) {
      // Packaged UI: lock down what the page may load.
      session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
        cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': ["default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:"] } });
      });
    }
    registerIpc();
    createWindow();
    if (db.getSetting('widget', true)) showWidget();
    startReportClock();
    tray = new Tray(trayIcon());
    tray.setToolTip('Monk is tracking');
    tray.setContextMenu(buildTrayMenu());
    tray.on('click', () => { win?.show(); win?.focus(); });
  }

  tracker.start();
  if (db.getSetting('paused', false)) setPaused(true);
});

// Ctrl+C in the terminal: save the open note, then quit.
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { console.log(`[monk] ${sig}: quitting`); quitting = true; app.quit(); });

app.on('second-instance',() => { win?.show(); win?.focus(); });
app.on('window-all-closed', (e) => e?.preventDefault?.());
app.on('before-quit', () => {
  quitting = true;
  try { tracker?.stop(); } catch { /* closing anyway */ }
  try { sessions?.stop(); } catch { /* closing anyway */ }
  try { db?.close(); } catch { /* closing anyway */ }
});
