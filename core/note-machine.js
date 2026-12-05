// Layer 1 logic: turns "what is in front right now" snapshots into notes (events).
// Pure logic, no Electron, so tests can feed it synthetic snapshots.
//
// Rules (from the teardown):
// - One open note at a time.
// - New note when app, title or URL changes, or the open note is 180 s old.
// - Idle over 5 min: close the note back at the time input stopped, then write an idle note.
// - Lock screen / sleep: close the note now.
// - Incognito / private window: no title, no URL.

export const MAX_NOTE_MS = 180 * 1000;
export const IDLE_MS = 5 * 60 * 1000;
export const MIN_NOTE_MS = 1000;

export class NoteMachine {
  constructor({ onClose, categorize = () => ({ category: 'miscellaneous' }), deviceId = 'pc', maxNoteMs = MAX_NOTE_MS, idleMs = IDLE_MS } = {}) {
    this.onClose = onClose || (() => {});
    this.categorize = categorize;
    this.deviceId = deviceId;
    this.maxNoteMs = maxNoteMs;
    this.idleMs = idleMs;
    this.open = null; // the note being written
    this.idleSince = null; // when input stopped, while idle
  }

  // snapshot: { appName, exe, title, url, private } or null (no window), idleSec: seconds since last input
  observe(snapshot, idleSec, now) {
    const inputStopped = now - idleSec * 1000;

    // Idle: close the open note back at the moment input stopped.
    if (idleSec * 1000 >= this.idleMs) {
      if (this.idleSince === null) {
        this.idleSince = this.open ? Math.max(this.open.startedAt, inputStopped) : inputStopped;
        this.close(this.idleSince);
      }
      return { state: 'idle', since: this.idleSince };
    }

    // Back from idle: write the idle note.
    if (this.idleSince !== null) {
      this.writeIdle(this.idleSince, Math.max(this.idleSince, inputStopped));
    }

    if (!snapshot) {
      this.close(now);
      return { state: 'none' };
    }

    const clean = { ...snapshot };
    if (clean.private) {
      clean.title = null;
      clean.url = null;
    }

    const o = this.open;
    const same = o && o.appName === clean.appName && o.title === (clean.title ?? null) && o.url === (clean.url ?? null);
    if (same && now - o.startedAt < this.maxNoteMs) {
      o.endedAt = now;
      return { state: 'tracking', note: o };
    }

    this.close(now);
    const cat = this.categorize(clean);
    this.open = {
      appName: clean.appName,
      exe: clean.exe ?? null,
      title: clean.title ?? null,
      url: clean.url ?? null,
      category: cat.category,
      unknown: Boolean(cat.unknown),
      startedAt: now,
      endedAt: now,
      idle: 0,
      deviceId: this.deviceId,
    };
    return { state: 'tracking', note: this.open };
  }

  // Lock screen, sleep, pause, quit.
  pause(now) {
    if (this.idleSince !== null) this.writeIdle(this.idleSince, now);
    this.close(now);
  }

  close(at) {
    const o = this.open;
    this.open = null;
    if (!o) return;
    // `at` may be earlier than the last extend (idle closes back in time).
    o.endedAt = Math.max(o.startedAt, at);
    if (o.endedAt - o.startedAt >= MIN_NOTE_MS) this.onClose(o);
  }

  writeIdle(from, to) {
    this.idleSince = null;
    if (to - from < MIN_NOTE_MS) return;
    this.onClose({ appName: 'Idle', exe: null, title: null, url: null, category: 'miscellaneous', startedAt: from, endedAt: to, idle: 1, deviceId: this.deviceId });
  }
}
