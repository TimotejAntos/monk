// Local named pipe between the guard, the native host (Chrome shield) and the Monk app.
// One JSON message per line. A name is a pipe path or 'tcp:PORT' (127.0.0.1 only, never the network).
import net from 'node:net';

// The live guard runs as SYSTEM. A named pipe made by SYSTEM can refuse Tim's normal programs,
// so live uses a local-only TCP port. Dev uses a named pipe.
export const PIPE_LIVE = 'tcp:5812';
const tcpPort = (name) => { const m = /^tcp:(\d+)$/.exec(String(name)); return m ? Number(m[1]) : null; };
export const PIPE_DEV = '\\\\.\\pipe\\monk-guard-dev';

function lineReader(sock, onMessage) {
  let buf = '';
  sock.setEncoding('utf8');
  sock.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      onMessage(msg);
    }
    if (buf.length > 1 << 20) sock.destroy(); // no giant lines
  });
}

const sendOn = (sock) => (msg) => { if (!sock.destroyed) sock.write(JSON.stringify(msg) + '\n'); };

// onMessage(msg, conn) where conn = { send, role, sock }
export function servePipe(name, onMessage) {
  const conns = new Set();
  const server = net.createServer((sock) => {
    const conn = { sock, send: sendOn(sock), role: null };
    conns.add(conn);
    sock.on('close', () => conns.delete(conn));
    sock.on('error', () => conns.delete(conn));
    lineReader(sock, (msg) => {
      if (msg?.type === 'hello' && ['host', 'app'].includes(msg.role)) conn.role = msg.role;
      Promise.resolve(onMessage(msg, conn)).catch(() => {});
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    const ready = () => resolve({
      broadcast(role, msg) { for (const c of conns) if (c.role === role) c.send(msg); },
      count: (role) => [...conns].filter((c) => c.role === role).length,
      close: () => new Promise((r) => { for (const c of conns) c.sock.destroy(); server.close(() => r()); }),
    });
    const port = tcpPort(name);
    if (port) server.listen(port, '127.0.0.1', ready);
    else server.listen(name, ready);
  });
}

// Client. request(op, args) returns a promise for the matching reply.
export function connectPipe(name, { role, onMessage = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const port = tcpPort(name);
    const sock = port ? net.connect(port, '127.0.0.1') : net.connect(name);
    const waiting = new Map();
    let n = 0;
    sock.once('error', reject);
    sock.on('connect', () => {
      sock.removeListener('error', reject);
      sock.on('error', () => {});
      const send = sendOn(sock);
      if (role) send({ type: 'hello', role });
      lineReader(sock, (msg) => {
        if (msg?.type === 'res' && waiting.has(msg.id)) {
          waiting.get(msg.id)(msg);
          waiting.delete(msg.id);
        } else onMessage(msg);
      });
      sock.on('close', () => { for (const [, done] of waiting) done({ ok: false, error: 'Guard closed the line' }); waiting.clear(); });
      resolve({
        send,
        request(op, args = {}, timeoutMs = 15000) {
          const id = ++n;
          send({ type: 'req', id, op, args });
          return new Promise((done) => {
            waiting.set(id, done);
            setTimeout(() => { if (waiting.delete(id)) done({ ok: false, error: 'No answer from the guard' }); }, timeoutMs);
          });
        },
        close: () => sock.destroy(),
        sock,
      });
    });
  });
}
