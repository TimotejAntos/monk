// Full safe-mode test: the real Monk app -> the guard (dry run) -> the MOCK lock server -> the "partner's inbox".
// Safe: the server is a mock on 127.0.0.1 with throw-away keys, mail stays in memory, the guard closes nothing
// (dry run), no registry or service is touched. It clicks through the real Lock screen like Tim would.
// Run: node scripts/safe-e2e.mjs [screenshot-folder]
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMock } from '../server/mock-app.mjs';
import { registerDevice } from '../guard/server-client.mjs';
import { runGuard } from '../guard/guard.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv[2] || null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, pass, info = '') => { results.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); };

// 1. mock server with throw-away keys
const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const b64 = (x) => Buffer.from(x).toString('base64');
const cfg = {
  signingKey: b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
  publicKey: b64(await crypto.subtle.exportKey('raw', pair.publicKey)),
  pepper: 'e2e', enrollToken: 'e2e-enroll', cronSecret: 'e2e-cron', partnerEmail: 'partner@example.test',
};
const mock = await startMock({ cfg });
const device = await registerDevice(mock.url, cfg.enrollToken);

// 2. guard in dry run on its own pipe (reads the process list, closes nothing; no registry rules)
const pipe = `\\\\.\\pipe\\monk-e2e-${process.pid}`;
const guard = await runGuard({ serverUrl: mock.url, ...device, publicKey: cfg.publicKey, pipe, mode: 'dry-run' }, { log: () => {} });

// 3. the real app, pointed at that pipe, with the debug port
const app = spawn(process.execPath, [path.join(root, 'scripts', 'app.mjs'), '--debug'], {
  cwd: root, env: { ...process.env, MONK_GUARD_PIPE: pipe }, stdio: 'ignore',
});

let ws, n = 0;
const waiting = new Map();
async function connectPage() {
  for (let i = 0; i < 120; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9334/json')).json();
      const page = list.find((t) => t.type === 'page' && /localhost:5810|index\.html/.test(t.url) && !new URL(t.url).hash);
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
        ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); } };
        return true;
      }
    } catch { /* not up yet */ }
    await sleep(500);
  }
  return false;
}
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
async function js(expr) {
  const r = await send('Runtime.evaluate', { expression: HELPERS + ';' + expr, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value;
}
const HELPERS = `
  window.__t = {
    btn: (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(text)),
    click: (text) => { const b = window.__t.btn(text); if (!b) return 'no button: ' + text; b.click(); return 'ok'; },
    type: (sel, v) => { const el = document.querySelector(sel); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; },
    text: (sel) => document.querySelector(sel)?.textContent || '',
  };
  'ready'`;
const until = async (expr, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(expr)) return true; await sleep(250); } return false; };
async function shot(name) {
  if (!shots) return;
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(shots, { recursive: true });
  fs.writeFileSync(path.join(shots, name), Buffer.from(r.result.data, 'base64'));
}
const partnerCode = () => /Unlock code: ([0-9A-Z]{4}-[0-9A-Z]{4})/.exec(mock.mails.filter((m) => /started a focus lock/.test(m.subject)).at(-1).text)[1];

try {
  check('app window is up', await connectPage());
  check('Lock screen is LIVE (talks to the guard)', await until(`document.querySelector('.lk-dev')?.textContent.includes('Live')`, 20000), await js(`document.querySelector('.lk-dev')?.textContent`));
  check('walls come from the guard', await until(`document.querySelector('.lk-wall.is-off') !== null`), 'DNS and rules are Down in dev, as they should be');

  // start
  const typed = await js(`__t.type('.lk-side > .lk-input', 'Write the Monk script')`);
  const clicked = await js(`__t.click('Lock in for')`);
  check('start a lock from the screen', await until(`document.querySelector('.ov-title').textContent.startsWith('Locked in until')`),
    `${typed}/${clicked} ${await js(`__t.text('.lk-msg')`)}`);
  check('partner got the start mail with the code', mock.mails.some((m) => /started a focus lock/.test(m.subject) && /Unlock code:/.test(m.text)));
  check('the code is NOT on the screen', !(await js(`document.body.innerText.includes(${JSON.stringify(partnerCode())})`)));
  await shot('live-running.png');

  // make it longer
  await js(`__t.click('+30m')`);
  await js(`__t.click('Make it longer')`);
  check('make it longer (+30 min)', await until(`document.querySelector('.lk-meta')?.textContent.includes('30 min added')`));

  // wrong code, then the real one
  await js(`__t.click('I have a code')`);
  await js(`__t.type('.lk-code', 'AAAA-AAAA')`);
  await js(`__t.click('Unlock')`);
  check('wrong code is refused', await until(`(document.querySelector('.lk-msg')?.textContent || '').includes('Wrong code')`), await js(`__t.text('.lk-msg')`));
  await shot('live-wrong-code.png');
  await js(`__t.type('.lk-code', ${JSON.stringify(partnerCode())})`);
  await js(`__t.click('Unlock')`);
  check('partner code unlocks', await until(`document.querySelector('.ov-title').textContent.startsWith('Nothing locked')`));
  check('partner told the code was used', mock.mails.some((m) => /used your code/.test(m.subject)));

  // soft end on a new lock
  await js(`__t.click('Lock in for')`);
  await until(`document.querySelector('.ov-title').textContent.startsWith('Locked in until')`);
  await js(`__t.click('End early')`);
  check('soft end: 2-minute wait starts', await until(`!!document.querySelector('.lk-wait')`));
  await js(`__t.type('.lk-type .lk-input', 'I choose to stop early, and my partner will know.')`);
  check('soft end: button stays off during the wait', await js(`__t.btn('End and tell my partner').disabled`));
  mock.advance(125_000); // the server clock moves 2 min (dev only), so the test needs no real wait
  check('soft end: button turns on after the wait (server time)', await until(`!__t.btn('End and tell my partner').disabled`, 25000));
  await js(`__t.click('End and tell my partner')`);
  check('soft end ends the lock', await until(`document.querySelector('.ov-title').textContent.startsWith('Nothing locked')`));
  check('partner told about the early end', mock.mails.some((m) => /ended a focus lock early/.test(m.subject)));
  check('log shows the events', await until(`document.querySelectorAll('.lk-log-row').length >= 5`), `${await js(`document.querySelectorAll('.lk-log-row').length`)} rows`);
  await shot('live-after.png');
  check('guard closed nothing (dry run)', guard.guard.status().mode === 'dry-run');
} catch (err) {
  check('test run', false, err.stack);
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  await new Promise((r) => execFile('taskkill.exe', ['/PID', String(app.pid), '/T', '/F'], () => r()));
  await guard.stop();
  await mock.close();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
