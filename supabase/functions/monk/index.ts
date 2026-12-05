// Monk lock server: Supabase edge function. All rules live in ../_shared/monk-core.js (tested in Node).
// Live since 2026-12-05 in the "AI Stuff" project (project ref in .live/server.json), JWT check off
// (the guard signs in with its device secret, not a Supabase login).
//
// Settings live in the monk_config table (RLS on, no policies: only this function can read them):
//   pepper, signing_key (base64 PKCS8 Ed25519), partner_email, enroll_token, cron_secret, public_url,
//   user_name, time_zone, mail_url + mail_secret (free Google Apps Script mailer, optional).
// The partner email lives only there. Never in code, never in the app.
//
// Mail: with mail_url set, POST to the Apps Script web app. Without it, or when the send fails,
// the mail waits in monk_outbox and goes out on the next call once mail_url works.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createLockServer, importSigningKey } from '../_shared/monk-core.js';
import { createSupabaseStore } from '../_shared/store-supabase.js';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const store = createSupabaseStore(sb);

let cfg: Record<string, string> = {};
let cfgAt = 0;
async function loadConfig() {
  if (Date.now() - cfgAt < 60_000 && cfg.pepper) return cfg;
  const { data, error } = await sb.from('monk_config').select('key,value');
  if (error) throw new Error(`config: ${error.message}`);
  cfg = Object.fromEntries((data || []).map((r: { key: string; value: string }) => [r.key, r.value]));
  cfgAt = Date.now();
  return cfg;
}

async function postMail(subject: string, text: string, to: string) {
  const r = await fetch(cfg.mail_url, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' }, // Apps Script reads e.postData.contents
    body: JSON.stringify({ secret: cfg.mail_secret, to, subject, text }),
    redirect: 'follow',
  });
  const out = await r.text();
  if (!r.ok || !/"ok"\s*:\s*true/.test(out)) throw new Error(`mail ${r.status}: ${out.slice(0, 200)}`);
}

const mailer = {
  async send({ to, subject, text }: { to: string; subject: string; text: string }) {
    if (cfg.mail_url) {
      try {
        await postMail(subject, text, to);
        await sb.from('monk_outbox').insert({ at: Date.now(), to_addr: to, subject, body: '', sent_at: Date.now() });
        return;
      } catch (err) {
        await sb.from('monk_outbox').insert({ at: Date.now(), to_addr: to, subject, body: text, error: String((err as Error).message) });
        return;
      }
    }
    await sb.from('monk_outbox').insert({ at: Date.now(), to_addr: to, subject, body: text });
  },
};

// Mail that waited (no mail URL yet, or a failed send) goes out as soon as the mailer works.
async function flushOutbox() {
  if (!cfg.mail_url) return;
  const { data } = await sb.from('monk_outbox').select('*').is('sent_at', null).order('id').limit(10);
  for (const m of data || []) {
    try {
      await postMail(m.subject, m.body, m.to_addr);
      await sb.from('monk_outbox').update({ sent_at: Date.now(), body: '', error: null }).eq('id', m.id);
    } catch (err) {
      await sb.from('monk_outbox').update({ error: String((err as Error).message) }).eq('id', m.id);
      return;
    }
  }
}

let handle: ((req: unknown) => Promise<{ status: number; body: unknown; type?: string }>) | null = null;
let handleFor = '';
async function getHandler() {
  const c = await loadConfig();
  const sig = `${c.signing_key}|${c.partner_email}|${c.enroll_token}|${c.public_url}`;
  if (!handle || handleFor !== sig) {
    handle = createLockServer({
      store,
      mailer,
      config: {
        pepper: c.pepper,
        signingKey: await importSigningKey(c.signing_key),
        partnerEmail: c.partner_email,
        enrollToken: c.enroll_token,
        cronSecret: c.cron_secret,
        publicUrl: c.public_url,
        userName: c.user_name || 'Tim',
        timeZone: c.time_zone || 'Europe/Bratislava',
      },
    });
    handleFor = sig;
  }
  return handle;
}

const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (request) => {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/(functions\/v1\/)?monk/, '') || '/';
  let body: unknown = null;
  if (request.method === 'POST') body = await request.json().catch(() => ({}));
  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  try {
    // One-time setup: plug in the Apps Script mailer (scripts/set-mail-url.mjs). Needs the enroll token.
    // It sends a test mail first and saves the URL only when that works.
    if (request.method === 'POST' && path === '/setup/mail') {
      const c = await loadConfig();
      const b = (body || {}) as { token?: string; url?: string };
      if (!c.enroll_token || b.token !== c.enroll_token) return json(403, { error: 'Wrong token' });
      const url = String(b.url || '');
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return json(400, { error: 'That is not an Apps Script web app URL (it ends in /exec)' });
      cfg = { ...c, mail_url: url };
      try {
        await postMail('Monk: test mail', 'If you can read this, Monk can email you. Unlock codes and alerts come here.', c.partner_email);
      } catch (err) {
        cfgAt = 0;
        return json(502, { error: `Test mail failed: ${(err as Error).message}` });
      }
      await sb.from('monk_config').upsert({ key: 'mail_url', value: url });
      cfgAt = Date.now();
      await flushOutbox().catch(() => {});
      return json(200, { ok: true });
    }
    const h = await getHandler();
    const res = await h({ method: request.method, path, headers, body, query: Object.fromEntries(url.searchParams) });
    await flushOutbox().catch(() => {});
    const isHtml = res.type === 'text/html';
    return new Response(isHtml ? String(res.body) : JSON.stringify(res.body), {
      status: res.status,
      headers: { 'content-type': isHtml ? 'text/html; charset=utf-8' : 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: `Server error: ${(err as Error).message}` }), { status: 500, headers: { 'content-type': 'application/json' } });
  }
});
