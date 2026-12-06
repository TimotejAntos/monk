// Guard tests. Part 1: the brain with fake processes and a fake clock (nothing is closed for real).
// Part 2: the real pipe + native host + mock server, with fake processes. Nothing is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGuard, HEARTBEAT_LIMIT_MS, CLOCK_JUMP_MS } from '../guard/core.mjs';
import { runGuard } from '../guard/guard.mjs';
import { connectPipe } from '../guard/pipe.mjs';
import { createServerClient, registerDevice } from '../guard/server-client.mjs';
import { startMock } from '../server/mock-app.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T0 = Date.UTC(2026, 11, 5, 12, 0, 0);

function fakes({ procs = [], details = [], mode = 'dry-run', escape = false, policyBad = [], state = null } = {}) {
  let wall = T0, mono = 1000;
  const killed = [], reports = [], repaired = [];
  const deps = {
    mode,
    devEscape: () => escape,
    client: {
      state: async () => ({ lock: null, allow: [], events: [], ...state, serverNow: wall }),
      call: async (m, p, body) => { reports.push(body); return { ok: true, status: 200 }; },
    },
    procs: { list: async () => procs, details: async () => details, kill: async (pid) => { killed.push(pid); return true; } },
    policy: { check: async () => policyBad, repair: async () => { repaired.push(...policyBad); policyBad = []; return []; } },
    walls: { dns: async () => false },
    clock: { now: () => wall, mono: () => mono },
  };
  const g = createGuard(deps);
  return { g, killed, reports, repaired, step: (ms, wallMs = ms) => { mono += ms; wall += wallMs; }, setProcs: (p) => { procs.length = 0; procs.push(...p); } };
}

test('dry run: finds other browsers but closes nothing', async () => {
  const f = fakes({ procs: [{ name: 'firefox.exe', pid: 11 }, { name: 'code.exe', pid: 12 }] });
  const acts = await f.g.tick();
  assert.equal(acts.length, 1);
  assert.equal(acts[0].proc, 'firefox.exe');
  assert.equal(acts[0].done, false);
  assert.deepEqual(f.killed, []);
});

test('enforce: closes other browsers and tells the partner', async () => {
  const f = fakes({ mode: 'enforce', procs: [{ name: 'brave.exe', pid: 21 }] });
  await f.g.tick();
  assert.deepEqual(f.killed, [21]);
  assert.ok(f.reports.some((r) => /Closed brave\.exe/.test(r.detail)));
});

test('dev escape key forces dry run even in enforce mode', async () => {
  const f = fakes({ mode: 'enforce', escape: true, procs: [{ name: 'brave.exe', pid: 21 }] });
  await f.g.tick();
  assert.deepEqual(f.killed, []);
  assert.equal(f.g.status().devEscape, true);
  assert.equal(f.g.status().mode, 'dry-run');
});

test('a renamed browser is found by its product name', async () => {
  const f = fakes({ procs: [{ name: 'notes.exe', pid: 31 }], details: [{ name: 'notes.exe', pid: 31, product: 'Firefox' }] });
  const acts = await f.g.tick();
  assert.equal(acts.length, 1);
  assert.match(acts[0].why, /renamed browser/);
});

test('Chrome without a shield heartbeat for 60 s gets closed; with heartbeats it stays', async () => {
  const f = fakes({ mode: 'enforce', procs: [{ name: 'chrome.exe', pid: 41 }, { name: 'chrome.exe', pid: 42 }] });
  assert.equal((await f.g.tick()).length, 0, 'grace time after start');
  f.step(HEARTBEAT_LIMIT_MS + 1000);
  const acts = await f.g.tick();
  assert.equal(acts.length, 1, 'one close for the whole tree');
  assert.deepEqual(f.killed, [41]);
  f.killed.length = 0;
  f.g.heartbeat({ type: 'hb' });
  f.step(10_000);
  assert.equal((await f.g.tick()).length, 0);
  assert.equal(f.g.status().walls.ext, true);
  assert.deepEqual(f.g.status().browsers, { chrome: true, edge: false });
});

