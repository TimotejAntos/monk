// The day, boiled down to a short text for the daily report AI (about 1–3k tokens).
// Built from the composed day (tracked notes + focus sessions + breaks + logged blocks).
// sendTitles = false → only apps, domains and minutes; no window titles.

import { categoryOf } from './categories.js';
import { buildBlocks, totalsByCategory } from './blocks.js';
import { focusStats, sessionEnd } from './sessions.js';
import { domainOf } from './compact.js';

const hhmm = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
export const mins = (ms) => Math.round(ms / 60000);
const dur = (ms) => {
  const m = mins(ms);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

// The numbers the report shows and the AI reads. Counted here, never guessed by the AI.
export function dayNumbers(composed, sessions, now = Date.now()) {
  const totals = totalsByCategory(composed);
  let work = 0, focused = 0, distracted = 0, rest = 0, idle = 0;
  for (const [k, ms] of Object.entries(totals)) {
    work += ms;
    const f = categoryOf(k).focus;
    if (f === 'focused') focused += ms;
    if (f === 'distracted') distracted += ms;
    if (f === 'break') rest += ms;
  }
  for (const e of composed) if (e.idle) idle += e.endedAt - e.startedAt;
  const active = composed.filter((e) => !e.idle);
  const focusSessions = sessions.filter((s) => s.kind === 'focus');
  return {
    work, focused, distracted, rest, idle,
    first: active.length ? Math.min(...active.map((e) => e.startedAt)) : null,
    last: active.length ? Math.max(...active.map((e) => e.endedAt)) : null,
    totals,
    focusCount: focusSessions.length,
    focusMinutes: focusSessions.reduce((s, x) => s + (sessionEnd(x, now) - x.startedAt), 0),
    caught: focusSessions.reduce((s, x) => s + (x.distractions?.length || 0), 0),
  };
}

export function reportInput(composed, sessions, { day, sendTitles = true, now = Date.now() } = {}) {
  const n = dayNumbers(composed, sessions, now);
  const out = [];
  out.push(`Day: ${new Date(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`);
  if (n.first) out.push(`Work day ${dur(n.work)}, from ${hhmm(n.first)} to ${hhmm(n.last)}. Idle ${dur(n.idle)}.`);
  out.push(`Focused ${dur(n.focused)}, distracted ${dur(n.distracted)}, breaks ${dur(n.rest)}.`);
  out.push(
    'By category: ' +
      Object.entries(n.totals).sort((a, b) => b[1] - a[1]).map(([k, ms]) => `${categoryOf(k).label} ${dur(ms)}`).join(', ') + '.',
  );

  // Focus sessions with what happened inside.
  const focus = sessions.filter((s) => s.kind === 'focus').sort((a, b) => a.startedAt - b.startedAt);
  if (focus.length) {
    out.push('', 'Focus sessions:');
    for (const s of focus) {
      const st = focusStats(composed, s, now);
      const caught = (s.distractions || []).map((d) => d.key.replace(/^(domain|app):/, '')).join(', ');
      out.push(
        `- ${hhmm(s.startedAt)}–${hhmm(sessionEnd(s, now))} "${sendTitles ? s.title || 'untitled' : 'focus'}": planned ${dur(s.plannedEnd - s.startedAt)}, ` +
          `focused ${dur(st.focused)}, distracted ${dur(st.distracted)}${caught ? `, caught: ${caught}` : ''}${s.allowed?.length ? `, allowed: ${s.allowed.map((k) => k.replace(/^(domain|app):/, '')).join(', ')}` : ''}.`,
      );
    }
  } else {
    out.push('', 'No focus sessions today.');
  }
  const breaks = sessions.filter((s) => s.kind === 'break');
  if (breaks.length) out.push(`Breaks: ${breaks.map((b) => `${hhmm(b.startedAt)} ${dur(sessionEnd(b, now) - b.startedAt)}`).join(', ')}.`);

  // Where the distraction time went.
  const distr = new Map();
  for (const e of composed) {
    if (e.idle || e.category !== 'entertainment') continue;
    const k = domainOf(e.url) || e.appName;
    distr.set(k, (distr.get(k) || 0) + (e.endedAt - e.startedAt));
  }
  if (distr.size) {
    out.push('Distractions by site/app: ' + [...distr.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, ms]) => `${k} ${dur(ms)}`).join(', ') + '.');
  }

  // The day as blocks, in order (max ~60 lines).
  out.push('', 'Timeline (start | minutes | category | main apps' + (sendTitles ? ' | what' : '') + '):');
  const blocks = buildBlocks(composed).filter((b) => b.endedAt - b.startedAt >= 3 * 60e3);
  for (const b of blocks.slice(0, 60)) {
    const what = sendTitles ? b.title || b.events.find((e) => e.title)?.title || '' : '';
    out.push(`${hhmm(b.startedAt)} | ${mins(b.endedAt - b.startedAt)} | ${categoryOf(b.category).label} | ${b.apps.slice(0, 3).map((a) => a.name).join(', ')}${sendTitles && what ? ` | ${what.slice(0, 80)}` : ''}`);
  }
  return { text: out.join('\n'), numbers: n };
}
