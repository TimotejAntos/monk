// Your own rules, from the Preferences page. They beat every other rule.
//   { id, kind: 'domain' | 'app', value: 'youtube.com' | 'Steam', category: 'entertainment' | 'code' | ... }
// A domain rule also covers its subdomains (youtube.com → m.youtube.com), unless a longer rule
// says otherwise (studio.youtube.com → Design & video). The longest match wins.

import { domainOf } from './compact.js';

// What you type → a rule target. "https://www.YouTube.com/feed" → domain youtube.com, "Steam" → app Steam.
export function parseTarget(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const looksLikeDomain = /^[a-z]+:\/\//i.test(raw) || (/^[^\s/]+\.[a-z]{2,}([/:?#].*)?$/i.test(raw) && !/\.exe$/i.test(raw));
  if (looksLikeDomain) {
    const d = domainOf(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    return d ? { kind: 'domain', value: d.toLowerCase() } : null;
  }
  return { kind: 'app', value: raw.replace(/\.exe$/i, '') };
}

export function matchUserRule(userRules = [], win) {
  const d = (domainOf(win.url) || '').toLowerCase();
  const app = (win.appName || '').toLowerCase();
  let best = null;
  for (const r of userRules) {
    const v = r.value.toLowerCase();
    const hit = r.kind === 'domain' ? d && (d === v || d.endsWith(`.${v}`)) : app === v;
    if (hit && (!best || v.length > best.value.length || (r.kind === 'domain' && best.kind === 'app'))) best = r;
  }
  return best;
}

// One click to add the usual suspects.
export const SUGGESTED_DISTRACTIONS = [
  'youtube.com', 'instagram.com', 'tiktok.com', 'x.com', 'facebook.com', 'reddit.com', 'netflix.com', 'twitch.tv',
];
