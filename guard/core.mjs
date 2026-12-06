// Monk guard brain. No Windows calls here: everything comes in through deps, so tests use fakes.
// One tick (every 5 s) checks:
//   1. the lock state from the server (signed; offline = keep the last state, still locked)
//   2. the clock (a big jump = tamper)
//   3. the browser rules (policies): changed = put back + tell the partner
//   4. other browsers (no Monk shield in them): close them
//   5. Chrome/Edge with no shield heartbeat for 60 s: close them
//   6. during a focus lock: close the apps Tim picked
// Mode "dry-run" only writes what it WOULD do. "enforce" does it. The dev escape key forces dry-run.

export const TICK_MS = 5000;
export const SYNC_MS = 15000;
export const HEARTBEAT_LIMIT_MS = 60000;
export const CLOCK_JUMP_MS = 120000;
export const SHIELD_BROWSERS = { 'chrome.exe': 'chrome', 'msedge.exe': 'edge' };
export const OTHER_BROWSER_EXES = [
  'firefox.exe', 'opera.exe', 'opera_gx.exe', 'brave.exe', 'vivaldi.exe', 'tor.exe', 'browser.exe', 'waterfox.exe',
  'librewolf.exe', 'chromium.exe', 'palemoon.exe', 'iexplore.exe', 'seamonkey.exe', 'maxthon.exe', 'yandex.exe', 'arc.exe',
];
export const OTHER_BROWSER_PRODUCTS = [/firefox/i, /\bopera\b/i, /\bbrave\b/i, /vivaldi/i, /tor browser/i, /yandex/i, /waterfox/i, /librewolf/i, /^chromium$/i, /pale moon/i, /seamonkey/i, /maxthon/i];

const lockActive = (lock, now) => !!(lock && lock.endsAt > now);

/**
 * deps: {
 *   mode: 'dry-run' | 'enforce', devEscape: () => bool,
 *   client: { state(), call(method, path, body) } | null,
 *   procs: { list(), details(), kill(pid) },
 *   policy: { check() -> bad[], repair() -> fixed[] } | null,
 *   walls: { dns() -> bool },
 *   clock: { now(), mono() },  log(line), saveState(signedState)
 * }
 */
