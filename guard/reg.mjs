// Small Windows registry helper over reg.exe (no PowerShell). Used by the policy writer and the guard.
import { execFile } from 'node:child_process';

function run(args) {
  return new Promise((resolve) => {
    execFile('reg.exe', args, { windowsHide: true, maxBuffer: 8 << 20 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(stdout), err: String(stderr) });
    });
  });
}

// Reads a key and all its subkeys. Returns { 'Sub\Key': { name: { type, value } } } with paths relative to root.
const LONG = { HKCU: 'HKEY_CURRENT_USER', HKLM: 'HKEY_LOCAL_MACHINE' };
const longForm = (k) => k.replace(/^(HKCU|HKLM)(?=\\|$)/i, (m) => LONG[m.toUpperCase()]);

export async function readTree(root) {
  const r = await run(['query', root, '/s']);
  const prefix = longForm(root).toLowerCase();
  if (r.code !== 0) return {};
  const tree = {};
  let cur = null;
  for (const line of r.out.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!line.startsWith(' ')) {
      const full = line.trim();
      const rel = full.toLowerCase().startsWith(prefix) && full.length > prefix.length ? full.slice(prefix.length + 1) : '';
      cur = tree[rel] = tree[rel] || {};
      continue;
    }
    const m = /^ {4}(.+?) {4}(REG_\w+)(?: {4}(.*))?$/.exec(line);
    if (m && cur) cur[m[1] === '(Default)' ? '' : m[1]] = { type: m[2], value: parseValue(m[2], m[3] ?? '') };
  }
  return tree;
}

function parseValue(type, raw) {
  if (type === 'REG_DWORD' || type === 'REG_QWORD') return Number(raw);
  return raw;
}

export async function writeValue(key, name, type, value) {
  const data = type === 'REG_DWORD' ? String(Number(value)) : String(value);
  const r = await run(['add', key, '/v', name, '/t', type, '/d', data, '/f']);
  if (r.code !== 0) throw new Error(`reg add failed for ${key}\\${name}: ${r.err.trim()}`);
}

export async function deleteValue(key, name) {
  await run(['delete', key, '/v', name, '/f']);
}

export async function deleteTree(key) {
  await run(['delete', key, '/f']);
}