test('status says when no shield browser is open', async () => {
  const f = fakes({ procs: [{ name: 'notes.exe', pid: 7 }] });
  await f.g.tick();
  assert.deepEqual(f.g.status().browsers, { chrome: false, edge: false });
  assert.equal(f.g.status().walls.ext, false);
});

test('a browser started again gets a fresh 60 s to connect the shield (no instant re-close)', async () => {
  const f = fakes({ mode: 'enforce', procs: [{ name: 'chrome.exe', pid: 41 }] });
  await f.g.tick();
  f.step(HEARTBEAT_LIMIT_MS + 1000);
  await f.g.tick();
  assert.deepEqual(f.killed, [41]);
  f.setProcs([]); // Chrome closed
  f.step(5000);
  await f.g.tick();
  f.setProcs([{ name: 'chrome.exe', pid: 43 }]); // Tim opens it again
  f.step(5000);
  await f.g.tick();
  f.step(30_000);
  await f.g.tick();
  assert.deepEqual(f.killed, [41], 'not closed again inside the grace time');
  f.step(HEARTBEAT_LIMIT_MS);
  await f.g.tick();
  assert.deepEqual(f.killed, [41, 43], 'closed when the shield never connects');
});

test('focus apps are closed only during a lock', async () => {
  const lock = { id: 'L', title: 'Edit', endsAt: T0 + 30 * 60_000, apps: ['steam.exe'] };
  const f = fakes({ procs: [{ name: 'steam.exe', pid: 51 }], state: { serverNow: T0, lock, allow: [], events: [] } });
  let acts = await f.g.tick();
  assert.equal(acts.length, 1);
  assert.equal(acts[0].kind, 'focus-app');
  f.step(31 * 60_000);
  acts = await f.g.tick();
  assert.equal(acts.filter((a) => a.kind === 'focus-app').length, 0);
});

test('clock jump is reported as tamper', async () => {
  const f = fakes();
  await f.g.tick();
  f.step(5000, 5000 + CLOCK_JUMP_MS + 60_000); // the wall clock moved 3 min more than real time
  await f.g.tick();
  assert.ok(f.reports.some((r) => r.kind === 'tamper' && /clock jumped/.test(r.detail)));
});

test('changed browser rules: dry run only notes, enforce puts back and reports', async () => {
  const bad = [{ key: 'Google\\Chrome', name: 'IncognitoModeAvailability', type: 'REG_DWORD', value: 1, found: 0 }];
  const dry = fakes({ policyBad: [...bad] });
  await dry.g.tick();
  assert.equal(dry.repaired.length, 0);
  assert.equal(dry.g.status().walls.policy, false);
  const live = fakes({ mode: 'enforce', policyBad: [...bad] });
  await live.g.tick();
  assert.equal(live.repaired.length, 1);
  assert.ok(live.reports.some((r) => /Browser rules were changed/.test(r.detail)));
});

test('state: a lock only grows, and an old replayed state is ignored', async () => {
  const f = fakes();
  const lock = { id: 'L', title: 'Edit', endsAt: T0 + 60 * 60_000 };
  f.g.setState({ serverNow: T0, lock, allow: [] });
  f.g.setState({ serverNow: T0 + 1000, lock: { ...lock, endsAt: T0 + 5 * 60_000 }, allow: [] });
  assert.equal(f.g.status().lock.endsAt, lock.endsAt);
  f.g.setState({ serverNow: T0 - 60_000, lock: null, allow: [] });
  assert.ok(f.g.status().lock, 'replay of an older "no lock" state is ignored');
});

// ---------------- part 2: real pipe, native host, mock server ----------------
async function devServer() {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const b64 = (x) => Buffer.from(x).toString('base64');
  const cfg = {
    signingKey: b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
    publicKey: b64(await crypto.subtle.exportKey('raw', pair.publicKey)),
    pepper: 'p', enrollToken: 'enroll', cronSecret: 'c', partnerEmail: 'partner@example.test',
  };
  const mock = await startMock({ cfg });
  const { deviceId, secret } = await registerDevice(mock.url, 'enroll');
  return { mock, cfg, device: { serverUrl: mock.url, deviceId, secret, publicKey: cfg.publicKey } };
}

