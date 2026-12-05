// Your own rules and the daily report input. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseTarget, matchUserRule } from '../core/prefs.js';
import { compileRules, makeCategorizer } from '../core/categorize.js';
import { reportInput, dayNumbers } from '../core/report-input.js';
import { composeDay } from '../core/sessions.js';
import { makeDemoDay, makeDemoSessions } from '../core/demo-day.js';

test('what you type becomes a website or an app rule', () => {
  assert.deepEqual(parseTarget('https://www.YouTube.com/feed/trending'), { kind: 'domain', value: 'youtube.com' });
  assert.deepEqual(parseTarget('instagram.com'), { kind: 'domain', value: 'instagram.com' });
  assert.deepEqual(parseTarget('Steam'), { kind: 'app', value: 'Steam' });
  assert.deepEqual(parseTarget('steam.exe'), { kind: 'app', value: 'steam' });
  assert.equal(parseTarget('   '), null);
});

test('a site rule covers its subdomains, and the longest rule wins', () => {
  const rules = [
    { id: 1, kind: 'domain', value: 'youtube.com', category: 'entertainment' },
    { id: 2, kind: 'domain', value: 'studio.youtube.com', category: 'design' },
  ];
  assert.equal(matchUserRule(rules, { url: 'https://m.youtube.com/watch?v=1' }).category, 'entertainment');
  assert.equal(matchUserRule(rules, { url: 'https://studio.youtube.com/channel' }).category, 'design');
  assert.equal(matchUserRule(rules, { url: 'https://notyoutube.com/' }), null, 'no match on a lookalike domain');
});

test('your rules beat the built-in rules and the AI-learned ones', () => {
  const builtIn = compileRules(JSON.parse(fs.readFileSync(new URL('../rules/default-rules.json', import.meta.url))));
  const learned = new Map([['domain:linkedin.com', 'communication']]);
  const mine = [
    { kind: 'domain', value: 'linkedin.com', category: 'entertainment' },
    { kind: 'app', value: 'Code', category: 'entertainment' },
  ];
  const cat = makeCategorizer(builtIn, learned, mine);
  assert.equal(cat({ appName: 'Chrome', url: 'https://www.linkedin.com/feed' }).category, 'entertainment');
  assert.equal(cat({ appName: 'Code', title: 'x' }).category, 'entertainment');
  assert.equal(makeCategorizer(builtIn, learned, [])({ appName: 'Code', title: 'x' }).category, 'code', 'without the rule Code is code');
});

test('the daily report input carries the real numbers, and no titles when titles are off', () => {
  const day = new Date('2026-11-17T00:00:00');
  const sessions = makeDemoSessions(day);
  const composed = composeDay(makeDemoDay(day), sessions, new Date('2026-11-17T23:00:00').getTime());
  const n = dayNumbers(composed, sessions);
  assert.ok(n.work > 8 * 3600e3 && n.focused > 0 && n.distracted > 0 && n.rest > 0);
  assert.equal(n.focusCount, 2);
  assert.equal(n.caught, 1);
  const withTitles = reportInput(composed, sessions, { day: day.getTime(), sendTitles: true }).text;
  const without = reportInput(composed, sessions, { day: day.getTime(), sendTitles: false }).text;
  assert.match(withTitles, /Timeline design in Figma/);
  assert.doesNotMatch(without, /Timeline design in Figma/);
  assert.doesNotMatch(without, /monk-ep1/);
  assert.match(without, /youtube\.com/, 'domains of distractions are still named');
  assert.ok(withTitles.length < 12000, `short enough for a cheap call (${withTitles.length} chars)`);
});