export function createGuard(deps) {
  const { clock, log = () => {} } = deps;
  let state = deps.initialState || null; // verified payload: { lock, allow, serverNow, ... }
  let skew = 0; // serverNow - local now at the last sync
  let online = false;
  let lastSync = -Infinity;
  let lastDetails = -Infinity;
  let details = [];
  let lastWall = clock.now();
  let lastMono = clock.mono();
  const startedMono = clock.mono();
  const lastHb = { chrome: 0, edge: 0 };
  const seenSince = { chrome: null, edge: null }; // when the browser was first seen running (this run)
  const shield = { chrome: null, edge: null }; // last heartbeat content
  const recent = []; // local log for the app
  let policyBad = 0;
  let lastPolicyNote = '';
  let dnsOk = false;
  let lastDnsFix = -Infinity;
  let lastDnsNote = '';
  const listeners = new Set();

  const now = () => clock.now() + skew;
  const mode = () => (deps.devEscape?.() ? 'dry-run' : deps.mode || 'dry-run');

  function note(kind, detail) {
    const e = { at: now(), kind, detail };
    recent.unshift(e);
    recent.length = Math.min(recent.length, 50);
    log(`[${kind}] ${detail}`);
    return e;
  }

  async function report(kind, detail) {
    note(kind, detail);
    if (!deps.client) return;
    try { await deps.client.call('POST', '/event', { kind, detail: `${mode() === 'dry-run' ? '(dry run) ' : ''}${detail}` }); } catch { /* offline; the log keeps it */ }
  }

  function setState(next) {
    if (!next) return;
    // an older signed state (replayed to undo a lock) is ignored
    if (state && Number(next.serverNow) < Number(state.serverNow) - 1000) {
      note('tamper', 'An old lock state was offered. Ignored.');
      return;
    }
    // a lock only grows here too: a state that ends the same lock earlier is ignored
    const prev = state?.lock;
    if (prev && next.lock && prev.id === next.lock.id && next.lock.endsAt < prev.endsAt) next = { ...next, lock: prev };
    skew = Number(next.serverNow) - clock.now();
    state = next;
    for (const fn of listeners) fn(publicState());
  }

  function publicState() {
    return { lock: state?.lock || null, allow: state?.allow || [], serverNow: now() };
  }

  async function sync(force = false) {
    if (!deps.client) return;
    if (!force && clock.mono() - lastSync < SYNC_MS) return;
    lastSync = clock.mono();
    try {
      const s = await deps.client.state();
      online = true;
      setState(s);
      deps.saveState?.(s);
    } catch (err) {
      if (online) note('offline', `Server not reachable. Last state kept (still locked). ${err.message}`);
      online = false;
    }
  }

  async function act(kind, proc, why) {
    if (mode() === 'enforce') {
      const ok = await deps.procs.kill(proc.pid);
      await report(kind, `Closed ${proc.name}: ${why}${ok ? '' : ' (could not close)'}`);
      return { kind, proc: proc.name, why, done: ok };
    }
    note('dry-run', `Would close ${proc.name} (pid ${proc.pid}): ${why}`);
    return { kind, proc: proc.name, why, done: false };
  }

  async function tick() {
    const actions = [];
    await sync();

    // 2. clock jump: wall time moved much more or less than real time
    const wall = clock.now();
    const mono = clock.mono();
    const drift = (wall - lastWall) - (mono - lastMono);
    if (Math.abs(drift) > CLOCK_JUMP_MS) {
      await report('tamper', `The PC clock jumped ${Math.round(drift / 60000)} min. Monk uses server time.`);
      await sync(true);
    }
    lastWall = wall;
    lastMono = mono;

    // 3. browser rules
    if (deps.policy) {
      const bad = await deps.policy.check();
      policyBad = bad.length;
      if (bad.length) {
        const names = bad.map((b) => b.name).slice(0, 5).join(', ');
        if (mode() === 'enforce') {
          await deps.policy.repair();
          await report('tamper', `Browser rules were changed (${names}). Put back.`);
          policyBad = 0;
        } else if (names !== lastPolicyNote) note('dry-run', `Browser rules differ (${names}). Would put back.`);
      }
      lastPolicyNote = bad.length ? bad.map((b) => b.name).slice(0, 5).join(', ') : '';
    }

    // DNS wall (free family DNS). walls.dns() -> bool or { ok, bad }; walls.repairDns() needs admin.
    if (deps.walls?.dns) {
      const r = await deps.walls.dns();
      dnsOk = typeof r === 'object' && r ? !!r.ok : !!r;
      const why = typeof r === 'object' && r?.bad?.length ? r.bad.join(', ') : 'family DNS not in use';
      if (!dnsOk && deps.walls.repairDns) {
        if (mode() === 'enforce' && clock.mono() - lastDnsFix > 60000) {
          lastDnsFix = clock.mono();
          await deps.walls.repairDns();
          await report('tamper', `DNS was changed (${why}). Put back.`);
        } else if (mode() !== 'enforce' && why !== lastDnsNote) note('dry-run', `DNS is not the family filter (${why}). Would put back.`);
        lastDnsNote = why;
      }
    }

    // 4-6. processes
    const procs = await deps.procs.list();
    if (deps.procs.details && clock.mono() - lastDetails > 30000) {
      lastDetails = clock.mono();
      details = await deps.procs.details();
    }
    const flagged = new Set();
    for (const p of procs) {
      if (OTHER_BROWSER_EXES.includes(p.name)) { flagged.add(p.pid); actions.push(await act('browser', p, 'browser without the Monk shield')); }
    }
    for (const d of details) {
      if (flagged.has(d.pid) || SHIELD_BROWSERS[d.name]) continue;
      if (/google chrome|microsoft edge/i.test(d.product)) continue;
      if (OTHER_BROWSER_PRODUCTS.some((re) => re.test(d.product)) && procs.some((p) => p.pid === d.pid)) {
        flagged.add(d.pid);
        actions.push(await act('browser', d, `renamed browser (${d.product})`));
      }
    }
    const warm = clock.mono() - startedMono > HEARTBEAT_LIMIT_MS; // give the shield time after the guard starts
    for (const [exe, which] of Object.entries(SHIELD_BROWSERS)) {
      const running = procs.filter((p) => p.name === exe);
      if (!running.length) { seenSince[which] = null; continue; }
      // every new browser start gets its own 60 s to connect the shield (else a restart is closed at once)
      if (seenSince[which] === null) seenSince[which] = clock.mono();
      if (!warm) continue;
      if (clock.mono() - Math.max(lastHb[which], seenSince[which]) > HEARTBEAT_LIMIT_MS) {
        // close the main process tree once (taskkill /T), not every child
        actions.push(await act('no-shield', running[0], `${which} has no Monk shield heartbeat for 60 s`));
      }
    }
    const lock = state?.lock;
    if (lockActive(lock, now()) && lock.apps?.length) {
      const apps = lock.apps.map((a) => String(a).toLowerCase());
      for (const p of procs) {
        if (apps.includes(p.name) && !flagged.has(p.pid)) actions.push(await act('focus-app', p, `blocked during "${lock.title}"`));
      }
    }
    return actions;
  }

  return {
    tick,
    sync,
    setState,
    publicState,
    onState: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    heartbeat(msg) {
      const which = msg?.edge ? 'edge' : 'chrome';
      lastHb[which] = clock.mono();
      shield[which] = msg;
    },
    report,
    status() {
      const fresh = (w) => lastHb[w] && clock.mono() - lastHb[w] < HEARTBEAT_LIMIT_MS;
      return {
        mode: mode(),
        devEscape: !!deps.devEscape?.(),
        online,
        serverNow: now(),
        lock: state?.lock || null,
        allow: state?.allow || [],
        lockoutUntil: state?.lockoutUntil || null,
        // which shield browsers run now (seen in the last process check); no browser = the ext wall has nothing to do
        browsers: { chrome: seenSince.chrome !== null, edge: seenSince.edge !== null },
        walls: {
          dns: dnsOk,
          ext: !!(fresh('chrome') || fresh('edge')),
          policy: deps.policy ? policyBad === 0 : false,
          guard: true,
          server: online,
        },
        events: [...(state?.events || []).map((e) => ({ ...e, from: 'server' })), ...recent.map((e) => ({ ...e, from: 'guard' }))]
          .sort((a, b) => b.at - a.at).slice(0, 30),
      };
    },
  };
}
