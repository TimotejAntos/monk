// Plugs the free Google Apps Script mailer into the live lock server.
//   node scripts/set-mail-url.mjs https://script.google.com/macros/s/XXXX/exec
// The server sends a test mail first and saves the URL only when the mail went out.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = JSON.parse(fs.readFileSync(path.join(root, '.live', 'server.json'), 'utf8'));
const url = process.argv[2];
if (!url) { console.log('Usage: node scripts/set-mail-url.mjs <Apps Script web app URL>'); process.exit(1); }
const r = await fetch(`${server.serverUrl}/setup/mail`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: server.enrollToken, url }),
});
const body = await r.json().catch(() => ({}));
if (r.ok) console.log('OK. A test mail is on its way. Check your inbox (and spam).');
else { console.log(`Not saved: ${body.error || r.status}`); process.exitCode = 1; }
