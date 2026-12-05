// Layer 2: the librarian. Sorts a window into a category with regex rules.
// The order of checks, plus learned rules from the AI pass:
//   0. your own rules from Preferences win (core/prefs.js), then a learned rule for this exact domain / app (AI)
//   1. there is a URL → URL rules (regex on full URL and on the bare domain)
//   2. no URL rule hit → app-name rules
//   3. a rule with a title regex only counts if the title matches; it then beats one without
//   4. several hits → the most specific wins (longest url pattern, title beats no title)
//   5. no hit → "miscellaneous", marked unknown so the AI pass can look at it once

import { domainOf } from './compact.js';
import { matchUserRule } from './prefs.js';

export function compileRules(json) {
  return json.rules.map((r, i) => ({
    i,
    category: r.category,
    app: r.app ? new RegExp(r.app, 'i') : null,
    url: r.url ? new RegExp(r.url, 'i') : null,
    title: r.title ? new RegExp(r.title, 'i') : null,
    weight: (r.url ? r.url.length : 0) + (r.app ? r.app.length / 100 : 0) + (r.title ? 1000 : 0),
  }));
}

// The key a learned rule is stored under: one per domain, or one per app.
export function unknownKey(win) {
  const d = domainOf(win.url);
  return d ? `domain:${d}` : `app:${win.appName}`;
}

export function makeCategorizer(rules, learned = new Map(), userRules = []) {
  return function categorize(win) {
    const domain = domainOf(win.url);
    const title = win.title || '';

    const mine = matchUserRule(userRules, win);
    if (mine) return { category: mine.category, rule: 'user' };

    const fromLearned = learned.get(domain ? `domain:${domain}` : `app:${win.appName}`);
    if (fromLearned) return { category: fromLearned, rule: 'learned' };

    const pick = (cands) => {
      const ok = cands.filter((r) => !r.title || r.title.test(title));
      if (!ok.length) return null;
      return ok.reduce((a, b) => (b.weight > a.weight ? b : a));
    };

    if (win.url) {
      const hit = pick(rules.filter((r) => r.url && (r.url.test(win.url) || (domain && r.url.test(domain)))));
      if (hit) return { category: hit.category, rule: hit.i };
    }
    const hit = pick(rules.filter((r) => r.app && !r.url && r.app.test(win.appName || '')));
    if (hit) return { category: hit.category, rule: hit.i };

    return { category: 'miscellaneous', unknown: true };
  };
}
