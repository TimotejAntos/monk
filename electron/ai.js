// The AI parts. Both use a fast, cheap model.
// Provider: Claude (ANTHROPIC_API_KEY, Haiku 5.5) or OpenAI (OPENAI_API_KEY). Claude wins if both keys are set,
// unless MONK_PROVIDER=openai.
// 1. summarize(): "What did I do here?" for a block or a dragged range. Streams. Cached.
// 2. categorizeUnknown(): windows no rule knows → one cheap call → saved as a rule forever.
// The API keys come from .env. They are never in the code.

import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { CATEGORIES, CATEGORY_ORDER } from '../core/categories.js';
import { compactLines, linesToText } from '../core/compact.js';
import { localSummaryText } from '../core/local-summary.js';

export function provider() {
  const want = (process.env.MONK_PROVIDER || '').toLowerCase();
  if (want === 'openai' && process.env.OPENAI_API_KEY) return 'openai';
  if (want === 'anthropic' && process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (process.env.OPENAI_API_KEY) return 'openai';
  return null;
}
export function hasKey() {
  return provider() !== null;
}
// OpenAI models you can pick in the panel. Measured on the demo day, real summary prompt (88-min block, 2026-11-17):
//   gpt-5.4-nano, reasoning "low":  1.2 s, $0.000076, good bullets.
//   gpt-6-luna,   reasoning "none": 2.2 s, $0.000069, a little better wording. (Default reasoning: ~3.8 s.)
//   gpt-5-nano was tried and dropped: "minimal" listed apps instead of work, "low" took 5.9 s.
// Prices are dollars per million tokens, from third-party price lists (Oct 2026). Check openai.com/api/pricing.
export const OPENAI_MODELS = {
  'gpt-5.4-nano': { label: 'Nano', note: 'Smallest and fastest', effort: 'low', price: { in: 0.2, out: 1.25 } },
  'gpt-6-luna': { label: 'Luna', note: 'Bigger, a bit slower', effort: 'none', price: { in: 0.1, out: 0.5 } },
};
const DEFAULT_OPENAI = 'gpt-5.4-nano';
let chosenOpenAi = null;
export function setModel(id) {
  if (OPENAI_MODELS[id]) chosenOpenAi = id;
}
export function modelOptions() {
  if (provider() !== 'openai') return [];
  return Object.entries(OPENAI_MODELS).map(([id, m]) => ({ id, label: m.label, note: m.note }));
}

export function modelId() {
  if (provider() === 'openai') return chosenOpenAi || process.env.MONK_OPENAI_MODEL || DEFAULT_OPENAI;
  return process.env.MONK_MODEL || 'claude-haiku-5-5';
}

// Price per million tokens. Claude Haiku 5.5: $0.10 in, $0.50 out.
// OpenAI: from OPENAI_MODELS, or MONK_OPENAI_PRICE_IN / _OUT for any other model.
function price() {
  if (provider() === 'openai') {
    const p = OPENAI_MODELS[modelId()]?.price || { in: 0.1, out: 0.5 };
    return {
      in: Number(process.env.MONK_OPENAI_PRICE_IN || p.in) / 1e6,
      out: Number(process.env.MONK_OPENAI_PRICE_OUT || p.out) / 1e6,
    };
  }
  return { in: 0.1 / 1e6, out: 0.5 / 1e6 };
}
const costOf = (u) => {
  const p = price();
  return (u?.input_tokens || 0) * p.in + (u?.output_tokens || 0) * p.out;
};

let client = null;
let oaClient = null;
// After a key is added or removed in Preferences, the next call builds a fresh client with it.
export function resetClients() {
  client = null;
  oaClient = null;
}

// Checks a key with a free call (listing models costs nothing). Returns null when it works, else a reason.
export async function checkKey(which, key) {
  try {
    if (which === 'openai') {
      const c = new OpenAI({ apiKey: key });
      await c.models.list();
    } else {
      const c = new Anthropic({ apiKey: key });
      await c.models.list({ limit: 1 });
    }
    return null;
  } catch (err) {
    const status = err?.status;
    if (status === 401 || status === 403) return 'This key was refused. Check that you copied all of it.';
    if (status === 429) return 'The key works, but the account has no credit or hit a limit. Add billing on the provider site.';
    return `Could not check the key: ${(err?.message || String(err)).slice(0, 140)}`;
  }
}
function api() {
  if (!client) client = new Anthropic(); // reads ANTHROPIC_API_KEY from the environment
  return client;
}
function oa() {
  if (!oaClient) oaClient = new OpenAI(); // reads OPENAI_API_KEY from the environment
  return oaClient;
}
// Speed knob for OpenAI reasoning models. A log summary needs no long thinking.
const oaEffort = () => {
  const e = process.env.MONK_OPENAI_EFFORT || OPENAI_MODELS[modelId()]?.effort;
  return e ? { reasoning_effort: e } : {};
};

const SUMMARY_SYSTEM = `You read a log of the windows a person had in front of them on their computer during one stretch of time, and you tell them in plain words what they actually did.

Write exactly this, nothing else:
Line 1: one short sentence (max 20 words) that says what the stretch was mostly about.
Then 3 to 5 lines, each in the form "- N min — what they did", biggest first.
Last line: "Name: " and a 2 to 6 word name for the stretch, like a task title (for example "Name: Timeline design in Figma"). No period.

Rules:
- Group by real activity, not by app. "Building the tracker's database layer in VS Code and the terminal" beats "Used Code".
- Minutes come from the log. Never invent time. The bullets may add up to less than the total, never more.
- Name distractions plainly with their minutes (for example "- 12 min — YouTube videos"), even short ones.
- If the log has no window titles, describe by app and category only. Do not guess content.
- No markdown other than the leading "- ". No preamble, nothing after the Name line.`;

function clock(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// events: the notes inside the selection. onText(fullTextSoFar) is called as the answer streams.
export async function summarize({ events, sendTitles, from, to }, onText, db) {
  const lines = compactLines(events, { sendTitles });
  const logText = linesToText(lines);
  const totalMin = Math.round(events.reduce((s, e) => s + (e.endedAt - e.startedAt), 0) / 60000);
  const user = `Time: ${clock(from)}–${clock(to)} (${totalMin} min tracked).\nLog, one line per stretch (start | minutes | app${sendTitles ? ' | window title | domain' : ''} | category):\n${logText}`;

  // Never pay twice: the cache key is a hash of exactly what we would send.
  const key = crypto.createHash('sha1').update(`${modelId()}\n${SUMMARY_SYSTEM}\n${user}`).digest('hex');
  const hit = db.getSummary(key);
  if (hit) {
    onText(hit.text);
    return { text: hit.text, cached: true, costUsd: 0, model: hit.model, lines: lines.length };
  }

  if (!hasKey()) {
    const text = localSummaryText(events, { sendTitles });
    onText(text);
    return { text, cached: false, costUsd: 0, model: 'offline', lines: lines.length, noKey: true };
  }

  const started = Date.now();
  if (provider() === 'openai') {
    const stream = await oa().chat.completions.create({
      model: modelId(),
      max_completion_tokens: 1000,
      ...oaEffort(),
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        { role: 'system', content: SUMMARY_SYSTEM },
        { role: 'user', content: user },
      ],
    });
    let text = '';
    let usage = null;
    let model = modelId();
    for await (const chunk of stream) {
      if (chunk.model) model = chunk.model;
      if (chunk.usage) usage = chunk.usage;
      const delta = chunk.choices?.[0]?.delta;
      if (delta?.refusal) throw new Error('The model declined to summarize this stretch. Try turning off "Send titles to AI".');
      if (delta?.content) {
        text += delta.content;
        onText(text);
      }
    }
    text = text.trim();
    const u = { input_tokens: usage?.prompt_tokens || 0, output_tokens: usage?.completion_tokens || 0 };
    const costUsd = costOf(u);
    const ms = Date.now() - started;
    db.putSummary(key, { text, model, inputTokens: u.input_tokens, outputTokens: u.output_tokens, costUsd });
    db.logCall({ kind: 'summary', model, inputTokens: u.input_tokens, outputTokens: u.output_tokens, costUsd, ms });
    return { text, cached: false, costUsd, model, lines: lines.length, ms };
  }

  const stream = api().messages.stream({
    model: modelId(),
    max_tokens: 1000,
    // Speed first: no thinking, low effort. A summary of a log does not need deep reasoning.
    thinking: { type: 'disabled' },
    output_config: { effort: 'low' },
    system: SUMMARY_SYSTEM,
    messages: [{ role: 'user', content: user }],
  });

  let text = '';
  stream.on('text', (delta) => {
    text += delta;
    onText(text);
  });
  const msg = await stream.finalMessage();

  if (msg.stop_reason === 'refusal') {
    throw new Error('The model declined to summarize this stretch. Try turning off "Send titles to AI".');
  }
  text = text.trim();
  const costUsd = costOf(msg.usage);
  db.putSummary(key, { text, model: msg.model, inputTokens: msg.usage.input_tokens, outputTokens: msg.usage.output_tokens, costUsd });
  db.logCall({ kind: 'summary', model: msg.model, inputTokens: msg.usage.input_tokens, outputTokens: msg.usage.output_tokens, costUsd, ms: Date.now() - started });
  return { text, cached: false, costUsd, model: msg.model, lines: lines.length, ms: Date.now() - started };
}

const RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['results'],
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'category'],
        properties: {
          key: { type: 'string' },
          category: { type: 'string', enum: CATEGORY_ORDER },
        },
      },
    },
  },
};

