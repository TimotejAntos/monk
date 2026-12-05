// Layer 3: storage. Every closed note is written to local SQLite right away
// (so a crash never loses more than the note that was still open).
// Uses the SQLite that ships inside Electron's Node (node:sqlite): no native build.

import { DatabaseSync } from 'node:sqlite';
import { domainOf } from '../core/compact.js';

function rowToSession(r) {
  return { ...r, allowed: JSON.parse(r.allowed || '[]'), distractions: JSON.parse(r.distractions || '[]') };
}

export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY,
      appName TEXT NOT NULL,
      exe TEXT,
      title TEXT,
      url TEXT,
      domain TEXT,
      category TEXT NOT NULL,
      startedAt INTEGER NOT NULL,
      endedAt INTEGER NOT NULL,
      idle INTEGER NOT NULL DEFAULT 0,
      deviceId TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_time ON events (startedAt);
    CREATE TABLE IF NOT EXISTS learned_rules (
      key TEXT PRIMARY KEY,          -- "domain:github.com" or "app:Figma"
      category TEXT NOT NULL,
      source TEXT NOT NULL,          -- "ai" or "user"
      createdAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS summaries (
      key TEXT PRIMARY KEY,          -- hash of exactly what was sent
      text TEXT NOT NULL,
      model TEXT NOT NULL,
      inputTokens INTEGER, outputTokens INTEGER, costUsd REAL,
      createdAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_calls (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL, model TEXT NOT NULL,
      inputTokens INTEGER, outputTokens INTEGER, costUsd REAL, ms INTEGER,
      createdAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    -- Focus sessions, breaks and blocks you log yourself (see core/sessions.js).
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL,            -- "focus" | "break" | "manual"
      title TEXT,
      category TEXT,                 -- manual blocks only
      startedAt INTEGER NOT NULL,
      endedAt INTEGER,               -- null while running
      plannedEnd INTEGER,
      allowed TEXT NOT NULL DEFAULT '[]',       -- keys you said "not a distraction" to
      distractions TEXT NOT NULL DEFAULT '[]',  -- [{ key, appName, at, closed }]
      deviceId TEXT NOT NULL,
      createdAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_time ON sessions (startedAt);
    -- Daily reports, one per day (real and demo kept apart).
    CREATE TABLE IF NOT EXISTS reports (
      day INTEGER NOT NULL,          -- local midnight, ms
      demo INTEGER NOT NULL DEFAULT 0,
      report TEXT NOT NULL,          -- JSON from the AI
      numbers TEXT NOT NULL,         -- JSON counted on this PC
      model TEXT, costUsd REAL,
      createdAt INTEGER NOT NULL,
      PRIMARY KEY (day, demo)
    );
  `);

  const insert = db.prepare(`INSERT INTO events (appName, exe, title, url, domain, category, startedAt, endedAt, idle, deviceId)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const dayQuery = db.prepare(`SELECT * FROM events WHERE endedAt > ? AND startedAt < ? AND (deviceId = 'demo') = ? ORDER BY startedAt`);

  return {
    raw: db,

    addEvent(e) {
      const r = insert.run(e.appName, e.exe ?? null, e.title ?? null, e.url ?? null, domainOf(e.url), e.category, e.startedAt, e.endedAt, e.idle ? 1 : 0, e.deviceId);
      return Number(r.lastInsertRowid);
    },

    // Real notes and demo notes never mix: the demo view shows only demo notes.
    getDay(dayStart, demo) {
      return dayQuery.all(dayStart, dayStart + 24 * 3600e3, demo ? 1 : 0).map((r) => ({ ...r }));
    },

    replaceDemoDay(dayStart, events) {
      db.exec('BEGIN');
      try {
        db.prepare(`DELETE FROM events WHERE deviceId = 'demo' AND startedAt >= ? AND startedAt < ?`).run(dayStart, dayStart + 24 * 3600e3);
        for (const e of events) this.addEvent(e);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },

    learnedRules() {
      return db.prepare('SELECT key, category, source FROM learned_rules').all().map((r) => ({ ...r }));
    },
    hasLearned(key) {
      return Boolean(db.prepare('SELECT 1 FROM learned_rules WHERE key = ?').get(key));
    },
    learn(key, category, source = 'ai') {
      db.prepare('INSERT OR REPLACE INTO learned_rules (key, category, source, createdAt) VALUES (?, ?, ?, ?)').run(key, category, source, Date.now());
    },
    // After a new rule: fix the notes already saved as "miscellaneous" for that key.
    recategorize(key, category) {
      const [kind, value] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
      const col = kind === 'domain' ? 'domain' : 'appName';
      const r = db.prepare(`UPDATE events SET category = ? WHERE category = 'miscellaneous' AND idle = 0 AND ${col} = ?`).run(category, value);
      return Number(r.changes);
    },

    getSummary(key) {
      const r = db.prepare('SELECT * FROM summaries WHERE key = ?').get(key);
      return r ? { ...r } : null;
    },
    putSummary(key, s) {
      db.prepare('INSERT OR REPLACE INTO summaries (key, text, model, inputTokens, outputTokens, costUsd, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(key, s.text, s.model, s.inputTokens ?? null, s.outputTokens ?? null, s.costUsd ?? null, Date.now());
    },
    logCall(c) {
      db.prepare('INSERT INTO ai_calls (kind, model, inputTokens, outputTokens, costUsd, ms, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(c.kind, c.model, c.inputTokens ?? null, c.outputTokens ?? null, c.costUsd ?? null, c.ms ?? null, Date.now());
    },

    addSession(x) {
      const r = db.prepare(`INSERT INTO sessions (kind, title, category, startedAt, endedAt, plannedEnd, allowed, distractions, deviceId, createdAt)
        VALUES (?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?)`).run(x.kind, x.title ?? null, x.category ?? null, x.startedAt, x.endedAt ?? null, x.plannedEnd ?? null, x.deviceId, Date.now());
      return this.getSession(Number(r.lastInsertRowid));
    },
    getSession(id) {
      const r = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
      return r ? rowToSession(r) : null;
    },
    getSessions(dayStart, demo) {
      return db.prepare(`SELECT * FROM sessions WHERE (endedAt IS NULL OR endedAt > ?) AND startedAt < ? AND (deviceId = 'demo') = ? ORDER BY startedAt`)
        .all(dayStart, dayStart + 24 * 3600e3, demo ? 1 : 0).map(rowToSession);
    },
    runningSessions() {
      return db.prepare('SELECT * FROM sessions WHERE endedAt IS NULL').all().map(rowToSession);
    },
    updateSession(id, patch) {
      const cols = ['title', 'category', 'startedAt', 'endedAt', 'plannedEnd', 'allowed', 'distractions'].filter((k) => k in patch);
      if (!cols.length) return this.getSession(id);
      const vals = cols.map((k) => (k === 'allowed' || k === 'distractions' ? JSON.stringify(patch[k]) : patch[k]));
      db.prepare(`UPDATE sessions SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...vals, id);
      return this.getSession(id);
    },
    deleteSession(id) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    },
    replaceDemoSessions(dayStart, sessions) {
      db.prepare(`DELETE FROM sessions WHERE deviceId = 'demo' AND startedAt >= ? AND startedAt < ?`).run(dayStart, dayStart + 24 * 3600e3);
      for (const x of sessions) {
        const s2 = this.addSession({ ...x, deviceId: 'demo' });
        if (x.allowed || x.distractions) this.updateSession(s2.id, { allowed: x.allowed || [], distractions: x.distractions || [] });
      }
    },

    putReport(day, demo, r) {
      db.prepare('INSERT OR REPLACE INTO reports (day, demo, report, numbers, model, costUsd, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(day, demo ? 1 : 0, JSON.stringify(r.report), JSON.stringify(r.numbers), r.model ?? null, r.costUsd ?? null, Date.now());
      return this.getReport(day, demo);
    },
    getReport(day, demo) {
      const r = db.prepare('SELECT * FROM reports WHERE day = ? AND demo = ?').get(day, demo ? 1 : 0);
      return r ? { ...r, report: JSON.parse(r.report), numbers: JSON.parse(r.numbers) } : null;
    },
    listReports(demo) {
      return db.prepare('SELECT * FROM reports WHERE demo = ? ORDER BY day DESC LIMIT 400').all(demo ? 1 : 0)
        .map((r) => ({ ...r, report: JSON.parse(r.report), numbers: JSON.parse(r.numbers) }));
    },

    // Re-sort saved notes after your own rules change. Only real notes; the demo day keeps its categories.
    recategorizeAll(categorize) {
      const rows = db.prepare("SELECT id, appName, title, url, category FROM events WHERE idle = 0 AND deviceId != 'demo'").all();
      const upd = db.prepare('UPDATE events SET category = ? WHERE id = ?');
      let changed = 0;
      db.exec('BEGIN');
      try {
        for (const r of rows) {
          const c = categorize({ appName: r.appName, title: r.title, url: r.url }).category;
          if (c !== r.category) { upd.run(c, r.id); changed++; }
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return changed;
    },

    getSetting(key, fallback) {
      const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
      return r ? JSON.parse(r.value) : fallback;
    },
    setSetting(key, value) {
      db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
    },

    close() { db.close(); },
  };
}
