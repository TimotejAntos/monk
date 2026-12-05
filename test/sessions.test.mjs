// Focus sessions, breaks and logged blocks. Synthetic events only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { composeDay, focusStats, activeSession, sessionEnd } from '../core/sessions.js';
import { buildBlocks, buildGaps } from '../core/blocks.js';
import { makeDemoDay, makeDemoSessions } from '../core/demo-day.js';

const M = 60 * 1000;
const T0 = new Date('2026-11-17T09:00:00').getTime();
const ev = (category, a, b, extra = {}) => ({
  appName: extra.appName || 'Code', title: extra.title || 't', url: extra.url || null, category,
  startedAt: T0 + a * M, endedAt: T0 + b * M, idle: extra.idle ? 1 : 0, deviceId: 'test',
});
const focus = (a, b, extra = {}) => ({ id: 1, kind: 'focus', title: 'Deep work', startedAt: T0 + a * M, endedAt: T0 + b * M, plannedEnd: T0 + b * M, allowed: [], distractions: [], ...extra });

test('a focus session keeps tracked notes and fills idle time inside it as focus', () => {
  const events = [ev('code', 0, 10), ev('miscellaneous', 10, 30, { idle: true }), ev('code', 30, 40)];
  const out = composeDay(events, [focus(0, 40)]);
  assert.equal(out.filter((e) => e.idle).length, 0, 'no idle left inside the focus session');
  const fill = out.find((e) => e.category === 'focus');
  assert.ok(fill, 'idle became focus time');
  assert.equal(fill.endedAt - fill.startedAt, 20 * M);
  assert.equal(buildGaps(out).length, 0, 'no grey gap inside a focus session');
});

test('"not a distraction" turns that site into focus time, only inside its session', () => {
  const yt = { appName: 'Chrome', url: 'https://www.youtube.com/watch?v=x', title: 'Tutorial' };
  const events = [ev('entertainment', 0, 10, yt), ev('entertainment', 50, 55, yt)];
  const out = composeDay(events, [focus(0, 40, { allowed: ['domain:youtube.com'] })]);
  const inside = out.find((e) => e.startedAt === T0);
  const after = out.find((e) => e.startedAt === T0 + 50 * M);
  assert.equal(inside.category, 'focus');
  assert.equal(inside.allowed, true);
  assert.equal(after.category, 'entertainment', 'outside the session it is still a distraction');
});

test('a break replaces what was tracked and is never a distraction', () => {
  const events = [ev('code', 0, 10), ev('entertainment', 10, 25, { appName: 'Chrome' }), ev('code', 25, 40)];
  const brk = { id: 2, kind: 'break', title: 'Coffee', startedAt: T0 + 10 * M, endedAt: T0 + 25 * M, plannedEnd: T0 + 25 * M };
  const out = composeDay(events, [brk]);
  assert.equal(out.filter((e) => e.category === 'entertainment').length, 0);
  const b = out.find((e) => e.category === 'break');
  assert.equal(b.endedAt - b.startedAt, 15 * M);
  assert.equal(b.title, 'Coffee');
});

test('a logged block cuts tracked notes at its edges and stays its own block', () => {
  const events = [ev('code', 0, 30)];
  const manual = { id: 3, kind: 'manual', title: 'Whiteboard', category: 'code', startedAt: T0 + 10 * M, endedAt: T0 + 20 * M };
  const out = composeDay(events, [manual]);
  assert.deepEqual(out.map((e) => [Math.round((e.startedAt - T0) / M), Math.round((e.endedAt - T0) / M)]), [[0, 10], [10, 20], [20, 30]]);
  const blocks = buildBlocks(out);
  assert.equal(blocks.length, 3, 'same category, but the logged block is not merged into the tracked ones');
  assert.equal(blocks[1].sessionKind, 'manual');
  assert.equal(blocks[1].title, 'Whiteboard');
});

test('a running session grows until now and stops at its planned end', () => {
  const s = { id: 4, kind: 'focus', startedAt: T0, endedAt: null, plannedEnd: T0 + 45 * M };
  assert.equal(sessionEnd(s, T0 + 10 * M), T0 + 10 * M);
  assert.equal(sessionEnd(s, T0 + 90 * M), T0 + 45 * M);
  assert.equal(activeSession([s], T0 + 10 * M), s);
  assert.equal(activeSession([s], T0 + 50 * M), null);
});

test('focus stats count focused, distracted and allowed time', () => {
  const yt = { appName: 'Chrome', url: 'https://youtube.com/x' };
  const events = [ev('code', 0, 20), ev('entertainment', 20, 25, yt), ev('communication', 25, 30)];
  const s = focus(0, 30, { distractions: [{ key: 'domain:youtube.com', at: T0 + 21 * M, closed: true }] });
  const st = focusStats(composeDay(events, [s]), s);
  assert.equal(st.focused, 20 * M);
  assert.equal(st.distracted, 5 * M);
  assert.equal(st.other, 5 * M);
  assert.equal(st.distractions, 1);
});

test('the demo sessions fit the demo day', () => {
  const day = new Date('2026-11-17T00:00:00');
  const out = composeDay(makeDemoDay(day), makeDemoSessions(day));
  assert.ok(out.some((e) => e.category === 'break'), 'lunch is a pink break');
  assert.ok(out.some((e) => e.sessionKind === 'manual'), 'a logged block');
  assert.equal(out.filter((e) => e.idle).length, 0, 'lunch idle was replaced by the break');
  const blocks = buildBlocks(out);
  assert.ok(blocks.some((b) => b.category === 'entertainment' && b.startedAt >= new Date('2026-11-17T13:50:00').getTime() && b.endedAt <= new Date('2026-11-17T13:55:00').getTime()),
    'the caught distraction shows as its own red block inside the focus session');
});
