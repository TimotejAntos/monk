// Monk lock server logic. Plain JavaScript with Web Crypto only, so the same file runs in
// the Supabase edge function (Deno) and in the local mock server and tests (Node 24).
//
// Rules this file enforces (see PLAN.md, layer 5):
// - Time is the server's time. The PC clock never decides anything.
// - A lock can only get longer. Nothing moves endsAt earlier.
// - The unlock code is random, emailed ONLY to the partner, and stored only as HMAC(pepper, code).
// - 5 wrong codes = 1 hour lockout + email to the partner.
// - Soft end (Tim's choice, 4 Dec): begin, wait 120 s by server time, type the sentence, partner is emailed.
// - Every answer about state is signed (Ed25519), so a fake local server cannot unlock anything.

export const SOFT_WAIT_MS = 120_000;
export const SOFT_SENTENCE = 'I choose to stop early, and my partner will know.';
export const MAX_TRIES = 5;
export const LOCKOUT_MS = 3_600_000;
export const MAX_MINUTES = 12 * 60;
// 50 -> "50 min", 55.7 -> "55 min 42 s", 90 -> "1 h 30 min"
const fmtMin = (min) => {
  const t = Math.round(Number(min) * 60);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return [h && `${h} h`, m && `${m} min`, s && `${s} s`].filter(Boolean).join(' ') || '0 min';
};
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 signs: no 0/O, no 1/I
const TAMPER_MAIL_GAP_MS = 10 * 60_000;
const SILENT_ANY_MS = 24 * 3_600_000;
const SILENT_LOCKED_MS = 2 * 3_600_000;
const MIN = 60_000;

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

