// Turn the notes inside a block into the compact list we send to the AI.
// Repeats are merged first: the same app + title back to back becomes one line
// with total minutes. Max ~200 lines.
// sendTitles = false → only app names and minutes leave this PC.

import { categoryOf } from './categories.js';

export const MAX_LINES = 200;

export function domainOf(url) {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function hhmm(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function compactLines(events, { sendTitles = true } = {}) {
  const sorted = events.filter((e) => !e.idle).sort((a, b) => a.startedAt - b.startedAt);
  const lines = [];
  for (const e of sorted) {
    const key = sendTitles ? `${e.appName}|${e.title || ''}|${domainOf(e.url) || ''}` : e.appName;
    const last = lines[lines.length - 1];
    const ms = e.endedAt - e.startedAt;
    if (last && last.key === key) {
      last.ms += ms;
      last.endedAt = e.endedAt;
    } else {
      lines.push({
        key,
        startedAt: e.startedAt,
        endedAt: e.endedAt,
        ms,
        app: e.appName,
        title: sendTitles ? e.title || null : null,
        domain: sendTitles ? domainOf(e.url) : null,
        category: e.category,
      });
    }
  }

  // Too many lines: keep the biggest ones, in time order.
  let kept = lines;
  if (lines.length > MAX_LINES) {
    const cut = [...lines].sort((a, b) => b.ms - a.ms)[MAX_LINES - 1].ms;
    kept = lines.filter((l) => l.ms >= cut).slice(0, MAX_LINES);
  }
  return kept;
}

export function linesToText(lines) {
  return lines
    .map((l) => {
      const mins = Math.max(1, Math.round(l.ms / 60000));
      const parts = [hhmm(l.startedAt), `${mins} min`, l.app];
      if (l.title) parts.push(l.title);
      if (l.domain) parts.push(l.domain);
      parts.push(`[${categoryOf(l.category).label}]`);
      return parts.join(' | ');
    })
    .join('\n');
}
