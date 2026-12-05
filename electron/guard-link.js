// The Monk app's line to the guard. The app never talks to the lock server itself:
// the guard holds the device secret and checks the server signatures.
// No guard running = the Lock screen shows demo data and says so.
import { connectPipe, PIPE_DEV, PIPE_LIVE } from '../guard/pipe.mjs';

// The installed guard (live, 127.0.0.1:5812) first, then a dev guard. MONK_GUARD_PIPE picks one.
export function createGuardLink(names = process.env.MONK_GUARD_PIPE ? [process.env.MONK_GUARD_PIPE] : [PIPE_LIVE, PIPE_DEV]) {
  let line = null;
  let connecting = null;

  async function get() {
    if (line && !line.sock.destroyed) return line;
    if (!connecting) {
      connecting = (async () => {
        for (const n of names) {
          try {
            const l = await connectPipe(n, { role: 'app' });
            line = l;
            l.sock.on('close', () => { line = null; });
            return l;
          } catch { /* try the next one */ }
        }
        return null;
      })().finally(() => { connecting = null; });
    }
    return connecting;
  }

  const OPS = new Set(['status', 'start', 'extend', 'softBegin', 'softCancel', 'softEnd', 'unlock', 'allow']);

  return {
    async request(op, args) {
      if (!OPS.has(op)) return { ok: false, error: 'Unknown request' };
      const l = await get();
      if (!l) return { ok: false, offline: true, error: 'The Monk guard is not running' };
      return l.request(op, args && typeof args === 'object' ? args : {});
    },
    close() { line?.close(); },
  };
}
