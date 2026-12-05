// Monk guard: runs the checks every 5 s and answers the app and the shield (native host).
//
// DEV:  node guard/guard.mjs --enroll            register with the MOCK server -> .dev/guard.json (dry run, test key)
//       node guard/guard.mjs --console           run it, log to the console
// LIVE: the installer runs it as SYSTEM:  node guard\guard.mjs --config C:\ProgramData\Monk\guard.json
//       (enforce mode, real browser rules in HKLM, family DNS, 127.0.0.1:5812)
// Escape hatch: while the escape key file named in the config holds the right secret, the guard closes nothing.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createGuard, TICK_MS } from './core.mjs';
import { createServerClient, registerDevice } from './server-client.mjs';
import { servePipe, PIPE_DEV } from './pipe.mjs';
import { listProcesses, processDetails, killPid } from './procs.mjs';
import { expectedPolicies, checkPolicies, repairPolicies, TEST_ROOT } from './policy.mjs';
import { checkDns, repairDns } from './dns.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const devDir = path.join(root, '.dev');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function devEscapeCheck(config) {
  return () => {
    if (!config.devEscapeHash || !config.devEscapeFile) return false;
    try { return sha(fs.readFileSync(config.devEscapeFile, 'utf8').trim()) === config.devEscapeHash; } catch { return false; }
  };
}

// The DNS check runs PowerShell, so it runs every 30 s, not every tick.
function cachedDns() {
  let last = { ok: false, bad: [] }, at = -Infinity;
  return async () => {
    if (performance.now() - at > 30000) { at = performance.now(); last = await checkDns().catch(() => last); }
    return last;
  };
}

/**
 * config: { serverUrl, deviceId, secret, publicKey, pipe, mode, extensionId?, dohTemplate?, policyRoot?, allowLivePolicies?,
 *           manageDns?, stateFile?, devEscapeFile?, devEscapeHash? }
 * opts: { procs?, policy?, walls?, log?, tickMs? } (tests pass fakes)
 */
export async function runGuard(config, opts = {}) {
  const log = opts.log || (() => {});
  const client = config.serverUrl ? await createServerClient(config) : null;
  let initialState = null;
  if (config.stateFile && fs.existsSync(config.stateFile)) {
    try { initialState = JSON.parse(fs.readFileSync(config.stateFile, 'utf8')); } catch { /* ignore */ }
  }
  let policy = opts.policy ?? null;
  if (policy === null && config.extensionId) {
    const root_ = config.policyRoot || TEST_ROOT;
    const expected = expectedPolicies({ extensionId: config.extensionId, dohTemplate: config.dohTemplate });
    policy = {
      check: () => checkPolicies(root_, expected),
      repair: () => repairPolicies(root_, expected, { allowLive: config.allowLivePolicies === true }),
    };
  }
  const walls = opts.walls || { dns: cachedDns(), ...(config.manageDns ? { repairDns } : {}) };
  const guard = createGuard({
    mode: config.mode || 'dry-run',
    devEscape: devEscapeCheck(config),
    client,
    procs: opts.procs || { list: listProcesses, details: processDetails, kill: killPid },
    policy,
    walls,
    clock: { now: () => Date.now(), mono: () => performance.now() },
    log,
    initialState,
    saveState: (s) => { if (config.stateFile) fs.writeFileSync(config.stateFile, JSON.stringify(s)); },
  });

  const pushState = () => pipe.broadcast('host', { type: 'state', state: guard.publicState() });
  const SERVER_OPS = {
    start: (a) => ['POST', '/focus/start', { title: a.title, minutes: a.minutes, sites: a.sites, topics: a.topics, apps: a.apps }],
    extend: (a) => ['POST', '/focus/extend', { minutes: a.minutes }],
    softBegin: () => ['POST', '/focus/soft/begin'],
    softCancel: () => ['POST', '/focus/soft/cancel'],
    softEnd: (a) => ['POST', '/focus/soft/end', { sentence: a.sentence }],
    unlock: (a) => ['POST', '/unlock', { code: a.code }],
    allow: (a) => ['POST', '/allow/request', { domain: a.domain }],
  };

  const pipe = await servePipe(config.pipe || PIPE_DEV, async (msg, conn) => {
    if (msg.type === 'hello' && conn.role === 'host') conn.send({ type: 'state', state: guard.publicState() });
    else if (msg.type === 'hb') {
      guard.heartbeat(msg);
      conn.send({ type: 'state', state: guard.publicState() });
    } else if (msg.type === 'allow-request') {
      if (client) await client.call('POST', '/allow/request', { domain: msg.domain }).catch(() => {});
    } else if (msg.type === 'req') {
      const reply = (r) => conn.send({ type: 'res', id: msg.id, ...r });
      if (msg.op === 'status') return reply({ ok: true, status: guard.status() });
      const make = SERVER_OPS[msg.op];
      if (!make) return reply({ ok: false, error: 'Unknown request' });
      if (!client) return reply({ ok: false, error: 'No lock server set up' });
      try {
        const [method, p, body] = make(msg.args || {});
        const r = await client.call(method, p, body);
        if (r.state) { guard.setState(r.state); pushState(); }
        reply({ ok: r.ok, code: r.status, error: r.error, status: guard.status() });
      } catch (err) {
        reply({ ok: false, error: `Lock server not reachable: ${err.message}` });
      }
    }
  });

  guard.onState(() => pushState());
  await guard.sync(true);
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await guard.tick(); } catch (err) { log(`[error] ${err.message}`); } finally { busy = false; }
  }, opts.tickMs || TICK_MS);

  return {
    guard,
    pipe,
    stop: async () => { clearInterval(timer); await pipe.close(); },
  };
}

