// Offline check of the OpenAI path. No key, no network: a tiny fake OpenAI server on localhost.
// Run: node scripts/mock-openai.mjs
import http from 'node:http';
import { makeDemoDay } from '../core/demo-day.js';

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const j = JSON.parse(body || '{}');
    if (j.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const parts = ['Mostly design work in Figma.', '\n- 40 min — Thumbnail layouts', '\n- 12 min — YouTube'];
      for (const p of parts) res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: j.model, choices: [{ index: 0, delta: { content: p } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: j.model, choices: [], usage: { prompt_tokens: 1000, completion_tokens: 200 } })}\n\n`);
      res.end('data: [DONE]\n\n');
      return;
    }
    const ok = j.response_format?.json_schema?.strict === true;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'y', object: 'chat.completion', model: j.model,
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ results: [{ key: 'app:Figma', category: ok ? 'design' : 'nope' }, { key: 'app:Unasked', category: 'code' }] }) } }],
      usage: { prompt_tokens: 300, completion_tokens: 40 },
    }));
  });
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.OPENAI_API_KEY = 'sk-test-fake';
process.env.OPENAI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
delete process.env.ANTHROPIC_API_KEY;

const { summarize, categorizeUnknown, provider, modelId } = await import('../electron/ai.js');
const store = new Map();
const calls = [];
const db = { getSummary: (k) => store.get(k), putSummary: (k, v) => store.set(k, v), logCall: (c) => calls.push(c) };

const day = new Date(); day.setHours(0, 0, 0, 0);
const events = makeDemoDay(day.getTime()).slice(0, 40);
const from = events[0].startedAt, to = events.at(-1).endedAt;
let deltas = 0;
const a = await summarize({ events, sendTitles: true, from, to }, () => deltas++, db);
const b = await summarize({ events, sendTitles: true, from, to }, () => {}, db);
const cats = await categorizeUnknown([{ key: 'app:Figma', appName: 'Figma' }], db);
server.closeAllConnections();
server.close();

const check = (name, ok) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`) || ok;
const all = [
  check(`provider is openai (${provider()} ${modelId()})`, provider() === 'openai'),
  check(`summary streamed in ${deltas} pieces`, deltas === 3 && a.text.startsWith('Mostly design')),
  check(`cost from usage = $${a.costUsd.toFixed(6)}`, Math.abs(a.costUsd - (1000 * 0.1 + 200 * 0.5) / 1e6) < 1e-12),
  check('second click comes from cache, $0', b.cached === true && b.costUsd === 0),
  check('categorizer sends strict json_schema, drops unasked keys', cats.length === 1 && cats[0].category === 'design'),
  check(`two calls logged (${calls.map((c) => c.kind).join(', ')})`, calls.length === 2),
].every(Boolean);
process.exitCode = all ? 0 : 1;
