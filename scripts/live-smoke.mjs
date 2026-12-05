// Smoke test of the LIVE lock server with a throwaway test device (stored in .live/smoke-device.json).
//   node scripts/live-smoke.mjs start          register a test device, check the signature, start a 5-min lock
//   node scripts/live-smoke.mjs unlock <CODE>  wrong code once, then the real code; the lock must end
// Afterwards delete the test device rows in Supabase (see MONK-SETUP.md).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerDevice, createServerClient } from '../guard/server-client.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = JSON.parse(fs.readFileSync(path.join(root, '.live', 'server.json'), 'utf8'));
const devFile = path.join(root, '.live', 'smoke-device.json');
const [cmd, arg] = process.argv.slice(2);
const ok = (c, msg) => { console.log(`${c ? 'PASS' : 'FAIL'} ${msg}`); if (!c) process.exitCode = 1; };

if (cmd === 'start') {
  const { deviceId, secret } = await registerDevice(server.serverUrl, server.enrollToken);
  fs.writeFileSync(devFile, JSON.stringify({ deviceId, secret }));
  ok(!!deviceId, `registered test device ${deviceId}`);
  const c = await createServerClient({ ...server, deviceId, secret });
  const s = await c.state();
  ok(s.lock === null, 'signed state checks out, no lock yet');
  const bad = await createServerClient({ ...server, deviceId, secret: 'ab'.repeat(24) });
  ok((await bad.call('GET', '/state')).status === 401, 'a wrong device secret is refused');
  const r = await c.call('POST', '/focus/start', { title: 'Smoke test', minutes: 5, sites: ['example.com'] });
  ok(r.ok && r.state?.lock?.title === 'Smoke test', `lock started, ends ${new Date(r.state?.lock?.endsAt).toISOString()}`);
  const shorter = await c.call('POST', '/focus/start', { title: 'again', minutes: 5 });
  ok(shorter.status === 409, 'a second lock is refused while one runs');
} else if (cmd === 'unlock') {
  const dev = JSON.parse(fs.readFileSync(devFile, 'utf8'));
  const c = await createServerClient({ ...server, ...dev });
  const wrong = await c.call('POST', '/unlock', { code: 'AAAA-AAAA' });
  ok(wrong.status === 403, `wrong code refused: ${wrong.error}`);
  const right = await c.call('POST', '/unlock', { code: arg });
  ok(right.ok && right.state?.lock === null, 'right code ends the lock');
  const again = await c.call('POST', '/unlock', { code: arg });
  ok(again.status === 409, 'the code does not work twice');
} else {
  console.log('Usage: node scripts/live-smoke.mjs start | unlock <CODE>');
}
