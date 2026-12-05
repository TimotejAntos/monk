// Runs focus sessions and breaks: start, end on time, extend, log past time.
// Storage is the sessions table (db.js). The day view reads them through core/sessions.js.

import { EventEmitter } from 'node:events';

const MIN = 60 * 1000;

export class SessionRunner extends EventEmitter {
  constructor(db, deviceId) {
    super();
    this.db = db;
    this.deviceId = deviceId;
    this.timers = new Map();
  }

  // After a restart: finish sessions whose time ran out while the app was closed, re-arm the others.
  init() {
    const now = Date.now();
    for (const s of this.db.runningSessions()) {
      if (s.plannedEnd != null && s.plannedEnd <= now) this.db.updateSession(s.id, { endedAt: s.plannedEnd });
      else this.arm(s);
    }
  }

  active() {
    const now = Date.now();
    return this.db.runningSessions().find((s) => s.plannedEnd == null || s.plannedEnd > now) || null;
  }

  arm(s) {
    clearTimeout(this.timers.get(s.id));
    if (s.plannedEnd == null) return;
    const t = setTimeout(() => {
      this.timers.delete(s.id);
      const cur = this.db.getSession(s.id);
      if (!cur || cur.endedAt != null) return;
      const done = this.db.updateSession(s.id, { endedAt: cur.plannedEnd });
      this.emit('ended', done, 'time');
      this.emit('changed');
    }, Math.max(0, s.plannedEnd - Date.now()));
    this.timers.set(s.id, t);
  }

  // Only one focus or break runs at a time. Starting one ends the other.
  start({ kind, title, minutes, demo }) {
    if (kind !== 'focus' && kind !== 'break') throw new Error('kind must be focus or break');
    const now = Date.now();
    for (const s of this.db.runningSessions()) this.end(s.id, now, 'replaced');
    const s = this.db.addSession({
      kind,
      title: (title || '').trim() || null,
      startedAt: now,
      plannedEnd: now + Math.max(1, Math.min(8 * 60, Number(minutes) || 25)) * MIN,
      deviceId: demo ? 'demo' : this.deviceId,
    });
    this.arm(s);
    this.emit('started', s);
    this.emit('changed');
    return s;
  }

  end(id, at = Date.now(), why = 'user') {
    const s = this.db.getSession(id);
    if (!s || s.endedAt != null) return s;
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    const endAt = Math.max(s.startedAt, Math.min(at, s.plannedEnd ?? at));
    const done = this.db.updateSession(id, { endedAt: endAt });
    this.emit('ended', done, why);
    this.emit('changed');
    return done;
  }

  extend(id, minutes) {
    const s = this.db.getSession(id);
    if (!s || s.endedAt != null) return s;
    const next = this.db.updateSession(id, { plannedEnd: Math.max(Date.now(), s.plannedEnd ?? Date.now()) + minutes * MIN });
    this.arm(next);
    this.emit('changed');
    return next;
  }

  // Past time you log yourself: a block, a focus session or a break.
  log({ kind, title, category, from, to, demo }) {
    if (!['manual', 'focus', 'break'].includes(kind)) throw new Error('bad kind');
    const a = Math.min(from, to);
    const b = Math.min(Math.max(from, to), Date.now());
    if (b - a < MIN) throw new Error('A block needs at least 1 minute in the past.');
    const s = this.db.addSession({
      kind,
      title: (title || '').trim() || null,
      category: kind === 'manual' ? category || 'miscellaneous' : null,
      startedAt: a,
      endedAt: b,
      plannedEnd: b,
      deviceId: demo ? 'demo' : this.deviceId,
    });
    this.emit('changed');
    return s;
  }

  update(id, patch) {
    const clean = {};
    if ('title' in patch) clean.title = (patch.title || '').trim() || null;
    if ('category' in patch) clean.category = patch.category;
    const s = this.db.updateSession(id, clean);
    this.emit('changed');
    return s;
  }

  remove(id) {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.db.deleteSession(id);
    this.emit('changed');
  }

  // "This is not a distraction": stop asking about this site or app for the rest of the session.
  allow(id, key) {
    const s = this.db.getSession(id);
    if (!s) return null;
    const allowed = [...new Set([...(s.allowed || []), key])];
    const next = this.db.updateSession(id, { allowed });
    this.emit('changed');
    return next;
  }

  addDistraction(id, d) {
    const s = this.db.getSession(id);
    if (!s) return null;
    const next = this.db.updateSession(id, { distractions: [...(s.distractions || []), d] });
    this.emit('changed');
    return next;
  }

  stop() {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
