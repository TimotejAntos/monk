// Local MOCK lock server: the same rules as the Supabase edge function (monk-core.js), on 127.0.0.1 only.
// Emails never leave the PC: each one is saved as a JSON file in .mock-mail/ (the "partner's inbox").
// Data lives in .dev/mock-db.json. Dev only: POST /__dev/advance {ms} moves the server clock forward.
// Run: node server/mock-server.mjs   (port 5811, or MONK_MOCK_PORT)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMock } from './mock-app.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfgFile = path.join(root, '.dev', 'server.json');
if (!fs.existsSync(cfgFile)) {
  console.error('[mock] no .dev/server.json yet. Run: node scripts/dev-keys.mjs');
  process.exit(1);
}
const mock = await startMock({
  port: Number(process.env.MONK_MOCK_PORT || 5811),
  cfg: JSON.parse(fs.readFileSync(cfgFile, 'utf8')),
  dbFile: process.env.MONK_MOCK_DB || path.join(root, '.dev', 'mock-db.json'),
  mailDir: process.env.MONK_MAIL_DIR || path.join(root, '.mock-mail'),
  log: console.log,
});
console.log(`[mock] Monk lock server (MOCK) on ${mock.url}  mail -> .mock-mail/`);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => mock.close().then(() => process.exit(0)));
