// Checks the browser address reader on the open browser windows. Prints timing and shape only:
// never the address or the title. Run: node scripts/probe-url.mjs
import { openWindows } from 'get-windows';
import path from 'node:path';
import { BrowserUrlReader, isBrowser } from '../electron/browser-url.js';

const wins = (await openWindows()).filter((w) => isBrowser(path.basename(w.owner?.path || '')));
console.log(`browser windows: ${wins.length}`);
const r = new BrowserUrlReader();
r.start();
await new Promise((ok) => setTimeout(ok, 2500)); // PowerShell start-up
for (const w of wins.slice(0, 4)) {
  for (const timeout of [1500, 6000]) {
    const t0 = Date.now();
    const url = await r.read(w.id, `probe-${timeout}-${Math.random()}`, timeout);
    let shape = 'none';
    if (url) shape = url.startsWith('http') ? `url, domain length ${new URL(url).hostname.length}` : url.split(':')[0] + ':';
    console.log(`${path.basename(w.owner.path)}  timeout ${timeout} ms → ${Date.now() - t0} ms, ${shape}`);
  }
}
r.stop();