const CATEGORY_HELP = CATEGORY_ORDER.map((k) => `${k}: ${CATEGORIES[k].label}`).join('\n');

// items: [{ key: "domain:x.com" | "app:Figma", appName, domain, title? }]
// Returns [{ key, category }]. One call for the whole batch.
export async function categorizeUnknown(items, db) {
  if (!items.length || !hasKey()) return [];
  const started = Date.now();
  const list = items
    .map((it, i) => `${i + 1}. key=${it.key} | app=${it.appName}${it.domain ? ` | domain=${it.domain}` : ''}${it.title ? ` | example title=${it.title.slice(0, 80)}` : ''}`)
    .join('\n');

  const system = `You sort apps and websites into time-tracking categories for a solo builder and YouTube creator.\nCategories (key: meaning):\n${CATEGORY_HELP}\nUse "miscellaneous" only when nothing fits. Answer for every key you are given, using the key exactly as written.`;
  const asked = new Set(items.map((i) => i.key));

  if (provider() === 'openai') {
    const res = await oa().chat.completions.create({
      model: modelId(),
      max_completion_tokens: 2000,
      ...oaEffort(),
      response_format: { type: 'json_schema', json_schema: { name: 'categories', strict: true, schema: RESULT_SCHEMA } },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: `Sort these:\n${list}` },
      ],
    });
    const m = res.choices?.[0]?.message;
    if (!m || m.refusal) return [];
    let parsed;
    try {
      parsed = JSON.parse(m.content || '{}');
    } catch {
      return [];
    }
    const u = { input_tokens: res.usage?.prompt_tokens || 0, output_tokens: res.usage?.completion_tokens || 0 };
    db.logCall({ kind: 'categorize', model: res.model, inputTokens: u.input_tokens, outputTokens: u.output_tokens, costUsd: costOf(u), ms: Date.now() - started });
    return (parsed.results || []).filter((r) => asked.has(r.key) && CATEGORIES[r.category]);
  }

  const res = await api().messages.create({
    model: modelId(),
    max_tokens: 2000,
    thinking: { type: 'disabled' },
    output_config: {
      effort: 'low',
      format: {
        type: 'json_schema',
        schema: RESULT_SCHEMA,
      },
    },
    system,
    messages: [{ role: 'user', content: `Sort these:\n${list}` }],
  });

  if (res.stop_reason === 'refusal') return [];
  const block = res.content.find((b) => b.type === 'text');
  let parsed;
  try {
    parsed = JSON.parse(block?.text || '{}');
  } catch {
    return [];
  }
  const costUsd = costOf(res.usage);
  db.logCall({ kind: 'categorize', model: res.model, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens, costUsd, ms: Date.now() - started });
  return (parsed.results || []).filter((r) => asked.has(r.key) && CATEGORIES[r.category]);
}

