// Screenshots of the UI in an invisible, offscreen Electron window (demo data only: no preload, so the
// page runs in its browser-preview mode). Works even when the real app window is hidden.
// Run: .electron-dist\electron.exe scripts\shoot.cjs <outDir>
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const out = process.argv[process.argv.length - 1];
const URL = 'http://localhost:5810/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const SHOTS = [
  { name: 'timeline-1x', js: `[...document.querySelectorAll('.tab')].find(t=>/Timeline/.test(t.textContent)).click()`, wait: 1500 },
  { name: 'timeline-half', js: `(async()=>{const z=[...document.querySelectorAll('.tl-zoom .icon-btn')][0]; z.click(); await new Promise(r=>setTimeout(r,300)); z.click(); })()`, wait: 1500 },
  { name: 'timeline-mixed', js: `(async()=>{const g=document.querySelector('.tl-block.is-group'); const r=g.getBoundingClientRect(); g.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientY:r.top+10,pointerId:1})); document.querySelector('.tl-track').dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0,clientY:r.top+10,pointerId:1})); })()`, wait: 1500 },
  { name: 'reports', js: `(async()=>{document.querySelector('.panel .icon-btn')?.click(); document.querySelectorAll('.tl-zoom .icon-btn')[1]?.click(); [...document.querySelectorAll('.tab')].find(t=>/Reports/.test(t.textContent)).click(); await new Promise(r=>setTimeout(r,700)); document.querySelector('.rep-make')?.click(); })()`, wait: 2500 },
  { name: 'preferences', js: `[...document.querySelectorAll('.tab')].find(t=>/Preferences/.test(t.textContent)).click()`, wait: 1500 },
];

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({ width: 1440, height: 900, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
  win.webContents.setFrameRate(30);
  await win.loadURL(URL);
  await wait(1500);
  for (const s of SHOTS) {
    await win.webContents.executeJavaScript(s.js).catch((e) => console.error(s.name, e.message));
    await wait(s.wait);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(out, `${s.name}.png`), img.toPNG());
    console.log('saved', s.name);
  }
  app.quit();
});
