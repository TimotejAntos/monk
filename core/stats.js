// Per-day numbers for the Overview: totals plus focused and worked minutes per hour.
// Built from the composed day (tracked notes + sessions), so focus sessions, breaks and
// logged blocks count the same way they do everywhere else.

import { categoryOf } from './categories.js';
import { dayNumbers } from './report-input.js';

const HOUR = 3600e3;

export function dayStats(composed, sessions, dayStart, now = Date.now()) {
  const n = dayNumbers(composed, sessions, now);
  const focusByHour = new Array(24).fill(0);
  const workByHour = new Array(24).fill(0);
  const distractByHour = new Array(24).fill(0);
  for (const e of composed) {
    if (e.idle) continue;
    const f = categoryOf(e.category).focus;
    let t = Math.max(e.startedAt, dayStart);
    const end = Math.min(e.endedAt, dayStart + 24 * HOUR);
    while (t < end) {
      const h = Math.floor((t - dayStart) / HOUR);
      const next = Math.min(end, dayStart + (h + 1) * HOUR);
      const ms = next - t;
      if (h >= 0 && h < 24) {
        workByHour[h] += ms;
        if (f === 'focused') focusByHour[h] += ms;
        if (f === 'distracted') distractByHour[h] += ms;
      }
      t = next;
    }
  }
  return {
    day: dayStart,
    work: n.work,
    focused: n.focused,
    distracted: n.distracted,
    rest: n.rest,
    idle: n.idle,
    focusCount: n.focusCount,
    caught: n.caught,
    totals: n.totals,
    first: n.first,
    last: n.last,
    focusByHour,
    workByHour,
    distractByHour,
  };
}

export const emptyStats = (day) => ({
  day, work: 0, focused: 0, distracted: 0, rest: 0, idle: 0, focusCount: 0, caught: 0, totals: {},
  first: null, last: null, focusByHour: new Array(24).fill(0), workByHour: new Array(24).fill(0), distractByHour: new Array(24).fill(0),
});

// The best 2-hour stretch for focus over a list of days: { weekday-agnostic hour, avg focused min }.
export function bestFocusWindow(days) {
  const sum = new Array(24).fill(0);
  let counted = 0;
  for (const d of days) {
    if (d.work < 30 * 60e3) continue;
    counted++;
    d.focusByHour.forEach((ms, h) => (sum[h] += ms));
  }
  if (!counted) return null;
  let best = 0, at = 9;
  for (let h = 5; h < 22; h++) {
    const v = sum[h] + sum[h + 1];
    if (v > best) { best = v; at = h; }
  }
  return { from: at, to: at + 2, avgMin: Math.round(best / counted / 60000) };
}
