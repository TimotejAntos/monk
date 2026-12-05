// Compare OpenAI models on the SAME synthetic block (demo day only, never real data).
// Run: node scripts/model-bench.mjs gpt-5.4-nano gpt-6-luna
import 'dotenv/config';
import OpenAI from 'openai';
import { makeDemoDay } from '../core/demo-day.js';
import { buildBlocks } from '../core/blocks.js';
import { compactLines, linesToText } from '../core/compact.js';

const models = process.argv.slice(2);
const day = new Date(); day.setHours(0, 0, 0, 0);
const events = makeDemoDay(day.getTime());
const block = buildBlocks(events).sort((a, b) => b.endedAt - b.startedAt - (a.endedAt - a.startedAt))[0];
const user = `Log:\n${linesToText(compactLines(block.events, { sendTitles: true }))}`;
const system = 'Say in one sentence what this person did, then 3 lines "- N min — what". Minutes from the log only.';

const client = new OpenAI();
for (const model of models) {
  for (const effort of [undefined, 'minimal', 'low', 'none']) {
    const t0 = Date.now();
    let first = 0, text = '', usage = null;
    try {
      const stream = await client.chat.completions.create({
        model, max_completion_tokens: 1200, stream: true, stream_options: { include_usage: true },
        ...(effort ? { reasoning_effort: effort } : {}),
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      });
      for await (const c of stream) {
        if (c.usage) usage = c.usage;
        const d = c.choices?.[0]?.delta?.content;
        if (d) { if (!first) first = Date.now() - t0; text += d; }
      }
      const r = usage?.completion_tokens_details?.reasoning_tokens ?? 0;
      console.log(`${model.padEnd(14)} effort=${String(effort ?? 'default').padEnd(8)} first ${String(first).padStart(5)} ms  total ${String(Date.now() - t0).padStart(5)} ms  in ${usage?.prompt_tokens} out ${usage?.completion_tokens} (reasoning ${r})  | ${text.split('\n')[0].slice(0, 70)}`);
    } catch (e) {
      console.log(`${model.padEnd(14)} effort=${String(effort ?? 'default').padEnd(8)} ERROR ${e.status ?? ''} ${(e.message || '').slice(0, 90)}`);
    }
  }
}
