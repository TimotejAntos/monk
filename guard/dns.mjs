// Monk DNS wall: free Cloudflare for Families (1.1.1.3 / 1.0.0.3). No account, no cost.
// check(): every connected adapter uses the family servers AND a known adult name really resolves to 0.0.0.0.
// repair(): sets the family servers again (needs admin; the guard service has it).
import { execFile } from 'node:child_process';
import dns from 'node:dns';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FAMILY_V4 = ['1.1.1.3', '1.0.0.3'];
export const FAMILY_V6 = ['2606:4700:4700::1113', '2606:4700:4700::1003'];
const PROBE = 'pornhub.com'; // a name lookup only; no page is opened

function ps(file, args = []) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, file), ...args],
      { windowsHide: true, timeout: 30000 }, (err, out) => resolve({ ok: !err, out: String(out || '') }));
  });
}

// rows: [{ Index, Alias, Family: 'v4'|'v6', Servers: [] }] -> adapters that do not use the family DNS
export function badAdapters(rows) {
  const bad = [];
  for (const r of rows) {
    const servers = (r.Servers || []).map(String);
    const want = r.Family === 'v4' ? FAMILY_V4 : FAMILY_V6;
    // no IPv6 DNS (or only Windows' fec0::ffff placeholders) is fine
    if (r.Family === 'v6' && servers.every((s) => /^fec0:0:0:ffff::[123]$/i.test(s))) continue;
    if (!servers.length || servers.some((s) => !want.includes(s))) bad.push(`${r.Alias} (${r.Family}: ${servers.join(', ') || 'automatic'})`);
  }
  return bad;
}

export async function adapterRows() {
  const r = await ps('dnsinfo.ps1');
  try {
    const rows = JSON.parse(r.out || '[]');
    return Array.isArray(rows) ? rows : [rows];
  } catch {
    return [];
  }
}

export async function probeBlocked() {
  try {
    const { address } = await dns.promises.lookup(PROBE, { family: 4 });
    return address === '0.0.0.0';
  } catch {
    return true; // no answer at all = not reachable either
  }
}

export async function checkDns() {
  const [rows, blocked] = await Promise.all([adapterRows(), probeBlocked()]);
  const bad = badAdapters(rows);
  if (!rows.length) bad.push('no network adapter found');
  if (!blocked) bad.push('adult test name is not blocked');
  return { ok: bad.length === 0, bad, blocked };
}

export async function repairDns() {
  return (await ps('dnsset.ps1')).ok;
}

export async function resetDns() {
  return (await ps('dnsset.ps1', ['-Reset'])).ok;
}
