// Makes the live lock server secrets ONCE and writes:
//   .live/server.json   (public key, enroll token, URL: the installer needs these)
//   .live/config.sql    (insert for the monk_config table; run it once in Supabase, then delete it)
//   .live/MonkMailer.gs (the free Google Apps Script mailer, with its secret filled in)
// Refuses to run again when .live/server.json exists, so a key is never replaced by accident.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const live = path.join(root, '.live');
fs.mkdirSync(live, { recursive: true });
const out = path.join(live, 'server.json');
if (fs.existsSync(out) && !process.argv.includes('--force')) {
  console.error('[live-secrets] .live/server.json exists. Not replacing it.');
  process.exit(1);
}
const args = process.argv.slice(2);
const val = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const ref = val('--ref');
const partner = val('--partner');
const userName = val('--name', 'Tim');
const timeZone = val('--tz', 'Europe/Bratislava');
if (!ref || !/^[a-z0-9]{20}$/.test(ref) || !partner || !partner.includes('@')) {
  console.error('Usage: node scripts/live-secrets.mjs --ref <20-letter Supabase project ref> --partner <email> [--name <your name>] [--tz <Area/City>]');
  process.exit(1);
}
try { new Intl.DateTimeFormat('en', { timeZone }); } catch { console.error(`Unknown time zone: ${timeZone} (use one like Europe/London)`); process.exit(1); }

const tok = (n) => crypto.randomBytes(n).toString('hex');
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const pkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
const rawPub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
const url = `https://${ref}.supabase.co/functions/v1/monk`;
const cfg = {
  pepper: tok(32), signing_key: pkcs8, partner_email: partner, enroll_token: tok(24), cron_secret: tok(24),
  public_url: url, user_name: userName, time_zone: timeZone, mail_secret: tok(24),
};
fs.writeFileSync(out, JSON.stringify({
  note: 'LIVE Monk server. Keep private. The private key and pepper live only in Supabase (monk_config).',
  ref, serverUrl: url, publicKey: rawPub, enrollToken: cfg.enroll_token, cronSecret: cfg.cron_secret, createdAt: new Date().toISOString(),
}, null, 2));
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
fs.writeFileSync(path.join(live, 'config.sql'),
  `insert into monk_config (key, value) values\n${Object.entries(cfg).map(([k, v]) => `  (${q(k)}, ${q(v)})`).join(',\n')}\non conflict (key) do update set value = excluded.value;\n`);
fs.writeFileSync(path.join(live, 'MonkMailer.gs'), `// Monk mailer: a free Google Apps Script web app. It sends Monk mails from your own Gmail.
// Only mails that carry the secret go out, and only to the address below.
const SECRET = '${cfg.mail_secret}';
const TO = '${partner}';

function doPost(e) {
  let m = {};
  try { m = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: 'bad json' }); }
  if (m.secret !== SECRET) return out({ ok: false, error: 'no' });
  MailApp.sendEmail(TO, String(m.subject || 'Monk').slice(0, 200), String(m.text || '').slice(0, 20000));
  return out({ ok: true });
}

function testMail() {
  MailApp.sendEmail(TO, 'Monk: test mail', 'If you can read this, the Monk mailer works.');
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
`);
console.log(`[live-secrets] wrote .live/server.json, .live/config.sql, .live/MonkMailer.gs for ${url}`);
