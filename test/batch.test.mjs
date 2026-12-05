// Batching short blocks into Mixed blocks. Synthetic blocks only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { batchBlocks, minBlockMs } from '../core/batch.js';

const M = 60e3;
const T0 = new Date('2026-11-17T17:45:00').getTime();
const blk = (category, a, b) => ({
  id: `${category}-${a}`, category, startedAt: T0 + a * M, endedAt: T0 + b * M, apps: [{ name: 'App', ms: (b - a) * M }], events: [{ category, startedAt: T0 + a * M, endedAt: T0 + b * M }],
});

test('the threshold follows the zoom', () => {
  assert.equal(Math.round(minBlockMs(108) / M), 17);
  assert.equal(Math.round(minBlockMs(54) / M), 33);
  assert.equal(Math.round(minBlockMs(432) / M), 4);
});

test('a run of quick switches becomes one Mixed block with its mix', () => {
  // the messy evening: 2–4 minute bits of distraction, misc, AI and break
  const bits = [blk('entertainment', 0, 3), blk('miscellaneous', 3, 6), blk('ai', 6, 9), blk('entertainment', 9, 13), blk('break', 13, 14), blk('miscellaneous', 14, 17)];
  const out = batchBlocks(bits, minBlockMs(54));
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'group');
  assert.equal(out[0].mix[0].category, 'entertainment', 'distraction is the biggest part');
  assert.equal(out[0].mix[0].ms, 7 * M);
  assert.equal(out[0].events.length, 6, 'the AI still reads every note inside');
});

test('a long block stays itself and splits the groups around it', () => {
  const out = batchBlocks([blk('ai', 0, 2), blk('code', 2, 4), blk('design', 4, 60), blk('ai', 60, 62), blk('code', 62, 64)], minBlockMs(108));
  assert.deepEqual(out.map((b) => b.kind || b.category), ['group', 'design', 'group']);
});

test('zooming in brings the detail back', () => {
  const bits = [blk('entertainment', 0, 6), blk('ai', 6, 12), blk('code', 12, 18)];
  assert.equal(batchBlocks(bits, minBlockMs(54)).length, 1);
  assert.equal(batchBlocks(bits, minBlockMs(432)).length, 3);
});

test('a long fragmented stretch becomes several readable groups, and a far gap starts a new one', () => {
  const bits = Array.from({ length: 30 }, (_, i) => blk(i % 2 ? 'ai' : 'entertainment', i * 3, i * 3 + 3));
  const groups = batchBlocks(bits, minBlockMs(108));
  assert.ok(groups.length >= 2 && groups.length <= 4, `groups: ${groups.length}`);
  const apart = batchBlocks([blk('ai', 0, 3), blk('code', 3, 6), blk('ai', 30, 33), blk('code', 33, 36)], minBlockMs(108));
  assert.equal(apart.length, 2);
});
