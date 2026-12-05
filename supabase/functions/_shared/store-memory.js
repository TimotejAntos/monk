// In-memory store for the mock server and tests. Same interface as the Supabase store (store-supabase.js).
// Pass a `persist(snapshot)` function to keep data between runs (the mock server writes a JSON file).

export function createMemoryStore(initial = null, persist = null) {
  const db = initial || { devices: {}, locks: {}, codes: {}, events: [], allows: {}, meta: {} };
  const save = () => persist && persist(db);
  const copy = (x) => (x ? structuredClone(x) : null);
  return {
    snapshot: () => db,
    async listDevices() { return Object.values(db.devices).map(copy); },
    async getDevice(id) { return copy(db.devices[id]); },
    async putDevice(d) { db.devices[d.id] = copy(d); save(); },
    async getLatestLock(deviceId) {
      const mine = Object.values(db.locks).filter((l) => l.deviceId === deviceId);
      mine.sort((a, b) => b.startedAt - a.startedAt || (b.seq || 0) - (a.seq || 0));
      return copy(mine[0]);
    },
    async putLock(l) {
      const old = db.locks[l.id];
      db.meta.__lockSeq = (Number(db.meta.__lockSeq) || 0) + (old ? 0 : 1);
      db.locks[l.id] = { ...copy(l), seq: old ? old.seq : Number(db.meta.__lockSeq) };
      save();
    },
    async getCodeForLock(lockId) { return copy(db.codes[lockId]); },
    async putCode(c) { db.codes[c.lockId] = copy(c); save(); },
    async addEvent(e) { db.events.push(copy(e)); save(); },
    async listEvents(deviceId, limit = 20) {
      return db.events.filter((e) => e.deviceId === deviceId).sort((a, b) => b.at - a.at).slice(0, limit).map(copy);
    },
    async putAllow(a) { db.allows[a.id] = copy(a); save(); },
    async getAllowByTokenHash(h) { return copy(Object.values(db.allows).find((a) => a.tokenHash === h)); },
    async listAllowed(deviceId) {
      return Object.values(db.allows).filter((a) => a.deviceId === deviceId && a.approvedAt).map((a) => a.domain).sort();
    },
    async getMeta(k) { return db.meta[k] ?? null; },
    async putMeta(k, v) { db.meta[k] = v; save(); },
  };
}
