// Sessions: time you mark yourself, on top of what the tracker saw.
//
//   focus  — "for the next 45 min I work on X". The tracked notes inside still show what really
//            happened. Time inside with no notes (idle, away) counts as focus work. A distraction you
//            said "not a distraction" to counts as focus too.
//   break  — pink. Replaces whatever was tracked in that time. Part of the work day, never a distraction.
//   manual — a block you log yourself (drag a range, describe it). Replaces what was tracked there.
//
// A running session has endedAt = null and ends at plannedEnd.
// Pure logic, no Electron, so tests and the browser preview can use it.

import { unknownKey } from './categorize.js';

export const FILL_MIN_MS = 60 * 1000; // holes shorter than this inside a focus session are not filled

export function sessionEnd(s, now = Date.now()) {
  if (s.endedAt != null) return s.endedAt;
  return s.plannedEnd != null ? Math.min(now, s.plannedEnd) : now;
}

export function activeSession(sessions, now = Date.now()) {
  return sessions.find((s) => s.endedAt == null && (s.plannedEnd == null || s.plannedEnd > now)) || null;
}

function clipOut(events, from, to) {
  const out = [];
  for (const e of events) {
    if (e.endedAt <= from || e.startedAt >= to) {
      out.push(e);
      continue;
    }
    if (e.startedAt < from) out.push({ ...e, endedAt: from });
    if (e.endedAt > to) out.push({ ...e, startedAt: to });
  }
  return out;
}

function fillEvent(s, from, to) {
  return {
    id: `f${s.id}-${from}`,
    appName: 'Focus time',
    title: s.title || null,
    url: null,
    category: 'focus',
    startedAt: from,
    endedAt: to,
    idle: 0,
    focusId: s.id,
    synthetic: true,
  };
}

// events + sessions → the events the day view and the AI read.
export function composeDay(events, sessions = [], now = Date.now()) {
  const ss = sessions
    .map((s) => ({ ...s, end: sessionEnd(s, now) }))
    .filter((s) => s.end > s.startedAt)
    .sort((a, b) => a.startedAt - b.startedAt);

  let out = events.map((e) => ({ ...e }));

  // 1. Focus sessions: keep what was tracked, fill the holes, forgive allowed "distractions".
  for (const s of ss.filter((x) => x.kind === 'focus')) {
    const allowed = new Set(s.allowed || []);
    const next = [];
    for (const e of out) {
      if (e.endedAt <= s.startedAt || e.startedAt >= s.end) {
        next.push(e);
        continue;
      }
      if (e.startedAt < s.startedAt) next.push({ ...e, endedAt: s.startedAt });
      if (!e.idle) {
        const inside = { ...e, startedAt: Math.max(e.startedAt, s.startedAt), endedAt: Math.min(e.endedAt, s.end), focusId: s.id };
        if (inside.category === 'entertainment' && allowed.has(unknownKey(inside))) {
          inside.category = 'focus';
          inside.allowed = true;
        }
        next.push(inside);
      }
      if (e.endedAt > s.end) next.push({ ...e, startedAt: s.end });
    }
    const inside = next
      .filter((e) => !e.idle && e.endedAt > s.startedAt && e.startedAt < s.end)
      .sort((a, b) => a.startedAt - b.startedAt);
    let cursor = s.startedAt;
    for (const e of inside) {
      if (e.startedAt - cursor >= FILL_MIN_MS) next.push(fillEvent(s, cursor, e.startedAt));
      cursor = Math.max(cursor, e.endedAt);
    }
    if (s.end - cursor >= FILL_MIN_MS) next.push(fillEvent(s, cursor, s.end));
    out = next;
  }

  // 2. Breaks and logged blocks replace what was tracked in their time.
  for (const s of ss.filter((x) => x.kind === 'break' || x.kind === 'manual')) {
    out = clipOut(out, s.startedAt, s.end);
    out.push({
      id: `s${s.id}`,
      appName: s.kind === 'break' ? 'Break' : 'Logged by you',
      title: s.title || null,
      url: null,
      category: s.kind === 'break' ? 'break' : s.category || 'miscellaneous',
      startedAt: s.startedAt,
      endedAt: s.end,
      idle: 0,
      sessionId: s.id,
      sessionKind: s.kind,
      synthetic: true,
    });
  }

  return out.sort((a, b) => a.startedAt - b.startedAt);
}

// Numbers for one focus session, from the composed day.
export function focusStats(composed, s, now = Date.now()) {
  const end = sessionEnd(s, now);
  let focused = 0, distracted = 0, other = 0, allowed = 0;
  for (const e of composed) {
    if (e.idle || e.endedAt <= s.startedAt || e.startedAt >= end) continue;
    const ms = Math.min(e.endedAt, end) - Math.max(e.startedAt, s.startedAt);
    if (e.allowed) allowed += ms;
    if (e.category === 'entertainment') distracted += ms;
    else if (['code', 'ai', 'design', 'meetings', 'focus'].includes(e.category)) focused += ms;
    else other += ms;
  }
  return { focused, distracted, other, allowed, total: end - s.startedAt, distractions: (s.distractions || []).length };
}

// Ready-made lengths for the start menus.
export const FOCUS_MINUTES = [20, 45, 60, 90, 120];
export const BREAK_MINUTES = [5, 10, 15, 30, 60];
