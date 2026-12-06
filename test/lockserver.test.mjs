// Lock server rules, on synthetic data with a fake clock and a fake mailbox.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLockServer, importSigningKey, importVerifyKey, verifySigned, randomCode, normalizeCode, SOFT_SENTENCE, SOFT_WAIT_MS,
} from '../supabase/functions/_shared/monk-core.js';
import { createMemoryStore } from '../supabase/functions/_shared/store-memory.js';

const MIN = 60_000;

async function setup() {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');
  const raw = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64');
  let t = Date.UTC(2026, 11, 5, 9, 0, 0);
  const mails = [];
  const store = createMemoryStore();
  const handle = createLockServer({
    store,
    mailer: { send: async (m) => { mails.push(m); } },
    now: () => t,
    config: {
      pepper: 'test-pepper', signingKey: await importSigningKey(pkcs8), partnerEmail: 'partner@example.test',
      enrollToken: 'enroll-ok', cronSecret: 'cron-ok', publicUrl: 'http://mock', userName: 'Tim',
    },
  });
  const pub = await importVerifyKey(raw);
  const reg = await handle({ method: 'POST', path: '/device/register', headers: {}, body: { enroll: 'enroll-ok' } });
  const auth = { authorization: `Bearer ${reg.body.deviceId}:${reg.body.secret}` };
  const call = (method, path, body) => handle({ method, path, headers: auth, body });
  const state = async (res) => verifySigned(pub, res.body);
  return { handle, call, state, mails, store, pub, advance: (ms) => { t += ms; }, now: () => t };
}
const codeFrom = (mails) => /Unlock code: ([0-9A-Z]{4}-[0-9A-Z]{4})/.exec(mails.find((m) => /started a focus lock/.test(m.subject)).text)[1];

