// Supabase store: the same interface as store-memory.js, on the monk_ tables
// (supabase/migrations/20261205000000_monk.sql). Used only inside the edge function, with the service role.
// Live in "AI Stuff" since 2026-12-05; smoke-tested with scripts/live-smoke.mjs.

const dev = (r) => r && { id: r.id, secretHash: r.secret_hash, createdAt: r.created_at, lastSeen: r.last_seen, lockoutUntil: r.lockout_until, silentMailed: r.silent_mailed };
const devRow = (d) => ({ id: d.id, secret_hash: d.secretHash, created_at: d.createdAt, last_seen: d.lastSeen, lockout_until: d.lockoutUntil ?? null, silent_mailed: Boolean(d.silentMailed) });
const lock = (r) => r && {
  id: r.id, deviceId: r.device_id, status: r.status, title: r.title, startedAt: r.started_at, plannedMin: r.planned_min, addedMin: r.added_min,
  endsAt: r.ends_at, endedAt: r.ended_at, sites: r.sites || [], topics: r.topics || [], apps: r.apps || [], softBeganAt: r.soft_began_at,
};
const lockRow = (l) => ({
  id: l.id, device_id: l.deviceId, status: l.status, title: l.title, started_at: l.startedAt, planned_min: l.plannedMin, added_min: l.addedMin,
  ends_at: l.endsAt, ended_at: l.endedAt ?? null, sites: l.sites, topics: l.topics, apps: l.apps, soft_began_at: l.softBeganAt ?? null,
});

export function createSupabaseStore(sb) {
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  return {
    async listDevices() { return must(await sb.from('monk_devices').select('*')).map(dev); },
    async getDevice(id) { return dev(must(await sb.from('monk_devices').select('*').eq('id', id).maybeSingle())); },
    async putDevice(d) { must(await sb.from('monk_devices').upsert(devRow(d))); },
    async getLatestLock(deviceId) {
      return lock(must(await sb.from('monk_locks').select('*').eq('device_id', deviceId).order('started_at', { ascending: false }).order('seq', { ascending: false }).limit(1).maybeSingle()));
    },
    async putLock(l) { must(await sb.from('monk_locks').upsert(lockRow(l))); },
    async getCodeForLock(lockId) {
      const r = must(await sb.from('monk_codes').select('*').eq('lock_id', lockId).maybeSingle());
      return r && { lockId: r.lock_id, hash: r.hash, tries: r.tries, usedAt: r.used_at };
    },
    async putCode(c) { must(await sb.from('monk_codes').upsert({ lock_id: c.lockId, hash: c.hash, tries: c.tries, used_at: c.usedAt ?? null })); },
    async addEvent(e) { must(await sb.from('monk_events').insert({ device_id: e.deviceId, at: e.at, kind: e.kind, detail: e.detail, told: e.told })); },
    async listEvents(deviceId, limit = 20) {
      return must(await sb.from('monk_events').select('*').eq('device_id', deviceId).order('at', { ascending: false }).limit(limit))
        .map((r) => ({ deviceId: r.device_id, at: r.at, kind: r.kind, detail: r.detail, told: r.told }));
    },
    async putAllow(a) {
      must(await sb.from('monk_allow_requests').upsert({
        id: a.id, device_id: a.deviceId, domain: a.domain, token_hash: a.tokenHash, requested_at: a.requestedAt, approved_at: a.approvedAt ?? null,
      }));
    },
    async getAllowByTokenHash(h) {
      const r = must(await sb.from('monk_allow_requests').select('*').eq('token_hash', h).maybeSingle());
      return r && { id: r.id, deviceId: r.device_id, domain: r.domain, tokenHash: r.token_hash, requestedAt: r.requested_at, approvedAt: r.approved_at };
    },
    async listAllowed(deviceId) {
      return must(await sb.from('monk_allow_requests').select('domain').eq('device_id', deviceId).not('approved_at', 'is', null)).map((r) => r.domain).sort();
    },
    async getMeta(k) { return must(await sb.from('monk_meta').select('value').eq('key', k).maybeSingle())?.value ?? null; },
    async putMeta(k, v) { must(await sb.from('monk_meta').upsert({ key: k, value: v })); },
  };
}
