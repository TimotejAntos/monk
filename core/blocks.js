// Layer 4 logic: turn notes (events) into blocks for the timeline.
//
// A block = notes next to each other in the same category, with gaps under 2 min.
// A short visit to another category (under 2 min) between two notes of the same
// category does not break the block; it stays inside it as an "interruption",
// so the AI summary still sees it.
// Idle notes are never part of a block. They are shown as gaps.
// A break or a block you logged yourself (sessionId) is always its own block.

export const BLOCK_GAP_MS = 2 * 60 * 1000;

const dur = (e) => e.endedAt - e.startedAt;

export function buildBlocks(events) {
  const active = events
    .filter((e) => !e.idle && e.endedAt > e.startedAt)
    .sort((a, b) => a.startedAt - b.startedAt);

  // Pass 1: strict runs of the same category with small gaps.
  let runs = [];
  for (const e of active) {
    const last = runs[runs.length - 1];
    const sid = e.sessionId ?? null;
    if (last && last.category === e.category && last.sessionId === sid && e.startedAt - last.endedAt < BLOCK_GAP_MS) {
      last.endedAt = Math.max(last.endedAt, e.endedAt);
      last.events.push(e);
    } else {
      runs.push({ category: e.category, sessionId: sid, startedAt: e.startedAt, endedAt: e.endedAt, events: [e] });
    }
  }

  // Pass 2: fold short interruptions (A, short B, A again) into A.
  let changed = true;
  while (changed) {
    changed = false;
    const next = [];
    for (let i = 0; i < runs.length; i++) {
      const a = runs[i], b = runs[i + 1], c = runs[i + 2];
      if (
        b && c &&
        a.category === c.category && b.category !== a.category &&
        a.sessionId === null && b.sessionId === null && c.sessionId === null &&
        b.endedAt - b.startedAt < BLOCK_GAP_MS &&
        b.startedAt - a.endedAt < BLOCK_GAP_MS &&
        c.startedAt - b.endedAt < BLOCK_GAP_MS
      ) {
        next.push({
          category: a.category,
          sessionId: null,
          startedAt: a.startedAt,
          endedAt: Math.max(a.endedAt, c.endedAt),
          events: [...a.events, ...b.events, ...c.events],
        });
        i += 2;
        changed = true;
      } else {
        next.push(a);
      }
    }
    runs = next;
  }

  return runs.map((r) => {
    const byApp = new Map();
    let activeMs = 0;
    for (const e of r.events) {
      activeMs += dur(e);
      byApp.set(e.appName, (byApp.get(e.appName) || 0) + dur(e));
    }
    const apps = [...byApp.entries()].sort((x, y) => y[1] - x[1]).map(([name, ms]) => ({ name, ms }));
    const first = r.events[0];
    return {
      id: `${r.category}-${r.startedAt}`,
      category: r.category,
      sessionId: r.sessionId,
      sessionKind: first.sessionKind || null,
      title: r.sessionId != null ? first.title : null,
      startedAt: r.startedAt,
      endedAt: r.endedAt,
      activeMs,
      apps,
      events: r.events,
    };
  });
}

// Idle stretches (and untracked holes over 2 min) between the first and last note.
export function buildGaps(events) {
  const sorted = [...events].sort((a, b) => a.startedAt - b.startedAt);
  const gaps = [];
  let cursor = null;
  for (const e of sorted) {
    if (e.idle) {
      gaps.push({ startedAt: e.startedAt, endedAt: e.endedAt, kind: 'idle' });
      cursor = Math.max(cursor ?? 0, e.endedAt);
      continue;
    }
    if (cursor !== null && e.startedAt - cursor > BLOCK_GAP_MS) {
      const covered = gaps.some((g) => g.startedAt <= cursor && g.endedAt >= e.startedAt);
      if (!covered) gaps.push({ startedAt: cursor, endedAt: e.startedAt, kind: 'away' });
    }
    cursor = Math.max(cursor ?? 0, e.endedAt);
  }
  return gaps;
}

// Notes that overlap a time range, clipped to it. Used for drag-selected ranges.
export function eventsInRange(events, from, to) {
  return events
    .filter((e) => !e.idle && e.endedAt > from && e.startedAt < to)
    .map((e) => ({ ...e, startedAt: Math.max(e.startedAt, from), endedAt: Math.min(e.endedAt, to) }));
}

export function totalsByCategory(events) {
  const t = {};
  for (const e of events) {
    if (e.idle) continue;
    t[e.category] = (t[e.category] || 0) + dur(e);
  }
  return t;
}
