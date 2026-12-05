// Starts Monk.
//   npm run app            UI dev server (Vite, port 5810) + the app. Reuses port 5810 if something already serves it.
//   npm run app -- --debug the same, plus debug port 9334 (for scripts/cdp.mjs) and no window titles in the log
//   npm run track          no window, prints every note to the console
//   npm start              builds the screen, then runs the app without the dev server
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5810;
const args = process.argv.slice(2);
const TRACK = args.includes('--track');
const PROD = args.includes('--prod');

// No shell: the folder name has a space in it. Run Vite's JS with this Node, and Electron's own exe.
const VITE_JS = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

// Electron's exe. On 2026-11-17 the copy in node_modules got stuck (Avast removed it and the name stays
// locked), so a clean copy from Electron's own download cache lives in .electron-dist. Use it if present.
function electronExe() {
  const local = path.join(root, '.electron-dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  if (fs.existsSync(local)) return local;
  return createRequire(path.join(root, 'package.json'))('electron');
}
const ELECTRON_EXE = electronExe();

// Vite's "localhost" can be IPv4 or IPv6 (::1), so check both.
const portOn = (host) =>
  new Promise((resolve) => {
    const s = net.connect(PORT, host);
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
  });
const portOpen = async () => (await portOn('127.0.0.1')) || (await portOn('::1'));

const children = [];
const run = (cmd, cmdArgs) => {
  const c = spawn(cmd, cmdArgs, { cwd: root, stdio: 'inherit' });
  children.push(c);
  return c;
};
const stopAll = (code = 0) => {
  for (const c of children) if (!c.killed) c.kill();
  process.exit(code);
};
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

let electronArgs;
if (TRACK) {
  electronArgs = ['.', '--track-only'];
} else if (PROD) {
  const b = spawnSync(process.execPath, [VITE_JS, 'build'], { cwd: root, stdio: 'inherit' });
  if (b.status !== 0) process.exit(b.status || 1);
  electronArgs = ['.'];
} else {
  if (await portOpen()) {
    console.log(`[app] Port ${PORT} is already serving the UI. Reusing it.`);
  } else {
    const vite = run(process.execPath, [VITE_JS, '--port', String(PORT), '--strictPort']);
    vite.on('exit', (code) => {
      console.log(`[app] UI server stopped (code ${code}).`);
      stopAll(code || 0);
    });
    for (let i = 0; i < 120 && !(await portOpen()); i++) await new Promise((r) => setTimeout(r, 250));
    if (!(await portOpen())) {
      console.error(`[app] The UI server did not start on port ${PORT}.`);
      stopAll(1);
    }
  }
  electronArgs = ['.', '--dev'];
}

// MONK_DEBUG_PORT=9334 lets scripts/cdp.mjs look at the window (for checks and screenshots).
if (args.includes('--debug')) {
  process.env.MONK_DEBUG_PORT ||= '9334';
  process.env.MONK_HIDE_TITLES = '1';
}
const debug = process.env.MONK_DEBUG_PORT ? [`--remote-debugging-port=${process.env.MONK_DEBUG_PORT}`] : [];
const electron = run(ELECTRON_EXE, [...electronArgs, ...debug]);
electron.on('exit', (code, signal) => {
  console.log(`[app] Monk closed (code ${code}${signal ? `, ${signal}` : ''}).`);
  stopAll(code || 0);
});
