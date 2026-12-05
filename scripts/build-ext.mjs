// Builds the extension's static porn rules from extension/lists/porn-seed.txt.
// Run: node scripts/build-ext.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSeedRules, normalizeDomain } from '../extension/lib/rules.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'extension', 'lists', 'porn-seed.txt');
const out = path.join(root, 'extension', 'rules', 'porn_seed.json');
const lines = fs.readFileSync(src, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const bad = lines.filter((l) => !normalizeDomain(l));
if (bad.length) { console.error('[build-ext] not domains:', bad); process.exit(1); }
const rules = buildSeedRules(lines);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(rules, null, 1));
console.log(`[build-ext] ${lines.length} domains -> ${rules.length} rules in ${path.relative(root, out)}`);
