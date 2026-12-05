// Asks the running Monk guard for its status (mode, server online, walls).
//   node scripts/monk-status.mjs
import { connectPipe } from '../guard/pipe.mjs';

try {
  const link = await connectPipe('tcp:5812', { role: 'app' });
  const r = await link.request('status');
  link.close();
  const s = r.status;
  console.log(JSON.stringify({ mode: s.mode, paused: s.devEscape, online: s.online, walls: s.walls, lock: s.lock?.title || null }, null, 1));
  const off = Object.entries(s.walls || {}).filter(([, on]) => !on).map(([k]) => k);
  console.log(off.length ? `NOT OK: these walls are off: ${off.join(', ')}` : 'OK: all walls are on.');
} catch (err) {
  console.log(`The guard does not answer (${err.message}). Is Monk installed and the guard started?`);
  process.exitCode = 1;
}
