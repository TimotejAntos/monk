// A synthetic year of day stats for Demo day, so the Overview charts look like a real history on
// camera. 100% made up, seeded by the date: the same day always gets the same numbers.
// Weekdays: 5–9 h of work with a morning focus peak; weekends: little or nothing.

import { emptyStats } from './stats.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MIN = 60e3;

export function demoDayStats(dayStart) {
  const d = new Date(dayStart);
  const seed = d.getFullYear() * 1000 + d.getMonth() * 40 + d.getDate();
  const r = rng(seed);
  const s = emptyStats(dayStart);
  const weekday = d.getDay(); // 0 Sun
  const weekend = weekday === 0 || weekday === 6;
  if (weekend && r() < 0.55) return s; // most weekends off
  // A slow upward trend over the year, so "Yearly" tells a story.
  const yearPos = (d.getMonth() + d.getDate() / 31) / 12;
  const energy = (weekend ? 0.3 : 0.85 + 0.25 * r()) * (0.88 + 0.22 * yearPos);
  const start = weekend ? 10 : 8 + Math.floor(r() * 2);
  const end = weekend ? 13 : 17 + Math.floor(r() * 3);
  for (let h = start; h < end; h++) {
    const lunch = h === 12 || h === 13 ? 0.45 : 1;
    const morning = h >= 9 && h <= 11 ? 1.18 : h >= 14 && h <= 16 ? 1.0 : 0.82;
    const work = Math.min(60, (50 + r() * 12) * lunch) * MIN;
    const focusShare = Math.min(0.95, (0.55 + r() * 0.3) * morning * energy + (weekday === 2 || weekday === 3 ? 0.06 : 0));
    const distract = r() < 0.32 ? (3 + r() * 12) * MIN : 0;
    const f = Math.max(0, Math.min(work - distract, work * focusShare));
    s.workByHour[h] = work;
    s.focusByHour[h] = f;
    s.distractByHour[h] = distract;
  }
  s.work = s.workByHour.reduce((a, b) => a + b, 0);
  s.focused = s.focusByHour.reduce((a, b) => a + b, 0);
  s.distracted = s.distractByHour.reduce((a, b) => a + b, 0);
  s.rest = weekend ? 0 : (25 + Math.round(r() * 30)) * MIN;
  s.focusCount = weekend ? 0 : 1 + Math.floor(r() * 3);
  s.caught = Math.floor(r() * 3);
  s.first = dayStart + start * 3600e3;
  s.last = dayStart + end * 3600e3;
  const other = Math.max(0, s.work - s.focused - s.distracted);
  s.totals = { code: s.focused * 0.45, design: s.focused * 0.35, ai: s.focused * 0.2, communication: other * 0.6, admin: other * 0.4, entertainment: s.distracted };
  return s;
}
