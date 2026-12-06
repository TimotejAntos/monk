// Extension rule logic, on synthetic pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  normalizeDomain, hostMatches, buildDynamicRules, buildSeedRules, scorePorn, matchTopic, decidePage, parseSite, urlOnSite,
  PRIORITY, FOCUS_ID_BASE, ALLOW_ID_BASE,
} from '../extension/lib/rules.js';

const T = Date.UTC(2026, 11, 5, 10, 0, 0);
const lock = (over = {}) => ({ id: 'L1', title: 'Edit video', endsAt: T + 30 * 60_000, sites: ['youtube.com'], topics: ['football'], ...over });

test('normalizeDomain cleans input and refuses junk', () => {
  assert.equal(normalizeDomain('https://www.YouTube.com/watch?v=1'), 'youtube.com');
  assert.equal(normalizeDomain('m.reddit.com:443/r/x'), 'm.reddit.com');
  assert.equal(normalizeDomain('user@site.sk'), 'site.sk');
  assert.equal(normalizeDomain('not a domain'), '');
  assert.equal(normalizeDomain('localhost'), '');
  assert.equal(normalizeDomain(''), '');
});

test('hostMatches covers subdomains but not look-alikes', () => {
  assert.ok(hostMatches('m.youtube.com', 'youtube.com'));
  assert.ok(hostMatches('youtube.com', 'youtube.com'));
  assert.equal(hostMatches('notyoutube.com', 'youtube.com'), false);
});

test('focus rules exist only while the lock runs, and win over allow', () => {
  const on = buildDynamicRules({ lock: lock(), allow: ['example.org'] }, T);
  const focus = on.filter((r) => r.id >= FOCUS_ID_BASE && r.id < ALLOW_ID_BASE);
  const allow = on.filter((r) => r.id >= ALLOW_ID_BASE);
  assert.equal(focus.length, 2);
  assert.equal(focus[0].action.type, 'redirect');
  assert.match(focus[0].action.redirect.extensionPath, /why=focus&d=youtube\.com/);
  assert.equal(allow.length, 1);
  assert.ok(focus[0].priority > allow[0].priority && allow[0].priority > PRIORITY.porn);
  const off = buildDynamicRules({ lock: lock(), allow: [] }, T + 31 * 60_000);
  assert.equal(off.length, 0);
  assert.equal(new Set(on.map((r) => r.id)).size, on.length, 'rule ids are unique');
});

test('seed rules: unique ids, redirect for pages, block for the rest', () => {
  const domains = Array.from({ length: 1201 }, (_, i) => `site${i}.example`);
  const rules = buildSeedRules([...domains, 'bad domain']);
  assert.equal(rules.length, 6); // 3 chunks x 2
  assert.equal(new Set(rules.map((r) => r.id)).size, 6);
  assert.equal(rules[0].action.type, 'redirect');
  assert.equal(rules[1].action.type, 'block');
  const built = JSON.parse(fs.readFileSync(new URL('../extension/rules/porn_seed.json', import.meta.url)));
  assert.ok(built.length >= 2 && built.every((r) => r.priority === PRIORITY.porn));
});

test('porn check: blocks clear porn pages (EN + SK)', () => {
  assert.ok(scorePorn({ url: 'https://hot.example/free-porn-videos', title: 'Free porn videos - XXX', text: 'xxx porn sex videos' }).block);
  assert.ok(scorePorn({ url: 'https://x.example/', title: 'Porno zadarmo', text: 'sex videá a erotické videá, nahé ženy' }).block);
  assert.ok(scorePorn({ url: 'https://x.example/', title: 'Home', description: 'RTA-5042-1996-1400-1577-RTA', text: '' }).block);
});

test('porn check: lets normal and recovery pages through', () => {
  const pages = [
    { url: 'https://en.wikipedia.org/wiki/Pornography_addiction', title: 'Pornography addiction - Wikipedia', text: 'Research on porn addiction and recovery. Study results. Health effects.' },
    { url: 'https://news.example/sex-education', title: 'Sex education in schools', text: 'Health class news about sex education.' },
    { url: 'https://shop.example/', title: 'Adult bikes for sale', text: 'Bikes for adult riders.' },
    { url: 'https://www.sme.sk/', title: 'SME - správy', text: 'Správy zo Slovenska a zo sveta.' },
  ];
  for (const p of pages) assert.equal(scorePorn(p).block, false, p.title);
});

