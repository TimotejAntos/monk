// Dev helper: drive the running app through its debug port (start it with --remote-debugging-port=9334).
//   node scripts/cdp.mjs eval "<js expression>"
//   node scripts/cdp.mjs shot out.png
const port = process.env.CDP_PORT || 9334;
const [cmd, arg] = process.argv.slice(2);

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
// CDP_NUDGE=1 picks the "is this a distraction?" window, CDP_WIDGET=1 the floating bar; default: the main window.
const hash = process.env.CDP_NUDGE === '1' ? '#nudge' : process.env.CDP_WIDGET === '1' ? '#widget' : '';
const page = targets.find((t) => t.type === 'page' && /localhost:5810|index\.html/.test(t.url) && (new URL(t.url).hash || '') === hash);
if (!page) throw new Error('Monk page not found');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

if (cmd === 'eval') {
  const res = await send('Runtime.evaluate', { expression: arg, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify(res.result?.result?.value ?? res.result, null, 1));
} else if (cmd === 'shot') {
  // Optional size: node scripts/cdp.mjs shot out.png 1000 760
  const [w, h] = process.argv.slice(4).map(Number);
  if (w && h) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    // Resizing restarts reveal animations (PeakChart takes ~3.5 s); CDP_WAIT=4000 waits them out.
    await new Promise((r) => setTimeout(r, Number(process.env.CDP_WAIT || 700)));
  }
  const res = await send('Page.captureScreenshot', { format: 'png' });
  if (w && h) await send('Emulation.clearDeviceMetricsOverride');
  const fs = await import('node:fs');
  fs.writeFileSync(arg, Buffer.from(res.result.data, 'base64'));
  console.log('saved', arg);
}
ws.close();
