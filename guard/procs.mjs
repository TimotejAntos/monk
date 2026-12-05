// Windows process tools for the guard. No PowerShell -EncodedCommand anywhere.
// list(): tasklist (fast, every 5 s). details(): a PowerShell -File script for product names (every 30 s),
// so a renamed browser (firefox.exe renamed to notes.exe) is still found.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

function run(file, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout, maxBuffer: 16 << 20 }, (err, stdout) => resolve({ ok: !err, out: String(stdout || '') }));
  });
}

// [{ name: 'chrome.exe', pid: 123 }]
export async function listProcesses() {
  const r = await run('tasklist.exe', ['/FO', 'CSV', '/NH']);
  const out = [];
  for (const line of r.out.split(/\r?\n/)) {
    const m = /^"([^"]+)","(\d+)"/.exec(line);
    if (m) out.push({ name: m[1].toLowerCase(), pid: Number(m[2]) });
  }
  return out;
}

// [{ name, pid, product, company, path }] for processes that have a file on disk.
export async function processDetails() {
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'procinfo.ps1')], 30000);
  try {
    const rows = JSON.parse(r.out || '[]');
    return (Array.isArray(rows) ? rows : [rows]).map((x) => ({
      name: String(x.Name || '').toLowerCase() + '.exe', pid: x.Id, product: x.Product || '', company: x.Company || '', path: x.Path || '',
    }));
  } catch {
    return [];
  }
}

export async function killPid(pid) {
  return (await run('taskkill.exe', ['/PID', String(pid), '/T', '/F'])).ok;
}

export async function serviceRunning(name) {
  const r = await run('sc.exe', ['query', name]);
  return r.ok && /STATE\s+:\s+4\s+RUNNING/.test(r.out);
}
