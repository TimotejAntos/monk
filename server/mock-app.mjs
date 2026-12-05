// The MOCK lock server as a function, so tests and the CLI (mock-server.mjs) share it.
// Same rules as the Supabase edge function (monk-core.js). 127.0.0.1 only. Mail is saved as JSON files, never sent.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createLockServer, importSigningKey } from '../supabase/functions/_shared/monk-core.js';
import { createMemoryStore } from '../supabase/functions/_shared/store-memory.js';

// cfg = .dev/server.json content. dbFile/mailDir optional (memory only / no files when left out).
export async function startMock({ port = 0, cfg, dbFile = null, mailDir = null, log = () => {} }) {
  let offset = 0; // dev clock shift, so tests need not wait in real time
  const now = () => Date.now() + offset;
  const initial = dbFile && fs.existsSync(dbFile) ? JSON.parse(fs.readFileSync(dbFile, 'utf8')) : null;
  const store = createMemoryStore(initial, dbFile ? (db) => fs.writeFileSync(dbFile, JSON.stringify(db, null, 1)) : undefined);
  const mails = [];
  if (mailDir) fs.mkdirSync(mailDir, { recursive: true });
  let mailNo = mailDir ? fs.readdirSync(mailDir).length : 0;
  const mailer = {
    async send(m) {
      const mail = { ...m, at: new Date(now()).toISOString() };
      mails.push(mail);
      mailNo += 1;
      if (mailDir) fs.writeFileSync(path.join(mailDir, `${String(mailNo).padStart(4, '0')}-${Date.now()}.json`), JSON.stringify(mail, null, 2));
      log(`[mock-mail] to ${m.to}: ${m.subject}`);
    },
  };
  let base = '';
  const handle = createLockServer({
    store,
    mailer,
    now,
    config: {
      pepper: cfg.pepper,
      signingKey: await importSigningKey(cfg.signingKey),
      partnerEmail: cfg.partnerEmail,
      enrollToken: cfg.enrollToken,
      cronSecret: cfg.cronSecret,
      get publicUrl() { return base; },
      userName: 'Tim',
    },
  });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, base);
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
    if (url.pathname === '/__dev/advance' && req.method === 'POST') {
      offset += Number(body.ms) || 0;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ offset }));
      return;
    }
    try {
      const out = await handle({ method: req.method, path: url.pathname, headers: req.headers, body, query: Object.fromEntries(url.searchParams) });
      const html = out.type === 'text/html';
      res.writeHead(out.status, { 'content-type': html ? 'text/html; charset=utf-8' : 'application/json' });
      res.end(html ? String(out.body) : JSON.stringify(out.body));
    } catch (err) {
      res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: err.message }));
    }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  return {
    url: base,
    mails,
    advance: (ms) => { offset += ms; },
    close: () => new Promise((r) => server.close(() => r())),
  };
}
