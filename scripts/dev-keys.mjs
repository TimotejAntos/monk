// Makes the DEV secrets for the mock lock server: an Ed25519 key pair, a pepper, an enroll token and a cron secret.
// They go to .dev/ (git-ignored). The real server gets its own new secrets at go-live, never these.
// Run: node scripts/dev-keys.mjs   (does nothing if .dev/server.json exists; --force makes new ones)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, '.dev');
const file = path.join(dir, 'server.json');
if (fs.existsSync(file) && !process.argv.includes('--force')) {
  console.log(`[dev-keys] kept ${file}`);
  process.exit(0);
}
const b64 = (buf) => Buffer.from(buf).toString('base64');
const hex = (n) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString('hex');
const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const cfg = {
  note: 'DEV ONLY. Mock server secrets. Never use these for the real server.',
  signingKey: b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
  publicKey: b64(await crypto.subtle.exportKey('raw', pair.publicKey)),
  pepper: hex(32),
  enrollToken: hex(16),
  cronSecret: hex(16),
  partnerEmail: 'partner@example.test',
};
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
console.log(`[dev-keys] wrote ${file}`);
