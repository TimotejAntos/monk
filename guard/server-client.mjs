// Talks to the lock server (mock in dev, Supabase later) and checks every state signature.
// A state with a bad signature is refused, so a fake server cannot unlock the PC.
import { importVerifyKey, verifySigned } from '../supabase/functions/_shared/monk-core.js';

export async function registerDevice(url, enrollToken) {
  const r = await fetch(`${url}/device/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enroll: enrollToken }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `register failed: ${r.status}`);
  return body; // { deviceId, secret }
}

// cfg: { serverUrl, deviceId, secret, publicKey (base64 raw Ed25519) }
export async function createServerClient(cfg, { timeoutMs = 8000 } = {}) {
  const key = await importVerifyKey(cfg.publicKey);
  const auth = `Bearer ${cfg.deviceId}:${cfg.secret}`;

  async function call(method, path, body) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(`${cfg.serverUrl}${path}`, {
        method,
        headers: { authorization: auth, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl.signal,
      });
      const data = await r.json().catch(() => ({}));
      let state = null;
      if (data && typeof data.payload === 'string') {
        state = await verifySigned(key, data);
        if (!state) throw new Error('Bad signature from the server. Refused.');
        if (state.deviceId !== cfg.deviceId) throw new Error('State is for another device. Refused.');
      }
      return { status: r.status, ok: r.ok, state, error: r.ok ? null : data.error || `HTTP ${r.status}`, body: state ? null : data };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    call,
    async state() {
      const r = await call('GET', '/state');
      if (!r.state) throw new Error(r.error || 'No state');
      return r.state;
    },
    // a verified state from disk (last known; used when offline after a restart)
    verify: (signed) => verifySigned(key, signed),
  };
}
