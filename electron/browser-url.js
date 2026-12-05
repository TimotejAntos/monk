// Reads the address bar of the browser in front.
// get-windows only gives URLs on macOS, so on Windows we ask UI Automation,
// through one long-lived hidden PowerShell process (start-up cost paid once).
// Best effort: if it is slow or fails, the note just has no URL.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BROWSERS = /^(chrome|msedge|brave|firefox|opera|vivaldi|arc)\.exe$/i;

// The PowerShell side lives in browser-url.ps1, a plain readable file.
// (An -EncodedCommand looked like malware to the antivirus on this PC, and "-Command -" over stdin
// made PowerShell wait for more lines forever, so no address was ever read.)
const SCRIPT_FILE = fileURLToPath(new URL('./browser-url.ps1', import.meta.url));

export function isBrowser(exe) {
  return Boolean(exe && BROWSERS.test(exe));
}

function normalize(v) {
  const s = (v || '').trim();
  if (!s || /\s/.test(s)) return null; // empty, or the user is typing a search
  if (/^[a-z]+:\/\//i.test(s)) return s;
  if (/^(about|chrome|edge|brave):/i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/.test(s) || /^localhost(:\d+)?/.test(s)) return `https://${s}`;
  return null;
}

export class BrowserUrlReader {
  constructor() {
    this.proc = null;
    this.ready = false;
    this.waiters = [];
    this.buf = '';
    this.cache = new Map(); // hwnd|title -> url
    this.busy = Promise.resolve();
  }

  start() {
    if (this.proc) return;
    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT_FILE], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).replace(/\r$/, '');
        this.buf = this.buf.slice(i + 1);
        if (line === 'READY') { this.ready = true; continue; }
        const w = this.waiters.shift();
        if (w) w(line);
      }
    });
    this.proc.on('exit', () => { this.proc = null; this.ready = false; this.waiters.splice(0).forEach((w) => w('ERR')); });
  }

  stop() {
    try { this.proc?.stdin.end(); this.proc?.kill(); } catch { /* already gone */ }
    this.proc = null;
  }

  // One question at a time; answer within `timeoutMs` or give up.
  read(hwnd, title, timeoutMs = 1500) {
    const key = `${hwnd}|${title}`;
    if (this.cache.has(key)) return Promise.resolve(this.cache.get(key));
    const job = this.busy.then(() => new Promise((resolve) => {
      if (!this.proc || !this.ready) { this.start(); resolve(null); return; }
      let done = false;
      const t = setTimeout(() => { done = true; resolve(null); }, timeoutMs);
      this.waiters.push((line) => {
        if (done) return; // a late answer for a timed-out question
        clearTimeout(t);
        const url = line.startsWith('OK ') ? normalize(line.slice(3)) : null;
        if (this.cache.size > 500) this.cache.clear();
        this.cache.set(key, url);
        resolve(url);
      });
      this.proc.stdin.write(`${hwnd}\n`);
    }));
    this.busy = job.catch(() => {});
    return job;
  }
}