// ---------- 3. The daily report ----------
// A slightly stronger model than the summaries, still cheap:
//   OpenAI: gpt-6-luna with reasoning "low" ($0.10 in / $0.50 out per million tokens, third-party price lists).
//   Claude: Haiku 5.5 with medium effort.
// Override with MONK_REPORT_MODEL. One call per report, about 2k tokens in, 600 out.
const REPORT_PRICES = { 'gpt-6-luna': { in: 0.1, out: 0.5 }, 'gpt-5.4-nano': { in: 0.2, out: 1.25 }, 'claude-haiku-5-5': { in: 0.1, out: 0.5 } };
export function reportModel() {
  if (process.env.MONK_REPORT_MODEL) return process.env.MONK_REPORT_MODEL;
  return provider() === 'openai' ? 'gpt-6-luna' : 'claude-haiku-5-5';
}
const reportCost = (model, inTok, outTok) => {
  const p = REPORT_PRICES[model] || REPORT_PRICES[Object.keys(REPORT_PRICES).find((k) => model.startsWith(k))] || { in: 0.1, out: 0.5 };
  return (inTok * p.in + outTok * p.out) / 1e6;
};

const REPORT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['headline', 'score', 'summary', 'focus', 'distractions', 'wins', 'improve', 'tomorrow'],
  properties: {
    headline: { type: 'string', description: 'One short line, max 12 words, the honest story of the day.' },
    score: { type: 'integer', description: 'Focus score 0–100 for the day.' },
    summary: { type: 'string', description: '2 or 3 plain sentences: what the day was about.' },
    focus: { type: 'string', description: '1 or 2 sentences on the focus sessions and deep work.' },
    distractions: { type: 'string', description: '1 or 2 sentences: what pulled them away, when, how long. Kind, not preachy.' },
    wins: { type: 'array', items: { type: 'string' }, description: '1 to 3 things that went well, each one short line.' },
    improve: { type: 'array', items: { type: 'string' }, description: '2 or 3 concrete things to do better, each one short line, tied to what happened today.' },
    tomorrow: { type: 'string', description: 'One short, specific suggestion for tomorrow.' },
  },
};

