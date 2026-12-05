// Small Windows helpers for the installer (no -EncodedCommand anywhere).
import { execFile } from 'node:child_process';

export function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 8 << 20, ...opts }, (err, out, errOut) =>
      resolve({ ok: !err, code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(out || ''), err: String(errOut || '') }));
  });
}

export async function isAdmin() {
  return (await run('net.exe', ['session'])).ok;
}

export const say = (s = '') => console.log(s);
export const step = (n, s) => console.log(`\n[${n}] ${s}`);

// Makes an old Monk folder usable again for an admin, even when its files lost all their rights:
// admins take ownership of everything, then every file and folder takes its rights from its parent again.
// install.mjs locks the rights down again at the end.
export async function repairRights(dir) {
  const fs = await import('node:fs');
  if (!fs.existsSync(dir)) return { ok: true };
  const t = await run('takeown.exe', ['/F', dir, '/A', '/R', '/D', 'Y']);
  const r = await run('icacls.exe', [dir, '/reset', '/T', '/C', '/Q']);
  return { ok: t.ok && r.ok, err: `${t.err}${t.ok ? '' : t.out}${r.err}` };
}

// Stops every running Monk guard (the task and any stray node process running guard.mjs).
export async function stopGuard() {
  await run('schtasks.exe', ['/End', '/TN', 'Monk\\Guard']);
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*ProgramData\\Monk\\app\\guard\\guard.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"]);
}