// ---------------- CLI ----------------
async function cli() {
  const args = process.argv.slice(2);
  const has = (f) => args.includes(f);
  const val = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
  const cfgFile = val('--config', path.join(devDir, 'guard.json'));

  if (has('--enroll')) {
    // dev: mock server and .dev/server.json
    const server = JSON.parse(fs.readFileSync(path.join(devDir, 'server.json'), 'utf8'));
    const serverUrl = val('--server', 'http://127.0.0.1:5811');
    const { deviceId, secret } = await registerDevice(serverUrl, server.enrollToken);
    const escapeFile = path.join(devDir, 'dev-escape.key');
    const escape = crypto.randomBytes(24).toString('hex');
    fs.writeFileSync(escapeFile, escape);
    const cfg = {
      note: 'DEV guard config. Mock server, dry-run, TEST registry key.',
      serverUrl, deviceId, secret, publicKey: server.publicKey,
      pipe: PIPE_DEV, mode: 'dry-run',
      extensionId: val('--extension', null), policyRoot: TEST_ROOT,
      stateFile: path.join(devDir, 'guard-state.json'),
      devEscapeFile: escapeFile, devEscapeHash: sha(escape),
    };
    fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
    console.log(`[guard] enrolled device ${deviceId} with ${serverUrl}. Config: ${path.relative(root, cfgFile)}`);
    return;
  }

  if (!fs.existsSync(cfgFile)) {
    console.error('[guard] no config. Dev: start the mock server, then run: node guard/guard.mjs --enroll');
    process.exit(1);
  }
  const config = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  if (has('--enforce')) config.mode = 'enforce';
  if (has('--dry-run')) config.mode = 'dry-run';
  if (String(config.policyRoot || '').toUpperCase().startsWith('HKLM') && config.allowLivePolicies !== true) {
    console.error('[guard] refused: HKLM browser rules need allowLivePolicies in the config (the installer sets it).');
    process.exit(1);
  }
  const logFile = config.logFile || path.join(devDir, 'guard.log');
  const log = (line) => {
    const text = `${new Date().toISOString()} ${line}`;
    try {
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5e6) fs.renameSync(logFile, logFile + '.old');
      fs.appendFileSync(logFile, text + '\n');
    } catch { /* never stop the guard for a log line */ }
    if (has('--console')) console.log(text);
  };
  const g = await runGuard(config, { log });
  const st = g.guard.status();
  log(`[start] Monk guard on ${config.pipe}. Mode: ${st.mode}${st.devEscape ? ' (escape key present)' : ''}. Server: ${st.online ? 'online' : 'offline'}.`);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => g.stop().then(() => process.exit(0)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) cli();