const REPORT_SYSTEM = `You write a short, honest end-of-day report for one person, from their time tracker.
You get the day's numbers, focus sessions, distractions and a timeline of blocks.
Rules:
- Use only the numbers you are given. Never invent minutes or events.
- Plain, warm, direct words. Speak to them as "you". No hype, no lecture, no emoji.
- Be specific: name the real work, the real times and the real sites.
- Score: 80+ = mostly deep work with few distractions; 50–79 = mixed; under 50 = mostly distracted or scattered. Breaks are healthy, never a minus.
- "improve" items must be things they can actually do tomorrow (for example "Start a 45 min focus before opening Slack").`;

export async function dailyReport({ text }, db) {
  if (!hasKey()) throw new Error('Add an API key to .env to make daily reports.');
  const model = reportModel();
  const started = Date.now();
  let parsed, inTok = 0, outTok = 0, usedModel = model;

  if (provider() === 'openai') {
    const res = await oa().chat.completions.create({
      model,
      max_completion_tokens: 4000,
      ...(model.startsWith('gpt-6') || model.startsWith('gpt-5') ? { reasoning_effort: 'low' } : {}),
      response_format: { type: 'json_schema', json_schema: { name: 'daily_report', strict: true, schema: REPORT_SCHEMA } },
      messages: [
        { role: 'system', content: REPORT_SYSTEM },
        { role: 'user', content: text },
      ],
    });
    const m = res.choices?.[0]?.message;
    if (!m || m.refusal) throw new Error('The model declined to write this report.');
    parsed = JSON.parse(m.content || '{}');
    inTok = res.usage?.prompt_tokens || 0;
    outTok = res.usage?.completion_tokens || 0;
    usedModel = res.model;
  } else {
    const res = await api().messages.create({
      model,
      max_tokens: 4000,
      thinking: { type: 'disabled' },
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: REPORT_SCHEMA } },
      system: REPORT_SYSTEM,
      messages: [{ role: 'user', content: text }],
    });
    if (res.stop_reason === 'refusal') throw new Error('The model declined to write this report.');
    parsed = JSON.parse(res.content.find((b) => b.type === 'text')?.text || '{}');
    inTok = res.usage.input_tokens;
    outTok = res.usage.output_tokens;
    usedModel = res.model;
  }

  const costUsd = reportCost(usedModel, inTok, outTok);
  const ms = Date.now() - started;
  db.logCall({ kind: 'report', model: usedModel, inputTokens: inTok, outputTokens: outTok, costUsd, ms });
  parsed.score = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
  return { report: parsed, model: usedModel, costUsd, ms };
}
