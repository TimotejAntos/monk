// Runs one SQL file on a Supabase project through the Supabase Management API.
//   node scripts/run-sql.mjs --ref <project ref> --file <path.sql> [--show]
//   node scripts/run-sql.mjs --ref <project ref> --sql "select 1" [--show]
// The access token comes from SUPABASE_ACCESS_TOKEN or from .live/supabase-token.txt (gitignored).
// It never prints the SQL (config.sql holds the private key). --show prints the result rows.
// In the file, __REF__ is replaced with the project ref.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const val = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
const ref = val('--ref');
const file = val('--file');
const inline = val('--sql');
if (!ref || !/^[a-z0-9]{20}$/.test(ref) || (!file && !inline)) {
  console.error('Usage: node scripts/run-sql.mjs --ref <20-letter project ref> (--file <path.sql> | --sql "<sql>") [--show]');
  process.exit(1);
}
const tokenFile = path.join(root, '.live', 'supabase-token.txt');
const token = (process.env.SUPABASE_ACCESS_TOKEN || (fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8') : '')).trim();
if (!token) { console.error('No access token. Put it in .live/supabase-token.txt or SUPABASE_ACCESS_TOKEN.'); process.exit(1); }

const query = (file ? fs.readFileSync(path.resolve(file), 'utf8') : inline).replaceAll('__REF__', ref);
const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify({ query }),
});
const text = await r.text();
if (!r.ok) {
  console.error(`[run-sql] FAILED (${r.status}): ${text.slice(0, 400)}`);
  process.exitCode = 1; // not process.exit(): that crashes Node on Windows right after a fetch
} else {
  let rows = [];
  try { rows = JSON.parse(text); } catch { /* not JSON */ }
  console.log(`[run-sql] OK: ${file ? path.basename(file) : 'inline query'} (${Array.isArray(rows) ? rows.length : 0} rows)`);
  if (args.includes('--show')) console.log(JSON.stringify(rows, null, 1));
}
