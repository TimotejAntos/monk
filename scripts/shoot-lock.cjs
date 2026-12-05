// Screenshots of the Lock screen from the built files (dist/), in an invisible offscreen window.
// Demo data only: no preload, so the page runs in its browser-preview mode.
// Run: npm run build, then .electron-dist\electron.exe scripts\shoot-lock.cjs <outDir>
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const out = process.argv[process.argv.length - 1];
const URL = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (sel, text) => `(() => { const el = [...document.querySelectorAll('${sel}')].find((e) => ${text ? `/${text}/.test(e.textContent)` : 'true'}); el && el.click(); return !!el; })()`;

const SHOTS = [
  { name: 'lock-running', js: 'true', wait: 1600 },
  { name: 'lock-grow', js: click('.btn-violet', 'Make it longer'), wait: 1200 },
  { name: 'lock-soft-end', js: click('.btn-ghost', 'End early'), wait: 1500 },
  { name: 'lock-code', js: `(async () => { ${click('.round-btn')}; await new Promise((r) => setTimeout(r, 300)); ${click('.lk-link')}; })()`, wait: 1200 },
];

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({ width: 1440, height: 900, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
  win.webContents.setFrameRate(30);
  const save = async (name) => { fs.writeFileSync(path.join(out, `${name}.png`), (await win.webContents.capturePage()).toPNG()); console.log('saved', name); };
  await win.loadURL(URL);
  await wait(1500);
  for (const s of SHOTS) {
    await win.webContents.executeJavaScript(s.js).catch((e) => console.error(s.name, e.message));
    await wait(s.wait);
    await save(`${s.name}-1440`);
  }
  // the start screen: #lock-idle opens the Lock page with no running session
  await win.webContents.executeJavaScript(`location.hash = 'lock-idle'; location.reload(); true`).catch(() => {});
  await wait(2000);
  await save('lock-start-1440');
  win.setContentSize(1100, 900);
  await wait(1200);
  await save('lock-start-1100');
  await win.webContents.executeJavaScript(`location.hash = ''; location.reload(); true`).catch(() => {});
  await wait(2000);
  await save('lock-running-1100');
  app.quit();
});
