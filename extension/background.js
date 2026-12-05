// Monk shield background worker.
// - Gets the lock state from the Monk guard (native messaging host "com.monk.host"). The guard checks the server signature.
// - Turns the state into Chrome block rules (lib/rules.js).
// - Checks page words for porn and focus topics.
// - Sends a heartbeat to the guard every 10 s. No heartbeat for 60 s = the guard closes Chrome.
// - With no guard, it keeps the last state: offline means still locked.
import { buildDynamicRules, decidePage, blockedUrl, isLockActive, normalizeDomain } from './lib/rules.js';

const HOST = 'com.monk.host';
const VERSION = chrome.runtime.getManifest().version;
let state = null; // { lock, allow, serverNow, localNow }
let port = null;
let beat = null;
const blockedCount = { porn: 0, focus: 0 };

const now = () => (state ? Date.now() + (state.serverNow - state.localNow) : Date.now());

async function loadState() {
  if (state) return state;
  const got = await chrome.storage.local.get('state');
  state = got.state || { lock: null, allow: [], serverNow: Date.now(), localNow: Date.now() };
  return state;
}

async function applyState(incoming, source) {
  const prev = await loadState();
  const next = {
    lock: incoming?.lock || null,
    allow: (incoming?.allow || []).map(normalizeDomain).filter(Boolean),
    serverNow: Number(incoming?.serverNow) || Date.now(),
    localNow: Date.now(),
    source,
  };
  // A lock only grows: a message that would end the same lock earlier is ignored.
  if (prev.lock && next.lock && prev.lock.id === next.lock.id && next.lock.endsAt < prev.lock.endsAt) next.lock = prev.lock;
  state = next;
  await chrome.storage.local.set({ state });
  await syncRules();
  await sweepTabs();
  return state;
}

async function syncRules() {
  const rules = buildDynamicRules(state, now());
  const old = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: rules });
  if (isLockActive(state.lock, now())) {
    const when = Date.now() + (state.lock.endsAt - now()) + 500;
    chrome.alarms.create('lock-end', { when });
  }
}

// After a change, check the tabs that are already open.
async function sweepTabs() {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  for (const tab of tabs) {
    const d = decidePage({ url: tab.url, title: tab.title, text: '' }, state, now());
    if (d) await block(tab.id, d);
    else chrome.tabs.sendMessage(tab.id, { type: 'recheck' }).catch(() => {});
  }
}

async function block(tabId, d) {
  blockedCount[d.why] += 1;
  tell({ type: 'blocked', why: d.why, detail: d.why === 'focus' ? d.detail : '' });
  // The porn address is not shown on the blocked page. Only the domain, for "wrong block?".
  await chrome.tabs.update(tabId, { url: chrome.runtime.getURL(blockedUrl(d.why, d.detail)) }).catch(() => {});
}

// ---------- guard connection ----------
function tell(msg) { try { port?.postMessage(msg); } catch { /* guard gone; it will reconnect */ } }

function connect() {
  if (port) return;
  try {
    port = chrome.runtime.connectNative(HOST);
  } catch {
    port = null;
    return;
  }
  port.onMessage.addListener((msg) => {
    if (msg?.type === 'state') applyState(msg.state, 'guard');
  });
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError; // "host not found" while the guard is not installed
    port = null;
    clearInterval(beat);
    beat = null;
    setTimeout(connect, 5000);
  });
  heartbeat();
  clearInterval(beat);
  beat = setInterval(heartbeat, 10_000);
}

// Puts the rules back if someone turned them off (for example from DevTools). Runs with every heartbeat.
async function enforceRules() {
  const on = await chrome.declarativeNetRequest.getEnabledRulesets().catch(() => []);
  if (!on.includes('porn_seed')) await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds: ['porn_seed'] }).catch(() => {});
  await loadState();
  await syncRules().catch(() => {});
}

async function heartbeat() {
  await enforceRules();
  const rulesets = await chrome.declarativeNetRequest.getEnabledRulesets().catch(() => []);
  const dynamic = await chrome.declarativeNetRequest.getDynamicRules().catch(() => []);
  tell({ type: 'hb', v: VERSION, at: Date.now(), edge: navigator.userAgent.includes('Edg/'), seed: rulesets.includes('porn_seed'), dynamic: dynamic.length, blocked: { ...blockedCount } });
}

// ---------- messages from pages ----------
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    await loadState();
    if (msg?.type === 'page' && sender.tab?.id != null) {
      const d = decidePage(msg.page, state, now());
      if (d) await block(sender.tab.id, d);
      reply({ blocked: !!d });
    } else if (msg?.type === 'getState') {
      reply({ lock: state.lock, now: now(), localNow: Date.now() });
    } else if (msg?.type === 'askAllow') {
      const domain = normalizeDomain(msg.domain);
      if (!domain || !port) return reply({ ok: false });
      tell({ type: 'allow-request', domain });
      reply({ ok: true });
    } else reply(null);
  })();
  return true;
});

chrome.alarms.onAlarm.addListener(async (a) => {
  await loadState();
  if (a.name === 'lock-end') await syncRules();
  if (a.name === 'keepalive') { await enforceRules(); connect(); }
});

async function start() {
  await loadState();
  await syncRules();
  chrome.alarms.create('keepalive', { periodInMinutes: 0.5 });
  connect();
  // Test door: only a copy that has a dev.flag file gets it (scripts/ext-e2e.mjs makes such a copy in a temp folder).
  // The real shield folder has no dev.flag, so the door is not there.
  const dev = await fetch(chrome.runtime.getURL('dev.flag')).then((r) => r.ok).catch(() => false);
  if (dev) {
    globalThis.__monkDev = {
      setState: (s) => applyState(s, 'dev'),
      getState: () => state,
      getRules: () => chrome.declarativeNetRequest.getDynamicRules(),
      counts: () => ({ ...blockedCount }),
      enforce: () => enforceRules(),
    };
  }
}
chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
start();
