// Offline summary. Used when there is no API key (and in the browser preview).
// It writes the same text format the AI writes, so the UI has one path:
//   line 1: headline
//   "- 40 min — what happened"   (3–5 bullets)
// It is honest about being simple: it only adds up minutes per app/title.

import { categoryOf } from './categories.js';
import { domainOf } from './compact.js';

export function localSummaryText(events, { sendTitles = true } = {}) {
  const groups = new Map();
  for (const e of events) {
    if (e.idle) continue;
    const d = domainOf(e.url);
    const label = sendTitles && d ? d : e.appName;
    const g = groups.get(label) || { label, ms: 0, titles: new Map(), category: e.category };
    g.ms += e.endedAt - e.startedAt;
    if (sendTitles && e.title) g.titles.set(e.title, (g.titles.get(e.title) || 0) + (e.endedAt - e.startedAt));
    groups.set(label, g);
  }
  const top = [...groups.values()].sort((a, b) => b.ms - a.ms).slice(0, 5).filter((g) => g.ms >= 60000);
  if (!top.length) return 'Nothing long enough to summarize here.';
  const mins = (ms) => Math.max(1, Math.round(ms / 60000));
  const lead = top[0];
  const total = top.reduce((s, g) => s + g.ms, 0);
  const catLabel = categoryOf(lead.category).label;
  const headline = `Mostly ${lead.label}: ${mins(lead.ms)} of ${mins(total)} min${catLabel === lead.label ? '' : ` (${catLabel})`}.`;
  const bullets = top.map((g) => {
    const bestTitle = [...g.titles.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return `- ${mins(g.ms)} min — ${g.label}${bestTitle ? `: ${bestTitle}` : ''}`;
  });
  return [headline, ...bullets, `Name: ${lead.label}`].join('\n');
}