test('codes: 8 signs, no 0/O/1/I, normalize strips the dash', () => {
  for (let i = 0; i < 200; i++) {
    const c = randomCode();
    assert.match(c, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  }
  assert.equal(normalizeCode(' 7f3k-9qxa '), '7F3K9QXA');
});

test('register needs the enroll token; unknown devices are refused', async () => {
  const { handle } = await setup();
  assert.equal((await handle({ method: 'POST', path: '/device/register', headers: {}, body: { enroll: 'nope' } })).status, 403);
  assert.equal((await handle({ method: 'GET', path: '/state', headers: { authorization: 'Bearer 0123456789abcdef:' + '0'.repeat(48) } })).status, 401);
});

test('start: the code goes only to the partner and only a hash is stored', async () => {
  const { call, state, mails, store } = await setup();
  const res = await call('POST', '/focus/start', { title: 'Edit video', minutes: 50, sites: ['https://www.YouTube.com/', 'youtube.com/Shorts/?x=1', 'not a site'], topics: ['Football'] });
  assert.equal(res.status, 200);
  const s = await state(res);
  assert.equal(s.lock.title, 'Edit video');
  assert.deepEqual(s.lock.sites, ['youtube.com', 'youtube.com/shorts']);
  assert.deepEqual(s.lock.topics, ['football']);
  const code = codeFrom(mails);
  const started = mails.find((m) => /started a focus lock/.test(m.subject));
  assert.equal(started.to, 'partner@example.test');
  // the code never appears in the state, the log or the stored data
  const everything = JSON.stringify(store.snapshot()) + res.body.payload;
  assert.equal(everything.includes(code), false);
  assert.equal(everything.includes(normalizeCode(code)), false);
});

test('state is signed; a changed payload fails the check', async () => {
  const { call, pub } = await setup();
  const res = await call('POST', '/focus/start', { minutes: 25 });
  assert.ok(await verifySigned(pub, res.body));
  const forged = { ...res.body, payload: res.body.payload.replace('"plannedMin":25', '"plannedMin":5') };
  assert.equal(await verifySigned(pub, forged), null);
});

test('a lock only grows, and a second start is refused', async () => {
  const { call, state } = await setup();
  const a = await state(await call('POST', '/focus/start', { minutes: 30 }));
  const b = await state(await call('POST', '/focus/extend', { minutes: 15 }));
  assert.equal(b.lock.endsAt - a.lock.endsAt, 15 * MIN);
  assert.equal(b.lock.addedMin, 15);
  assert.equal((await call('POST', '/focus/extend', { minutes: -10 })).status, 400);
  assert.equal((await call('POST', '/focus/extend', { minutes: 0 })).status, 400);
  assert.equal((await call('POST', '/focus/start', { minutes: 5 })).status, 409);
});

test('server time decides: the lock ends on its own at endsAt', async () => {
  const { call, state, advance } = await setup();
  await call('POST', '/focus/start', { minutes: 25 });
  advance(24 * MIN);
  assert.ok((await state(await call('GET', '/state'))).lock);
  advance(2 * MIN);
  assert.equal((await state(await call('GET', '/state'))).lock, null);
});

test('soft end: needs the 2-minute wait AND the sentence, then tells the partner', async () => {
  const { call, state, mails, advance } = await setup();
  await call('POST', '/focus/start', { minutes: 90 });
  assert.equal((await call('POST', '/focus/soft/end', { sentence: SOFT_SENTENCE })).status, 409); // no wait started
  await call('POST', '/focus/soft/begin');
  advance(SOFT_WAIT_MS - 1000);
  assert.equal((await call('POST', '/focus/soft/end', { sentence: SOFT_SENTENCE })).status, 425);
  advance(2000);
  assert.equal((await call('POST', '/focus/soft/end', { sentence: 'let me out' })).status, 400);
  const res = await call('POST', '/focus/soft/end', { sentence: '  i choose to stop early,  and my partner will know. ' });
  assert.equal(res.status, 200);
  assert.equal((await state(res)).lock, null);
  assert.ok(mails.some((m) => /ended a focus lock early/.test(m.subject)));
});

test('making it longer cancels a soft end that was waiting', async () => {
  const { call, advance } = await setup();
  await call('POST', '/focus/start', { minutes: 90 });
  await call('POST', '/focus/soft/begin');
  advance(SOFT_WAIT_MS + 1000);
  await call('POST', '/focus/extend', { minutes: 15 });
  assert.equal((await call('POST', '/focus/soft/end', { sentence: SOFT_SENTENCE })).status, 409);
});

test('partner code unlocks once; it is dead afterwards', async () => {
  const { call, state, mails } = await setup();
  await call('POST', '/focus/start', { minutes: 60 });
  const code = codeFrom(mails);
  const ok = await call('POST', '/unlock', { code: code.toLowerCase() });
  assert.equal(ok.status, 200);
  assert.equal((await state(ok)).lock, null);
  assert.ok(mails.some((m) => /used your code/.test(m.subject)));
  // a new lock gets a new code, and the old one does not open it
  mails.length = 0;
  await call('POST', '/focus/start', { minutes: 60 });
  const code2 = codeFrom(mails);
  assert.notEqual(code2, code);
  assert.equal((await call('POST', '/unlock', { code })).status, 403);
});

test('5 wrong codes: 1 hour lockout and the partner is told; even the right code waits', async () => {
  const { call, mails, advance } = await setup();
  await call('POST', '/focus/start', { minutes: 300 });
  const code = codeFrom(mails);
  for (let i = 1; i <= 4; i++) assert.equal((await call('POST', '/unlock', { code: 'AAAA-AAAA' })).status, 403);
  assert.equal((await call('POST', '/unlock', { code: 'AAAA-AAAA' })).status, 429);
  assert.ok(mails.some((m) => /wrong codes/.test(m.subject)));
  assert.equal((await call('POST', '/unlock', { code })).status, 429);
  advance(61 * MIN);
  assert.equal((await call('POST', '/unlock', { code })).status, 200);
});

test('tamper events are logged and mailed, at most once per 10 minutes for the same thing', async () => {
  const { call, state, mails, advance } = await setup();
  const before = mails.length;
  await call('POST', '/event', { kind: 'tamper', detail: 'Chrome rule changed, put back' });
  await call('POST', '/event', { kind: 'tamper', detail: 'Chrome rule changed, put back' });
  assert.equal(mails.length - before, 1);
  advance(11 * MIN);
  await call('POST', '/event', { kind: 'tamper', detail: 'Chrome rule changed, put back' });
  assert.equal(mails.length - before, 2);
  const s = await state(await call('GET', '/state'));
  assert.equal(s.events.filter((e) => e.kind === 'tamper').length, 3);
});

test('allow request: partner link approves the site', async () => {
  const { call, handle, state, mails } = await setup();
  assert.equal((await call('POST', '/allow/request', { domain: 'not a domain' })).status, 400);
  await call('POST', '/allow/request', { domain: 'https://Example.org/page' });
  const link = /approve\?t=([0-9a-f]+)/.exec(mails.at(-1).text)[1];
  assert.deepEqual((await state(await call('GET', '/state'))).allow, []);
  assert.equal((await handle({ method: 'GET', path: '/allow/approve', headers: {}, query: { t: 'bad' } })).status, 404);
  assert.equal((await handle({ method: 'GET', path: '/allow/approve', headers: {}, query: { t: link } })).status, 200);
  assert.deepEqual((await state(await call('GET', '/state'))).allow, ['example.org']);
});

test('silence alarm: 2 h quiet during a lock mails the partner once', async () => {
  const { call, handle, mails, advance } = await setup();
  await call('POST', '/focus/start', { minutes: 600 });
  advance(3 * 3600_000);
  const cron = () => handle({ method: 'POST', path: '/cron/silence', headers: { 'x-cron-secret': 'cron-ok' } });
  assert.equal((await handle({ method: 'POST', path: '/cron/silence', headers: {} })).status, 403);
  assert.equal((await cron()).body.mailed, 1);
  assert.equal((await cron()).body.mailed, 0);
  assert.ok(mails.some((m) => /went silent/.test(m.subject)));
});

test('any lock length from 1 min to 12 h, kept to the second', async () => {
  const { call, state } = await setup();
  const a = await state(await call('POST', '/focus/start', { minutes: 55.7 }));
  assert.equal(a.lock.endsAt - a.lock.startedAt, (55 * 60 + 42) * 1000);
  assert.equal(a.lock.plannedMin, 55.7);
  for (const bad of [0.5, 0, -3, 12 * 60 + 1, 'abc', '55,7']) {
    const s = await setup();
    assert.equal((await s.call('POST', '/focus/start', { minutes: bad })).status, 400, `minutes ${bad}`);
  }
  const one = await setup();
  assert.equal((await one.call('POST', '/focus/start', { minutes: 1 })).status, 200);
});
