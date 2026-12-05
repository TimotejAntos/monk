// All tests use synthetic windows only. No real activity is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NoteMachine } from '../core/note-machine.js';
import { compileRules, makeCategorizer, unknownKey } from '../core/categorize.js';
import { buildBlocks, buildGaps, eventsInRange } from '../core/blocks.js';
import { compactLines, linesToText, MAX_LINES } from '../core/compact.js';
import { makeDemoDay } from '../core/demo-day.js';

const S = 1000, M = 60 * S;
const T0 = new Date('2026-11-17T09:00:00').getTime();
const win = (appName, title, url = null, extra = {}) => ({ appName, title, url, ...extra });

function machine() {
  const closed = [];
  const m = new NoteMachine({ onClose: (n) => closed.push(n), deviceId: 'test' });
  return { m, closed };
}

// ---------- layer 1: notes ----------
test('new note when the title changes', () => {
  const { m, closed } = machine();
  m.observe(win('Code', 'a.js'), 0, T0);
  m.observe(win('Code', 'a.js'), 0, T0 + 15 * S);
  m.observe(win('Code', 'b.js'), 0, T0 + 20 * S);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].title, 'a.js');
  assert.equal(closed[0].endedAt - closed[0].startedAt, 20 * S);
});

test('a note is cut at 180 s', () => {
  const { m, closed } = machine();
  for (let t = 0; t <= 200; t += 15) m.observe(win('Code', 'a.js'), 0, T0 + t * S);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].endedAt - closed[0].startedAt, 180 * S);
  assert.equal(m.open.startedAt, T0 + 180 * S);
});

test('idle over 5 min closes the note back at the time input stopped, then writes an idle note', () => {
  const { m, closed } = machine();
  m.observe(win('Code', 'a.js'), 0, T0);
  m.observe(win('Code', 'a.js'), 60, T0 + 120 * S); // last input at T0+60s
  m.observe(win('Code', 'a.js'), 301, T0 + 361 * S); // now idle
  assert.equal(closed.length, 1);
  assert.equal(closed[0].endedAt, T0 + 60 * S);
  m.observe(win('Code', 'a.js'), 0, T0 + 900 * S); // back
  const idle = closed.find((n) => n.idle);
  assert.ok(idle);
  assert.equal(idle.startedAt, T0 + 60 * S);
  assert.equal(idle.endedAt, T0 + 900 * S);
  assert.equal(m.open.startedAt, T0 + 900 * S);
});

test('incognito keeps no title and no URL', () => {
  const { m, closed } = machine();
  m.observe(win('Chrome', 'Secret - Incognito', 'https://x.com/a', { private: true }), 0, T0);
  m.pause(T0 + 30 * S);
  assert.equal(closed[0].title, null);
  assert.equal(closed[0].url, null);
});

test('lock or sleep closes the note right away', () => {
  const { m, closed } = machine();
  m.observe(win('Code', 'a.js'), 0, T0);
  m.pause(T0 + 40 * S);
  assert.equal(closed.length, 1);
  assert.equal(m.open, null);
});

// ---------- layer 2: rules ----------
const rules = compileRules(JSON.parse(fs.readFileSync(new URL('../rules/default-rules.json', import.meta.url))));

test('URL rules come first, the most specific wins', () => {
  const cat = makeCategorizer(rules);
  assert.equal(cat(win('Chrome', 'Video', 'https://www.youtube.com/watch?v=1')).category, 'entertainment');
  assert.equal(cat(win('Chrome', 'Studio', 'https://studio.youtube.com/channel/1')).category, 'design');
  assert.equal(cat(win('Chrome', 'repo', 'https://github.com/a/b')).category, 'code');
});

test('a title rule narrows a URL rule', () => {
  const cat = makeCategorizer(rules);
  assert.equal(cat(win('Chrome', 'Messages - Upwork', 'https://www.upwork.com/ab/messages/rooms/1')).category, 'communication');
  assert.equal(cat(win('Chrome', 'Find work - Upwork', 'https://www.upwork.com/nx/find-work/')).category, 'admin');
});

test('app rules when there is no URL; unknown is miscellaneous and flagged', () => {
  const cat = makeCategorizer(rules);
  assert.equal(cat(win('Code', 'x.js')).category, 'code');
  const u = cat(win('SomeNewApp', 'hello'));
  assert.equal(u.category, 'miscellaneous');
  assert.equal(u.unknown, true);
  assert.equal(unknownKey(win('Chrome', 't', 'https://www.example.org/x')), 'domain:example.org');
});

test('a learned rule (from the AI pass) wins and is used for free next time', () => {
  const learned = new Map([['domain:example.org', 'ai']]);
  const cat = makeCategorizer(rules, learned);
  assert.equal(cat(win('Chrome', 't', 'https://example.org/x')).category, 'ai');
});

// ---------- layer 4: blocks ----------
const ev = (category, startMin, endMin, extra = {}) => ({ appName: 'A', title: 't', url: null, category, startedAt: T0 + startMin * M, endedAt: T0 + endMin * M, idle: 0, ...extra });

test('notes of one category with gaps under 2 min form one block', () => {
  const blocks = buildBlocks([ev('code', 0, 3), ev('code', 3.5, 6), ev('code', 9, 10)]);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].endedAt, T0 + 6 * M);
});

test('a short visit to another category stays inside the block', () => {
  const blocks = buildBlocks([ev('code', 0, 10), ev('communication', 10, 11), ev('code', 11, 20)]);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].events.length, 3);
});

test('idle is a gap, not a block', () => {
  const events = [ev('code', 0, 10), ev('miscellaneous', 10, 40, { idle: 1 }), ev('code', 40, 50)];
  assert.equal(buildBlocks(events).length, 2);
  const gaps = buildGaps(events);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].kind, 'idle');
});

test('a dragged range clips the notes to the range', () => {
  const r = eventsInRange([ev('code', 0, 30)], T0 + 10 * M, T0 + 20 * M);
  assert.equal(r[0].endedAt - r[0].startedAt, 10 * M);
});

// ---------- AI input ----------
test('repeats merge into one line with total minutes', () => {
  const lines = compactLines([ev('code', 0, 3, { title: 'a' }), ev('code', 3, 6, { title: 'a' }), ev('code', 6, 7, { title: 'b' })]);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].ms, 6 * M);
});

test('titles off: only app names and minutes leave the PC', () => {
  const lines = compactLines([ev('code', 0, 3, { title: 'secret.txt', url: 'https://bank.example/x' })], { sendTitles: false });
  const text = linesToText(lines);
  assert.ok(!text.includes('secret'));
  assert.ok(!text.includes('bank'));
  assert.ok(text.includes('3 min'));
});

test('never more than ~200 lines', () => {
  const many = Array.from({ length: 600 }, (_, i) => ev('code', i, i + 1, { title: `t${i}` }));
  assert.ok(compactLines(many).length <= MAX_LINES);
});

test('the demo day is believable and synthetic', () => {
  const day = makeDemoDay(new Date('2026-11-17T00:00:00'));
  assert.ok(day.length > 150);
  assert.ok(day.every((e) => e.deviceId === 'demo'));
  assert.ok(day.filter((e) => !e.idle).every((e) => e.endedAt - e.startedAt <= 180 * S));
  assert.ok(day.some((e) => e.idle), 'has a lunch break');
  const blocks = buildBlocks(day);
  assert.ok(blocks.length >= 8 && blocks.length <= 40, `blocks: ${blocks.length}`);
});