test('topic check: title or URL, or 4+ times in text', () => {
  assert.equal(matchTopic({ url: 'https://news.example/football/x', title: 'Results', text: '' }, ['football']), 'football');
  assert.equal(matchTopic({ url: 'https://a.example/', title: 'Weekend', text: 'football '.repeat(4) }, ['football']), 'football');
  assert.equal(matchTopic({ url: 'https://a.example/', title: 'Weekend', text: 'football once' }, ['football']), null);
  assert.equal(matchTopic({ url: 'https://a.example/', title: 'Footballer', text: '' }, ['football']), null);
});

test('decidePage: focus site, focus topic, porn, allow list', () => {
  const st = { lock: lock(), allow: ['allowed.example'] };
  assert.deepEqual(decidePage({ url: 'https://m.youtube.com/watch', title: '' }, st, T), { why: 'focus', detail: 'youtube.com' });
  assert.deepEqual(decidePage({ url: 'https://bbc.example/sport', title: 'Football live' }, st, T), { why: 'focus', detail: 'football' });
  assert.equal(decidePage({ url: 'https://m.youtube.com/watch', title: '' }, st, T + 40 * 60_000), null);
  const porn = { url: 'https://allowed.example/x', title: 'Free porn videos XXX', text: 'porn porn' };
  assert.equal(decidePage(porn, st, T), null);
  assert.equal(decidePage({ ...porn, url: 'https://other.example/x' }, st, T).why, 'porn');
  assert.equal(decidePage({ url: 'chrome://settings', title: 'porn' }, st, T), null);
});

test('own sites: a whole site or a part of it', () => {
  assert.deepEqual(parseSite('https://www.YouTube.com/Shorts/?x=1'), { domain: 'youtube.com', path: '/shorts' });
  assert.deepEqual(parseSite('my-blog.example'), { domain: 'my-blog.example', path: '' });
  assert.equal(parseSite('not a site'), null);
  assert.ok(urlOnSite('https://m.youtube.com/shorts/abc', parseSite('youtube.com/shorts')));
  assert.equal(urlOnSite('https://www.youtube.com/shortsx', parseSite('youtube.com/shorts')), false);
  assert.equal(urlOnSite('https://www.youtube.com/watch?v=1', parseSite('youtube.com/shorts')), false);

  const st = { lock: lock({ sites: ['youtube.com/shorts', 'my-blog.example'], topics: [] }), allow: [] };
  const rules = buildDynamicRules(st, T).filter((r) => r.priority === PRIORITY.focus);
  assert.deepEqual(rules[0].condition, { urlFilter: '||youtube.com/shorts^', resourceTypes: ['main_frame'] });
  assert.deepEqual(rules[2].condition, { requestDomains: ['my-blog.example'], resourceTypes: ['main_frame'] });
  // YouTube moves to Shorts without a page load, so the page check must catch it too.
  assert.deepEqual(decidePage({ url: 'https://www.youtube.com/shorts/zz', title: '' }, st, T), { why: 'focus', detail: 'youtube.com/shorts' });
  assert.equal(decidePage({ url: 'https://www.youtube.com/watch?v=1', title: 'Lecture' }, st, T), null);
});

test('YouTube: topics and categories per video, the rest of YouTube stays open', () => {
  const st = { lock: lock({ sites: [], topics: ['football', 'entertainment'] }), allow: [] };
  const video = (yt, extra = {}) => ({
    url: 'https://www.youtube.com/watch?v=abc', title: 'Video - YouTube',
    text: 'football football football football football', // the side list: must not count
    youtube: { id: 'abc', title: 'Video', channel: 'Some channel', keywords: [], category: 'Education', description: '', ...yt }, ...extra,
  });
  assert.equal(decidePage(video({}), st, T), null);
  assert.equal(decidePage(video({ category: 'Entertainment' }), st, T).detail, 'entertainment');
  assert.equal(decidePage(video({ keywords: ['Premier League', 'Football'] }), st, T).detail, 'football');
  assert.equal(decidePage(video({ description: 'Football highlights. More football every week.' }), st, T).detail, 'football');
  assert.equal(decidePage(video({ description: 'Not about football at all.' }), st, T), null);
  assert.equal(decidePage({ url: 'https://www.youtube.com/', title: 'YouTube', text: 'football '.repeat(20) }, st, T), null);
  assert.equal(decidePage({ url: 'https://www.youtube.com/results?search_query=football', title: 'football - YouTube', text: '' }, st, T).detail, 'football');
  // Other sites keep the old rule: 4+ times in the text blocks.
  assert.equal(decidePage({ url: 'https://news.example/a', title: 'Sport', text: 'football '.repeat(5) }, st, T).detail, 'football');
  assert.equal(matchTopic({ url: 'https://www.youtube.com/watch?v=abc', title: 'x', youtube: { category: 'Sports' } }, ['sport']), 'sport');
});