export function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const s = [...bytes].map((b) => CODE_ALPHABET[b & 31]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
export const normalizeCode = (c) => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
export function randomToken(bytes = 24) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}
export async function sha256(text) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}
async function hmac(pepper, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Ed25519 keys travel as base64 PKCS8 (private, server secret) and base64 raw (public, inside the guard).
export async function importSigningKey(pkcs8b64) {
  const raw = Uint8Array.from(atob(pkcs8b64), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', raw, { name: 'Ed25519' }, false, ['sign']);
}
export async function importVerifyKey(rawb64) {
  const raw = Uint8Array.from(atob(rawb64), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
}
export async function verifySigned(publicKey, signed) {
  if (!signed || typeof signed.payload !== 'string' || typeof signed.sig !== 'string') return null;
  const sig = Uint8Array.from(atob(signed.sig), (c) => c.charCodeAt(0));
  const ok = await crypto.subtle.verify({ name: 'Ed25519' }, publicKey, sig, enc.encode(signed.payload));
  return ok ? JSON.parse(signed.payload) : null;
}

const cleanList = (xs, max = 200) =>
  (Array.isArray(xs) ? xs : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, max);
const cleanDomain = (d) => String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
// A lock site: a whole site ("youtube.com") or a part of it ("youtube.com/shorts"). No query, no "www.".
const cleanSite = (d) => {
  const s = String(d || '').trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[?#]/)[0];
  const i = s.indexOf('/');
  let host = (i === -1 ? s : s.slice(0, i)).split('@').pop().split(':')[0].replace(/\.$/, '');
  if (host.startsWith('www.')) host = host.slice(4);
  if (!/^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(host)) return '';
  const path = i === -1 ? '' : s.slice(i).replace(/\/+/g, '/').replace(/\/$/, '').slice(0, 100);
  return host + path;
};

/**
 * @param {object} deps
 * @param {object} deps.store   see store-memory.js for the interface
 * @param {{send: (m: {to: string, subject: string, text: string}) => Promise<void>}} deps.mailer
 * @param {() => number} [deps.now]
 * @param {object} deps.config  { pepper, signingKey (CryptoKey), partnerEmail, enrollToken, cronSecret, publicUrl, userName, timeZone }
 */
export function createLockServer({ store, mailer, now = () => Date.now(), config }) {
  const name = config.userName || 'Tim';
  const tz = config.timeZone || 'Europe/Bratislava';
  const fmt = (ms) => new Date(ms).toLocaleString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });

  async function mail(subject, text) {
    if (!config.partnerEmail) throw new Error('PARTNER_EMAIL is not set');
    await mailer.send({ to: config.partnerEmail, subject: `Monk: ${subject}`, text });
  }
  async function log(deviceId, kind, detail = '', told = false) {
    await store.addEvent({ deviceId, at: now(), kind, detail: String(detail).slice(0, 500), told });
  }

  async function auth(req) {
    const h = req.headers['authorization'] || '';
    const m = /^Bearer\s+([0-9a-f]{16,}):([0-9a-f]{32,})$/i.exec(h);
    if (!m) return null;
    const dev = await store.getDevice(m[1]);
    if (!dev || !sameHex(dev.secretHash, await sha256(m[2]))) return null;
    dev.lastSeen = now();
    dev.silentMailed = false;
    await store.putDevice(dev);
    return dev;
  }

  const active = (lock) => Boolean(lock && lock.status === 'active' && lock.endsAt > now());

  async function signedState(dev) {
    const lock = await store.getLatestLock(dev.id);
    const t = now();
    const payload = {
      v: 1,
      deviceId: dev.id,
      serverNow: t,
      lock: active(lock)
        ? {
            id: lock.id, title: lock.title, startedAt: lock.startedAt, endsAt: lock.endsAt, plannedMin: lock.plannedMin,
            addedMin: lock.addedMin, sites: lock.sites, topics: lock.topics, apps: lock.apps, softBeganAt: lock.softBeganAt || null,
          }
        : null,
      lockoutUntil: dev.lockoutUntil && dev.lockoutUntil > t ? dev.lockoutUntil : null,
      allow: await store.listAllowed(dev.id),
      events: (await store.listEvents(dev.id, 20)).map((e) => ({ at: e.at, kind: e.kind, detail: e.detail, told: e.told })),
    };
    const text = JSON.stringify(payload);
    const sig = await crypto.subtle.sign({ name: 'Ed25519' }, config.signingKey, enc.encode(text));
    return { payload: text, sig: b64(sig) };
  }

  const routes = {
    'POST /device/register': async (req) => {
      if (!config.enrollToken || req.body?.enroll !== config.enrollToken) return [403, { error: 'Wrong enroll token' }];
      const id = randomToken(8), secret = randomToken(24);
      await store.putDevice({ id, secretHash: await sha256(secret), createdAt: now(), lastSeen: now(), lockoutUntil: null });
      await log(id, 'device', 'New device registered', true);
      await mail('a new device was added', `A new Monk device was registered at ${fmt(now())}. If ${name} did not tell you about this, ask why.`);
      return [200, { deviceId: id, secret }];
    },

    'GET /state': async (_req, dev) => [200, await signedState(dev)],

    'POST /focus/start': async (req, dev) => {
      const b = req.body || {};
      // any length from 1 min to 12 h, kept to the second (55.7 min = 55 min 42 s)
      const minutes = Math.round(Number(b.minutes) * 60) / 60;
      if (!(minutes >= 1 && minutes <= MAX_MINUTES)) return [400, { error: `Minutes must be 1 to ${MAX_MINUTES}` }];
      if (active(await store.getLatestLock(dev.id))) return [409, { error: 'A focus lock is already running. Make it longer instead.' }];
      const t = now();
      const lock = {
        id: randomToken(8), deviceId: dev.id, status: 'active', title: String(b.title || 'Focus').slice(0, 120),
        startedAt: t, plannedMin: minutes, addedMin: 0, endsAt: t + Math.round(minutes * 60) * 1000,
        sites: [...new Set(cleanList(b.sites).map(cleanSite).filter(Boolean))], topics: cleanList(b.topics, 50), apps: cleanList(b.apps, 50), softBeganAt: null,
      };
      const code = randomCode();
      await store.putLock(lock);
      await store.putCode({ lockId: lock.id, hash: await hmac(config.pepper, normalizeCode(code)), tries: 0, usedAt: null });
      await log(dev.id, 'start', `Focus started, ${fmtMin(minutes)}: ${lock.title}`, true);
      await mail(
        `${name} started a focus lock`,
        `${name} started a focus lock: "${lock.title}".\nIt ends at ${fmt(lock.endsAt)} (${tz}).\n\nUnlock code: ${code}\n\n` +
          `Only give this code if ${name} really needs to stop early. He can also end it the soft way (wait 2 minutes, type a sentence); then you get an email.\n` +
          `The code works once. The next lock gets a new code.`,
      );
      return [200, await signedState(dev)];
    },

    'POST /focus/extend': async (req, dev) => {
      const add = Math.round(Number(req.body?.minutes));
      if (!(add >= 1 && add <= MAX_MINUTES)) return [400, { error: 'Minutes must be 1 or more' }];
      const lock = await store.getLatestLock(dev.id);
      if (!active(lock)) return [409, { error: 'No focus lock is running' }];
      lock.endsAt += add * MIN; // only ever later
      lock.addedMin += add;
      lock.softBeganAt = null; // making it longer cancels a soft end in progress
      await store.putLock(lock);
      await log(dev.id, 'grow', `Made it ${add} min longer`);
      return [200, await signedState(dev)];
    },

    'POST /focus/soft/begin': async (_req, dev) => {
      const lock = await store.getLatestLock(dev.id);
      if (!active(lock)) return [409, { error: 'No focus lock is running' }];
      if (!lock.softBeganAt) {
        lock.softBeganAt = now();
        await store.putLock(lock);
        await log(dev.id, 'soft-begin', 'Started the 2-minute wait to end early');
      }
      return [200, await signedState(dev)];
    },

    'POST /focus/soft/cancel': async (_req, dev) => {
      const lock = await store.getLatestLock(dev.id);
      if (active(lock) && lock.softBeganAt) {
        lock.softBeganAt = null;
        await store.putLock(lock);
        await log(dev.id, 'soft-cancel', 'Kept the lock');
      }
      return [200, await signedState(dev)];
    },

    'POST /focus/soft/end': async (req, dev) => {
      const lock = await store.getLatestLock(dev.id);
      if (!active(lock)) return [409, { error: 'No focus lock is running' }];
      if (!lock.softBeganAt) return [409, { error: 'Start the 2-minute wait first' }];
      const waited = now() - lock.softBeganAt;
      if (waited < SOFT_WAIT_MS) return [425, { error: `Wait ${Math.ceil((SOFT_WAIT_MS - waited) / 1000)} more seconds` }];
      const typed = String(req.body?.sentence || '').trim().replace(/\s+/g, ' ').toLowerCase();
      if (typed !== SOFT_SENTENCE.toLowerCase()) return [400, { error: 'The sentence does not match' }];
      lock.status = 'ended_soft';
      lock.endedAt = now();
      await store.putLock(lock);
      const code = await store.getCodeForLock(lock.id);
      if (code && !code.usedAt) { code.usedAt = now(); await store.putCode(code); }
      const left = Math.round((lock.endsAt - now()) / MIN);
      await log(dev.id, 'soft', `Ended early (soft end), ${left} min before the end`, true);
      await mail(`${name} ended a focus lock early`, `${name} ended "${lock.title}" early at ${fmt(now())}, ${left} min before it was due to end. He waited 2 minutes and typed the sentence.`);
      return [200, await signedState(dev)];
    },

    'POST /unlock': async (req, dev) => {
      const t = now();
      if (dev.lockoutUntil && dev.lockoutUntil > t) return [429, { error: `Too many wrong codes. Try again after ${fmt(dev.lockoutUntil)}.` }];
      const lock = await store.getLatestLock(dev.id);
      if (!active(lock)) return [409, { error: 'No focus lock is running' }];
      const code = await store.getCodeForLock(lock.id);
      const given = normalizeCode(req.body?.code);
      const ok = code && !code.usedAt && given.length === 8 && sameHex(code.hash, await hmac(config.pepper, given));
      if (!ok) {
        if (code) { code.tries += 1; await store.putCode(code); }
        const tries = code ? code.tries : MAX_TRIES;
        if (tries >= MAX_TRIES) {
          dev.lockoutUntil = t + LOCKOUT_MS;
          if (code) { code.tries = 0; await store.putCode(code); }
          await store.putDevice(dev);
          await log(dev.id, 'lockout', `${MAX_TRIES} wrong codes, locked out for 1 hour`, true);
          await mail(`${name} typed ${MAX_TRIES} wrong codes`, `${name} typed ${MAX_TRIES} wrong unlock codes for "${lock.title}". Code entry is blocked until ${fmt(dev.lockoutUntil)}.`);
          return [429, { error: 'Too many wrong codes. Code entry is blocked for 1 hour, and your partner was told.' }];
        }
        await log(dev.id, 'wrong-code', `Wrong code (${tries} of ${MAX_TRIES})`);
        return [403, { error: `Wrong code. ${MAX_TRIES - tries} tries left.` }];
      }
      code.usedAt = t;
      await store.putCode(code);
      lock.status = 'unlocked';
      lock.endedAt = t;
      await store.putLock(lock);
      await log(dev.id, 'unlock', 'Unlocked with the partner code', true);
      await mail(`${name} used your code`, `${name} used the unlock code for "${lock.title}" at ${fmt(t)}. The code is now dead; the next lock gets a new one.`);
      return [200, await signedState(dev)];
    },

    'POST /event': async (req, dev) => {
      const kind = String(req.body?.kind || 'tamper').slice(0, 40);
      const detail = String(req.body?.detail || '').slice(0, 500);
      const tamper = kind === 'tamper';
      let told = false;
      if (tamper) {
        const key = `tamper-mail:${dev.id}:${detail.slice(0, 60)}`;
        const last = Number(await store.getMeta(key)) || 0;
        if (now() - last > TAMPER_MAIL_GAP_MS) {
          await store.putMeta(key, String(now()));
          await mail('tamper alert', `Monk on ${name}'s PC saw this at ${fmt(now())}:\n\n${detail}\n\nThe guard repaired it where it could.`);
          told = true;
        }
      }
      await log(dev.id, kind, detail, told);
      return [200, { ok: true, told }];
    },

    'POST /allow/request': async (req, dev) => {
      const domain = cleanDomain(req.body?.domain);
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return [400, { error: 'That is not a site name' }];
      const token = randomToken(24);
      await store.putAllow({ id: randomToken(8), deviceId: dev.id, domain, tokenHash: await sha256(token), requestedAt: now(), approvedAt: null });
      await log(dev.id, 'allow-request', `Asked to allow ${domain}`, true);
      await mail(
        `${name} asks to allow ${domain}`,
        `${name} says ${domain} is blocked by mistake.\nOpen it yourself first. If it is safe, approve it here:\n${config.publicUrl}/allow/approve?t=${token}\n\nIf you do nothing, it stays blocked.`,
      );
      return [200, { ok: true }];
    },

    'GET /allow/approve': async (req) => {
      const t = String(req.query?.t || '');
      const reqRow = t ? await store.getAllowByTokenHash(await sha256(t)) : null;
      if (!reqRow) return [404, '<p>This link is not valid.</p>', 'text/html'];
      if (!reqRow.approvedAt) {
        reqRow.approvedAt = now();
        await store.putAllow(reqRow);
        await log(reqRow.deviceId, 'allow', `Partner allowed ${reqRow.domain}`);
      }
      return [200, `<p>Done. ${reqRow.domain} is allowed on ${name}'s PC.</p>`, 'text/html'];
    },

    'POST /cron/silence': async (req) => {
      if (!config.cronSecret || req.headers['x-cron-secret'] !== config.cronSecret) return [403, { error: 'no' }];
      const t = now();
      let mailed = 0;
      for (const dev of await store.listDevices()) {
        const locked = active(await store.getLatestLock(dev.id));
        const gap = t - (dev.lastSeen || 0);
        if (!dev.silentMailed && (gap > SILENT_ANY_MS || (locked && gap > SILENT_LOCKED_MS))) {
          dev.silentMailed = true;
          await store.putDevice(dev);
          await log(dev.id, 'silent', `No sign of life for ${Math.round(gap / MIN)} min`, true);
          await mail(`${name}'s PC went silent`, `Monk has not heard from ${name}'s PC since ${fmt(dev.lastSeen)}${locked ? ', during a focus lock' : ''}. It may just be off. If it stays silent, ask him.`);
          mailed++;
        }
      }
      return [200, { mailed }];
    },
  };

  const open = new Set(['POST /device/register', 'GET /allow/approve', 'POST /cron/silence']);

  /** @param {{method: string, path: string, headers: object, body?: any, query?: object}} req */
  return async function handle(req) {
    const key = `${req.method} ${req.path.replace(/\/+$/, '') || '/'}`;
    const fn = routes[key];
    if (!fn) return { status: 404, body: { error: 'Not found' } };
    try {
      let dev = null;
      if (!open.has(key)) {
        dev = await auth(req);
        if (!dev) return { status: 401, body: { error: 'Unknown device' } };
      }
      const [status, body, type] = await fn(req, dev);
      return { status, body, type };
    } catch (err) {
      return { status: 500, body: { error: err.message } };
    }
  };
}