function frame(msg) {
  const body = Buffer.from(JSON.stringify(msg));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  return Buffer.concat([head, body]);
}
function frameReader(stream) {
  let buf = Buffer.alloc(0);
  const got = [];
  stream.on('data', (c) => {
    buf = Buffer.concat([buf, c]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
      const len = buf.readUInt32LE(0);
      got.push(JSON.parse(buf.subarray(4, 4 + len)));
      buf = buf.subarray(4 + len);
    }
  });
  return got;
}
const waitFor = async (fn, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };

test('server client refuses a forged state', async () => {
  const { mock, device } = await devServer();
  try {
    const c = await createServerClient(device);
    const s = await c.state();
    assert.equal(s.deviceId, device.deviceId);
    const r = await fetch(`${mock.url}/state`, { headers: { authorization: `Bearer ${device.deviceId}:${device.secret}` } });
    const signed = await r.json();
    assert.ok(await c.verify(signed));
    assert.equal(await c.verify({ ...signed, payload: signed.payload.replace('"lock":null', '"lock":{}') }), null);
  } finally { await mock.close(); }
});

test('full chain: app -> guard -> mock server, guard -> native host -> "extension"', async () => {
  const { mock, device } = await devServer();
  const pipeName = `\\\\.\\pipe\\monk-test-${process.pid}-${Date.now()}`;
  const g = await runGuard({ ...device, pipe: pipeName, mode: 'dry-run' }, {
    procs: { list: async () => [], details: async () => [], kill: async () => false },
    policy: { check: async () => [], repair: async () => [] },
    walls: { dns: async () => false },
    tickMs: 200,
  });
  const host = spawn(process.execPath, [path.join(root, 'guard', 'native-host.mjs')], { env: { ...process.env, MONK_PIPE: pipeName }, stdio: ['pipe', 'pipe', 'inherit'] });
  const fromHost = frameReader(host.stdout);
  try {
    // the "extension" says hello with a heartbeat and gets the state back
    host.stdin.write(frame({ type: 'hb', v: '0.1.0', seed: true, dynamic: 0 }));
    assert.ok(await waitFor(() => fromHost.find((m) => m.type === 'state')), 'host got a state');

    const app = await connectPipe(pipeName, { role: 'app' });
    let r = await app.request('status');
    assert.equal(r.ok, true);
    assert.equal(r.status.walls.ext, true, 'shield heartbeat seen');
    assert.equal(r.status.mode, 'dry-run');

    r = await app.request('start', { title: 'Write script', minutes: 45, sites: ['youtube.com'], topics: [], apps: ['steam.exe'] });
    assert.equal(r.ok, true, r.error);
    assert.equal(r.status.lock.title, 'Write script');
    const pushed = await waitFor(() => fromHost.find((m) => m.type === 'state' && m.state.lock?.title === 'Write script'));
    assert.deepEqual(pushed.state.lock.sites, ['youtube.com'], 'the extension got the new lock');

    r = await app.request('unlock', { code: 'AAAA-AAAA' });
    assert.equal(r.ok, false);
    assert.equal(r.code, 403);
    const code = /Unlock code: ([0-9A-Z-]{9})/.exec(mock.mails.find((m) => /started a focus lock/.test(m.subject)).text)[1];
    r = await app.request('unlock', { code });
    assert.equal(r.ok, true);
    assert.equal(r.status.lock, null);
    assert.ok(await waitFor(() => fromHost.filter((m) => m.type === 'state').at(-1)?.state.lock === null), 'the extension got the unlock');
    app.close();
  } finally {
    host.stdin.end();
    host.kill();
    await g.stop();
    await mock.close();
  }
});
