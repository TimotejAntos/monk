// The UI talks to the app only through this file.
// In Electron, the preload script gives us window.monk (real tracker, SQLite, AI).
// In a plain browser (design preview), we fall back to the synthetic demo day, demo sessions
// and the offline summary, so nothing private and nothing paid is ever used.

import { makeDemoDay, makeDemoSessions } from '../../core/demo-day.js';
import { localSummaryText } from '../../core/local-summary.js';

const bridge = typeof window !== 'undefined' ? window.monk : undefined;

export const isElectron = Boolean(bridge);

let previewEvents = null;
let previewSessions = null;
let previewPaused = false;
let nextPreviewId = 1;
const sessionListeners = new Set();
const changed = () => sessionListeners.forEach((cb) => cb());

export async function getDay(date, demo) {
  if (bridge) return bridge.getDay(date.getTime(), demo);
  if (!previewEvents) previewEvents = makeDemoDay(date);
  return previewEvents;
}

export async function seedDemoDay(date) {
  if (bridge) return bridge.seedDemoDay(date.getTime());
  previewEvents = makeDemoDay(date);
  previewSessions = makeDemoSessions(date);
  changed();
  return previewEvents;
}

export async function getSettings() {
  if (bridge) return bridge.getSettings();
  return { sendTitles: true, hasKey: false, model: 'offline', models: [], paused: previewPaused, preview: true };
}

export function setSetting(key, value) {
  if (bridge) return bridge.setSetting(key, value);
  return Promise.resolve();
}

export async function pauseTracking(paused) {
  if (bridge) return bridge.pauseTracking(paused);
  previewPaused = paused;
  return paused;
}

export async function getStatus() {
  if (bridge) return bridge.getStatus();
  return null;
}

export function onEvents(cb) {
  if (bridge) return bridge.onEvents(cb);
  return () => {};
}

export function onStatus(cb) {
  if (bridge) return bridge.onStatus(cb);
  return () => {};
}

// ---------- sessions: focus, break, blocks you log ----------

export async function getSessions(date, demo) {
  if (bridge) return bridge.getSessions(date.getTime(), demo);
  if (!previewSessions) previewSessions = makeDemoSessions(date);
  return previewSessions;
}

export function onSessions(cb) {
  if (bridge) return bridge.onSessions(cb);
  sessionListeners.add(cb);
  return () => sessionListeners.delete(cb);
}

// The browser preview keeps sessions in memory so every control can be tried without the app.
function previewUpdate(id, patch) {
  previewSessions = previewSessions.map((s) => (s.id === id ? { ...s, ...patch } : s));
  changed();
  return previewSessions.find((s) => s.id === id);
}

export async function startSession({ kind, title, minutes, demo }) {
  if (bridge) return bridge.startSession({ kind, title, minutes, demo });
  const now = Date.now();
  previewSessions = (previewSessions || []).map((s) => (s.endedAt == null ? { ...s, endedAt: Math.min(now, s.plannedEnd) } : s));
  const s = { id: 1000 + nextPreviewId++, kind, title: title?.trim() || null, startedAt: now, endedAt: null, plannedEnd: now + minutes * 60e3, allowed: [], distractions: [], deviceId: 'demo' };
  previewSessions = [...previewSessions, s];
  changed();
  return s;
}

export async function endSession(id) {
  if (bridge) return bridge.endSession(id);
  const s = previewSessions.find((x) => x.id === id);
  return previewUpdate(id, { endedAt: Math.min(Date.now(), s.plannedEnd ?? Date.now()) });
}

export async function extendSession(id, minutes) {
  if (bridge) return bridge.extendSession(id, minutes);
  const s = previewSessions.find((x) => x.id === id);
  return previewUpdate(id, { plannedEnd: Math.max(Date.now(), s.plannedEnd) + minutes * 60e3 });
}

export async function logSession({ kind, title, category, from, to, demo }) {
  if (bridge) return bridge.logSession({ kind, title, category, from, to, demo });
  const s = { id: 1000 + nextPreviewId++, kind, title: title?.trim() || null, category: kind === 'manual' ? category : null, startedAt: from, endedAt: to, plannedEnd: to, allowed: [], distractions: [], deviceId: 'demo' };
  previewSessions = [...(previewSessions || []), s];
  changed();
  return s;
}

export async function updateSession(id, patch) {
  if (bridge) return bridge.updateSession(id, patch);
  return previewUpdate(id, patch);
}

export async function deleteSession(id) {
  if (bridge) return bridge.deleteSession(id);
  previewSessions = previewSessions.filter((s) => s.id !== id);
  changed();
}

// ---------- the "is this a distraction?" pop-up ----------

export function onNudge(cb) {
  if (bridge) return bridge.onNudge(cb);
  return () => {};
}

export function answerNudge(answer) {
  if (bridge) return bridge.answerNudge(answer);
  return Promise.resolve({ ok: true });
}

// ---------- Preferences ----------

let previewPrefs = { userRules: [], guardEnabled: true, guardGraceSec: 6, widget: false, reportTime: '18:00', reportModel: null };
const prefListeners = new Set();

