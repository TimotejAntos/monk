// Real AI check on SYNTHETIC data only (the demo day). Never sends real activity.
// Costs a fraction of a cent. Run: node scripts/live-ai-check.mjs
import 'dotenv/config';
import { makeDemoDay } from '../core/demo-day.js';
import { buildBlocks } from '../core/blocks.js';
import { summarize, categorizeUnknown, provider, modelId } from '../electron/ai.js';

const store = new Map();
const calls = [];
const db = { getSummary: (k) => store.get(k), putSummary: (k, v) => store.set(k, v), logCall: (c) => calls.push(c) };

const day = new Date(); day.setHours(0, 0, 0, 0);
const events = makeDemoDay(day.getTime());
const block = buildBlocks(events).sort((a, b) => b.endedAt - b.startedAt - (a.endedAt - a.startedAt))[0];
const inBlock = events.filter((e) => e.startedAt < block.endedAt && e.endedAt > block.startedAt);

console.log(`Provider: ${provider()} ${modelId()}`);
console.log(`Block: ${block.category}, ${Math.round((block.endedAt - block.startedAt) / 60000)} min, ${inBlock.length} notes\n`);

let first = 0;
const t0 = Date.now();
const a = await summarize({ events: inBlock, sendTitles: true, from: block.startedAt, to: block.endedAt }, () => { if (!first) first = Date.now() - t0; }, db);
const total = Date.now() - t0;
console.log(a.text, '\n');
console.log(`First words after ${first} ms. Full answer after ${total} ms.`);
console.log(`Cost: $${a.costUsd.toFixed(6)} (${calls[0]?.inputTokens} in, ${calls[0]?.outputTokens} out, model ${a.model})`);

const t1 = Date.now();
const b = await summarize({ events: inBlock, sendTitles: true, from: block.startedAt, to: block.endedAt }, () => {}, db);
console.log(`Second click: cached=${b.cached}, $${b.costUsd}, ${Date.now() - t1} ms\n`);

const t2 = Date.now();
const cats = await categorizeUnknown([
  { key: 'app:Figma', appName: 'Figma' },
  { key: 'domain:reddit.com', appName: 'Chrome', domain: 'reddit.com' },
  { key: 'app:Slack', appName: 'Slack' },
], db);
const c = calls.find((x) => x.kind === 'categorize');
console.log(`Categorizer: ${cats.map((r) => `${r.key} → ${r.category}`).join(', ')}`);
console.log(`  ${Date.now() - t2} ms, $${c?.costUsd.toFixed(6)}`);
