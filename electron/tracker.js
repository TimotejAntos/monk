// Layer 1: the eyes and the heartbeat.
// - Ticks every 15 s (like Rize) and also wakes on every window change (Rize misses those).
// - Reads app, title, and (for browsers) the URL of the window in front.
// - Idle from powerMonitor.getSystemIdleTime(); closes notes on lock and sleep.

import path from 'node:path';
import { EventEmitter } from 'node:events';
import { powerMonitor } from 'electron';
import { activeWindow } from 'get-windows';
import { NoteMachine } from '../core/note-machine.js';
import { watchWindowChanges } from './win-watch.js';
import { BrowserUrlReader, isBrowser } from './browser-url.js';

export const TICK_MS = 15 * 1000;

const PRIVATE_TITLE = /(incognito|inprivate|private browsing)/i;

// Turn "chrome.exe" / owner names into the short app name a person would say.
const NICE = {
  'code.exe': 'Code', 'cursor.exe': 'Cursor', 'chrome.exe': 'Chrome', 'msedge.exe': 'Edge', 'firefox.exe': 'Firefox',
  'brave.exe': 'Brave', 'windowsterminal.exe': 'Windows Terminal', 'explorer.exe': 'File Explorer', 'slack.exe': 'Slack',
  'discord.exe': 'Discord', 'zoom.exe': 'Zoom', 'figma.exe': 'Figma', 'resolve.exe': 'DaVinci Resolve', 'notion.exe': 'Notion',
  'claude.exe': 'Claude', 'obs64.exe': 'OBS', 'spotify.exe': 'Spotify', 'whatsapp.exe': 'WhatsApp', 'whatsapp.root.exe': 'WhatsApp',
  'electron.exe': 'Monk', 'monk.exe': 'Monk',
};

function appNameOf(win) {
  const exe = win.owner?.path ? path.basename(win.owner.path) : null;
  const key = (exe || '').toLowerCase();
  if (NICE[key]) return { appName: NICE[key], exe };
  let name = win.owner?.name || exe || 'Unknown';
  name = name.replace(/\.exe$/i, '').replace(/\.Root$/i, '');
  return { appName: name, exe };
}

export class Tracker extends EventEmitter {
  constructor({ categorize, deviceId, log = false }) {
    super();
    this.log = log;
    this.paused = false;
    this.locked = false;
    this.urls = new BrowserUrlReader();
    this.machine = new NoteMachine({
      deviceId,
      categorize,
      onClose: (note) => {
        if (this.log) printNote(note);
        this.emit('note', note);
      },
    });
    this.running = false;
    this.pending = null;
    this.timer = null;
  }

  start() {
    this.urls.start();
    this.watch = watchWindowChanges(() => this.schedule(120), { fallbackPoll: () => this.schedule(0) });
    if (this.log) console.log(`[monk] tracking. tick ${TICK_MS / 1000}s, window watcher: ${this.watch.mode}`);

    powerMonitor.on('lock-screen', () => this.stopFor('locked'));
    powerMonitor.on('suspend', () => this.stopFor('asleep'));
    powerMonitor.on('unlock-screen', () => { this.locked = false; this.schedule(0); });
    powerMonitor.on('resume', () => { this.locked = false; this.schedule(0); });

    const beat = async () => {
      await this.tick('tick');
      this.timer = setTimeout(beat, TICK_MS);
    };
    beat();
  }

  stop() {
    clearTimeout(this.timer);
    clearTimeout(this.pending);
    this.watch?.stop();
    this.urls.stop();
    this.machine.pause(Date.now());
  }

  setPaused(p) {
    if (this.paused === p) return;
    this.paused = p;
    if (p) this.machine.pause(Date.now());
    this.emitStatus({ state: p ? 'paused' : 'tracking' });
    if (!p) this.schedule(0);
  }

  stopFor(reason) {
    this.locked = true;
    this.machine.pause(Date.now());
    if (this.log) console.log(`[monk] ${reason}: note closed`);
    this.emitStatus({ state: reason });
  }

  // Many window events can arrive at once; run one tick shortly after the last one.
  schedule(delay) {
    clearTimeout(this.pending);
    this.pending = setTimeout(() => this.tick('change'), delay);
  }

  async snapshot() {
    const win = await activeWindow();
    if (!win) return null;
    const { appName, exe } = appNameOf(win);
    const title = win.title || null;
    const priv = Boolean(title && PRIVATE_TITLE.test(title));
    let url = null;
    if (!priv && isBrowser(exe)) url = await this.urls.read(win.id, title);
    return { appName, exe, title, url, private: priv, hwnd: Number(win.id) || 0 };
  }

  async tick(why) {
    if (this.running || this.paused || this.locked) return;
    this.running = true;
    try {
      const snap = await this.snapshot();
      this.lastSnap = snap;
      const idleSec = powerMonitor.getSystemIdleTime();
      const res = this.machine.observe(snap, idleSec, Date.now());
      this.emitStatus(res, why);
    } catch (err) {
      console.error('[monk] tick failed:', err.message);
    } finally {
      this.running = false;
    }
  }

  emitStatus(res) {
    const o = this.machine.open;
    this.emit('status', {
      tracking: !this.paused && !this.locked && res.state === 'tracking',
      state: res.state,
      idle: res.state === 'idle',
      current: o
        ? { appName: o.appName, title: o.title, url: o.url, category: o.category, startedAt: o.startedAt, exe: this.lastSnap?.exe ?? null, hwnd: this.lastSnap?.hwnd ?? 0 }
        : null,
    });
  }

  // The open note as it is now, so the timeline can draw it growing.
  openNote() {
    const o = this.machine.open;
    return o ? { ...o, endedAt: Date.now(), live: true } : null;
  }
}

function hhmmss(ms) {
  return new Date(ms).toTimeString().slice(0, 8);
}

function printNote(n) {
  const secs = Math.round((n.endedAt - n.startedAt) / 1000);
  // MONK_HIDE_TITLES=1 prints app names only (for screen recording or shared logs).
  const hide = process.env.MONK_HIDE_TITLES === '1';
  const what = n.idle
    ? 'IDLE'
    : `${n.appName}${!hide && n.title ? ` "${n.title.slice(0, 60)}"` : ''}${!hide && n.url ? ` ${n.url.slice(0, 60)}` : ''}`;
  console.log(`[note] ${hhmmss(n.startedAt)}–${hhmmss(n.endedAt)} ${String(secs).padStart(4)}s  ${n.category.padEnd(13)} ${what}`);
}
