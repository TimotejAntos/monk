// Monk native messaging host ("com.monk.host"). Chrome/Edge start it for the Monk shield extension.
// It only passes messages: extension (stdin/stdout, 4-byte length + JSON) <-> guard (named pipe, JSON lines).
// Pipe name: MONK_PIPE env, else the live pipe.
import { connectPipe, PIPE_LIVE } from './pipe.mjs';

const PIPE = process.env.MONK_PIPE || PIPE_LIVE; // live: 127.0.0.1:5812
let guard = null;
const queue = [];

function writeFrame(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([head, body]));
}

async function connect() {
  try {
    guard = await connectPipe(PIPE, { role: 'host', onMessage: (msg) => { if (msg?.type === 'state') writeFrame(msg); } });
    guard.sock.on('close', () => { guard = null; setTimeout(connect, 3000); });
    while (queue.length) guard.send(queue.shift());
  } catch {
    guard = null;
    setTimeout(connect, 3000); // guard not running yet; the extension keeps its last state
  }
}

let buf = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= 4) {
    const len = buf.readUInt32LE(0);
    if (len > 1 << 20) process.exit(1); // Chrome never sends this much
    if (buf.length < 4 + len) break;
    let msg = null;
    try { msg = JSON.parse(buf.subarray(4, 4 + len).toString('utf8')); } catch { /* skip */ }
    buf = buf.subarray(4 + len);
    if (!msg) continue;
    if (guard) guard.send(msg);
    else if (queue.length < 20) queue.push(msg);
  }
});
process.stdin.on('end', () => process.exit(0)); // Chrome closed the port
connect();