export async function getPrefs() {
  if (bridge) return bridge.getPrefs();
  return previewPrefs;
}
export async function setPref(key, value) {
  if (bridge) return bridge.setPref(key, value);
  previewPrefs = { ...previewPrefs, [key]: value };
  prefListeners.forEach((cb) => cb());
}
export async function addRule(input, category) {
  if (bridge) return bridge.addRule(input, category);
  const { parseTarget } = await import('../../core/prefs.js');
  const t = parseTarget(input);
  if (!t) throw new Error('Type a website (youtube.com) or an app name (Steam).');
  previewPrefs = { ...previewPrefs, userRules: [...previewPrefs.userRules.filter((r) => r.value !== t.value), { id: String(Date.now()), ...t, category }] };
  prefListeners.forEach((cb) => cb());
  return { userRules: previewPrefs.userRules, changed: 0 };
}
export async function removeRule(id) {
  if (bridge) return bridge.removeRule(id);
  previewPrefs = { ...previewPrefs, userRules: previewPrefs.userRules.filter((r) => r.id !== id) };
  prefListeners.forEach((cb) => cb());
}
export function onPrefs(cb) {
  if (bridge) return bridge.onPrefs(cb);
  prefListeners.add(cb);
  return () => prefListeners.delete(cb);
}

// ---------- Your own AI key ----------
export async function keyStatus() {
  if (bridge) return bridge.keyStatus();
  return { openai: { set: false }, anthropic: { set: false }, provider: null, model: null, canEncrypt: true, preview: true };
}
export async function saveKey(which, key) {
  if (bridge) return bridge.saveKey(which, key);
  return { ok: false, error: 'Keys can only be saved in the desktop app.' };
}
export async function removeKey(which) {
  if (bridge) return bridge.removeKey(which);
  return keyStatus();
}

// ---------- Daily reports ----------

const previewReports = new Map();
export async function getReport(date, demo) {
  if (bridge) return bridge.getReport(date.getTime(), demo);
  return previewReports.get(date.getTime()) || null;
}
export async function listReports(demo) {
  if (bridge) return bridge.listReports(demo);
  return [...previewReports.values()].sort((a, b) => b.day - a.day);
}
// The browser preview has no AI: it writes a plain offline report from the same numbers.
export async function makeReport(date, demo, { composed, sessions } = {}) {
  if (bridge) return bridge.makeReport(date.getTime(), demo);
  const { dayNumbers } = await import('../../core/report-input.js');
  const n = dayNumbers(composed || [], sessions || []);
  const m = (ms) => Math.round(ms / 60000);
  const r = {
    day: date.getTime(),
    model: 'offline',
    costUsd: 0,
    createdAt: Date.now(),
    numbers: n,
    report: {
      headline: 'Offline report: the numbers only',
      score: Math.round((n.focused / Math.max(1, n.work)) * 100),
      summary: `You worked ${m(n.work)} min, ${m(n.focused)} of them focused.`,
      focus: `${n.focusCount} focus sessions.`,
      distractions: `${m(n.distracted)} min of distraction.`,
      wins: ['The app tracked your day.'],
      improve: ['Add an API key to .env for a real report.'],
      tomorrow: 'Start with a focus session.',
    },
  };
  previewReports.set(r.day, r);
  return r;
}
export function onReports(cb) {
  if (bridge) return bridge.onReports(cb);
  return () => {};
}
export function onOpenReport(cb) {
  if (bridge) return bridge.onOpenReport(cb);
  return () => {};
}

// ---------- Overview stats ----------
// `count` days ending at `lastDay`, oldest first. The browser preview uses the synthetic history.
export async function getStats(lastDay, count, demo, todayStats) {
  if (bridge) return bridge.getStats(lastDay.getTime(), count, demo);
  const { demoDayStats } = await import('../../core/demo-history.js');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(lastDay); d.setDate(d.getDate() - i); d.setHours(0, 0, 0, 0);
    out.push(d.getTime() === today.getTime() && todayStats ? todayStats : demoDayStats(d.getTime()));
  }
  return out;
}

// ---------- The floating bar ----------
export const setWidgetWidth = (w) => bridge?.setWidgetWidth(w);
export const openMain = () => bridge?.openMain();
export const hideWidget = () => bridge?.hideWidget();

// ---------- AI summary ----------

// Streams the answer. onText gets the full text so far.
export async function summarize({ key, events, sendTitles, from, to }, onText) {
  // Plain objects only across the bridge.
  const slim = events.map(({ appName, title, url, category, startedAt, endedAt, idle }) => ({ appName, title, url, category, startedAt, endedAt, idle }));
  if (bridge) return bridge.summarize({ events: slim, sendTitles, from, to }, onText);
  const text = localSummaryText(slim, { sendTitles });
  let shown = '';
  for (const word of text.split(/(\s+)/)) {
    shown += word;
    onText(shown);
    await new Promise((r) => setTimeout(r, 14));
  }
  return { text, cached: false, costUsd: 0, model: 'offline', lines: null, noKey: true };
}
