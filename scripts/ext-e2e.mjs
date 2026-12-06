// End-to-end test of the Monk shield extension in real Chrome, safely:
// - a new throw-away Chrome profile in the temp folder (deleted at the end), headless
// - every host name maps to a local test server (--host-resolver-rules), so no page leaves the PC
// - the extension loads through the DevTools pipe (Extensions.loadUnpacked), not into Tim's Chrome
// - the lock state is pushed through the dev hook (unpacked copies only), not a native host
// Run: node scripts/ext-e2e.mjs        (set CHROME=path to use another chrome.exe)
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const realExt = path.join(root, 'extension');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// test copy with the dev.flag test door (the real folder never has it)
const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'monk-ext-'));
fs.cpSync(realExt, extDir, { recursive: true });
fs.writeFileSync(path.join(extDir, 'dev.flag'), 'test copy');
// The test copy has the same id as the real shield. On a PC where Monk is installed, it would reach the real
// guard through the native host, and the guard would push the real state over the test state.
// So the copy gets no nativeMessaging permission: it runs as "no guard".
{
  const mf = path.join(extDir, 'manifest.json');
  const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
  m.permissions = m.permissions.filter((p) => p !== 'nativeMessaging');
  fs.writeFileSync(mf, JSON.stringify(m, null, 2));
}

// ---------- local test sites (all synthetic) ----------
const PAGES = {
  'hot.test': ['Free porn videos XXX', '<p>xxx porn sex videos, free porn, nsfw</p>'],
  'news.test': ['Daily news', '<p>Weather, roads and local news.</p>'],
  'videos.test': ['Videos', '<p>Watch videos all day.</p>'],
};
const server = http.createServer((req, res) => {
  const host = String(req.headers.host || '').split(':')[0];
  let [title, body] = PAGES[host] || ['Monk test page', '<p>Plain test page.</p>'];
  if (req.url.startsWith('/football')) [title, body] = ['Football results', '<p>Football scores.</p>'];
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><title>${title}</title><body>${body}</body>`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;

// ---------- Chrome over the DevTools pipe ----------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'monk-e2e-'));
const chrome = spawn(CHROME, [
  `--user-data-dir=${profile}`, '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
  '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-background-networking',
  '--disable-component-update', '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,OptimizationHints',
  `--host-resolver-rules=MAP * 127.0.0.1:${PORT}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
const toChrome = chrome.stdio[3];
const fromChrome = chrome.stdio[4];
let seq = 0;
const waiting = new Map();
let buf = '';
fromChrome.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let i;
  while ((i = buf.indexOf('\0')) >= 0) {
    const msg = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    if (msg.id && waiting.has(msg.id)) {
      const { ok, fail } = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) fail(new Error(`${msg.error.message} ${msg.error.data || ''}`));
      else ok(msg.result);
    }
  }
});
function cdp(method, params = {}, sessionId) {
  const id = ++seq;
  toChrome.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  return new Promise((ok, fail) => {
    waiting.set(id, { ok, fail });
    setTimeout(() => { if (waiting.delete(id)) fail(new Error(`timeout: ${method}`)); }, 20000);
  });
}

const results = [];
function check(name, pass, info = '') {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
}

let swSession;
async function sw(expr) {
  const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, swSession);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'sw eval failed');
  return r.result.value;
}
async function urlOf(targetId) { return (await cdp('Target.getTargetInfo', { targetId })).targetInfo.url; }
async function visit(url, wait = 1800) {
  const { targetId } = await cdp('Target.createTarget', { url });
  await sleep(wait);
  const now = await urlOf(targetId);
  return { targetId, now };
}

try {
  const { id: extId } = await cdp('Extensions.loadUnpacked', { path: extDir });
  check('extension loads with the fixed id', extId === fs.readFileSync(path.join(realExt, 'EXTENSION_ID.txt'), 'utf8').trim(), extId);
  check('real shield folder has no test door', !fs.existsSync(path.join(realExt, 'dev.flag')));
  const base = `chrome-extension://${extId}/blocked.html`;

  // find the background worker and wait for the dev hook
  let swTarget;
  for (let i = 0; i < 40 && !swTarget; i++) {
    const { targetInfos } = await cdp('Target.getTargets');
    swTarget = targetInfos.find((t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${extId}/`));
    if (!swTarget) await sleep(250);
  }
  ({ sessionId: swSession } = await cdp('Target.attachToTarget', { targetId: swTarget.targetId, flatten: true }));
  let hook = false;
  for (let i = 0; i < 40 && !hook; i++) { hook = await sw('!!globalThis.__monkDev'); if (!hook) await sleep(250); }
  check('dev hook is there (unpacked copy only)', hook);
  check('porn list is on', (await sw('chrome.declarativeNetRequest.getEnabledRulesets()')).includes('porn_seed'));

  // 1. porn shield
  let v = await visit('http://xvideos.com/');
  check('listed porn site is blocked', v.now.startsWith(`${base}?why=porn`), v.now);
  v = await visit('http://hot.test/', 3200);
  check('unlisted porn page is caught by its words', v.now.startsWith(`${base}?why=porn&d=hot.test`), v.now);
  v = await visit('http://news.test/', 3200);
  check('normal page stays open', v.now === 'http://news.test/', v.now);

  // 2. focus lock
  const openTab = (await cdp('Target.createTarget', { url: 'http://videos.test/' })).targetId;
  await sleep(1500);
  const end = await sw(`Date.now() + 30*60000`);
  await sw(`__monkDev.setState({ lock: { id: 'L1', title: 'Edit video', endsAt: ${end}, sites: ['videos.test'], topics: ['football'] }, allow: [], serverNow: Date.now() }).then(() => true)`);
  await sleep(1500);
  check('a tab that was already open gets blocked when the lock starts', (await urlOf(openTab)).startsWith(`${base}?why=focus&d=videos.test`));
  v = await visit('http://videos.test/watch');
  check('focus site is blocked', v.now.startsWith(`${base}?why=focus&d=videos.test`), v.now);
  v = await visit('http://news.test/football');
  check('focus topic is blocked', v.now.startsWith(`${base}?why=focus&d=football`), v.now);
  const { sessionId: pageSession } = await cdp('Target.attachToTarget', { targetId: v.targetId, flatten: true });
  await sleep(500);
  const head = (await cdp('Runtime.evaluate', { expression: `document.getElementById('head').textContent + ' | ' + document.getElementById('line').textContent`, returnByValue: true }, pageSession)).result.value;
  check('blocked page names the lock', /Not now\..*Edit video/.test(head), head);
  v = await visit('http://news.test/');
  check('other sites stay open during the lock', v.now === 'http://news.test/', v.now);

  // 3. the extension refuses to shorten the same lock
  await sw(`__monkDev.setState({ lock: { id: 'L1', title: 'Edit video', endsAt: Date.now() + 60000, sites: ['videos.test'], topics: [] }, allow: [], serverNow: Date.now() }).then(() => true)`);
  check('a lock only grows, also in the extension', (await sw('__monkDev.getState().lock.endsAt')) === end);

  // 3b. your own site entry can be a part of a site (like youtube.com/shorts)
  await sw(`__monkDev.setState({ lock: { id: 'L3', title: 'Parts', endsAt: Date.now() + 30*60000, sites: ['videos.test/football'], topics: [] }, allow: [], serverNow: Date.now() }).then(() => true)`);
  await sleep(500);
  v = await visit('http://videos.test/football/today');
  check('a part of a site is blocked', v.now.startsWith(`${base}?why=focus&d=videos.test%2Ffootball`), v.now);
  v = await visit('http://videos.test/cooking', 3200);
  check('the rest of that site stays open', v.now === 'http://videos.test/cooking', v.now);

  // 4. lock end (a new short lock, ends in 3 s)
  await sw(`__monkDev.setState({ lock: { id: 'L2', title: 'Short', endsAt: Date.now() + 3000, sites: ['videos.test'], topics: [] }, allow: [], serverNow: Date.now() }).then(() => true)`);
  await sleep(5000);
  v = await visit('http://videos.test/');
  check('site opens again after the lock ends', v.now === 'http://videos.test/', v.now);
  check('focus rules are gone after the end', (await sw('__monkDev.getRules().then((r) => r.length)')) === 0);

  // 5. partner-approved allow beats the porn list
  await sw(`__monkDev.setState({ lock: null, allow: ['xvideos.com'], serverNow: Date.now() }).then(() => true)`);
  v = await visit('http://xvideos.com/');
  check('allowed site opens (partner said yes)', v.now === 'http://xvideos.com/', v.now);
  await sw(`__monkDev.setState({ lock: null, allow: [], serverNow: Date.now() }).then(() => true)`);
  v = await visit('http://xvideos.com/');
  check('blocked again when the allow is gone', v.now.startsWith(`${base}?why=porn`), v.now);

  // 6. someone turns the porn list off (DevTools); the shield puts it back
  await sw(`chrome.declarativeNetRequest.updateEnabledRulesets({ disableRulesetIds: ['porn_seed'] }).then(() => true)`);
  check('porn list can be turned off by hand...', !(await sw('chrome.declarativeNetRequest.getEnabledRulesets()')).includes('porn_seed'));
  await sw('__monkDev.enforce().then(() => true)');
  check('...and the shield turns it back on', (await sw('chrome.declarativeNetRequest.getEnabledRulesets()')).includes('porn_seed'));

  // 7. heartbeat: no guard here, so the worker must not crash
  check('worker still alive with no guard', await sw('typeof __monkDev.counts === "function"'));
} catch (err) {
  check('test run', false, err.message);
} finally {
  await cdp('Browser.close').catch(() => {});
  await sleep(800);
  chrome.kill();
  server.close();
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  fs.rmSync(extDir, { recursive: true, force: true });
}
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
