// Prints counts from the local database WITHOUT titles or URLs.
// Usage: node scripts/db-stats.mjs [minutesBack]
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import os from 'node:os';

const file = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Monk', 'monk.db');
const mins = Number(process.argv[2] || 60);
const since = Date.now() - mins * 60e3;
const db = new DatabaseSync(file, { readOnly: true });

const q = (sql, ...a) => db.prepare(sql).all(...a).map((r) => ({ ...r }));
console.log(`db: ${file}`);
console.log('notes (last', mins, 'min):', q(`SELECT COUNT(*) n, MIN(startedAt) first, MAX(endedAt) last FROM events WHERE deviceId != 'demo' AND endedAt > ?`, since)[0]);
console.log('by category:', q(`SELECT category, idle, COUNT(*) n, ROUND(SUM(endedAt - startedAt) / 60000.0, 1) min FROM events WHERE deviceId != 'demo' AND endedAt > ? GROUP BY category, idle ORDER BY min DESC`, since));
console.log('by app:', q(`SELECT appName, category, COUNT(*) n, ROUND(SUM(endedAt - startedAt) / 60000.0, 1) min, SUM(url IS NOT NULL) withUrl FROM events WHERE deviceId != 'demo' AND endedAt > ? GROUP BY appName, category ORDER BY min DESC LIMIT 15`, since));
console.log('longest note s:', q(`SELECT MAX(endedAt - startedAt) / 1000 s FROM events WHERE deviceId != 'demo' AND idle = 0 AND endedAt > ?`, since)[0].s);
console.log('overlaps:', q(`SELECT COUNT(*) n FROM events a JOIN events b ON a.id < b.id AND a.deviceId = b.deviceId AND a.deviceId != 'demo' AND a.startedAt < b.endedAt - 500 AND b.startedAt < a.endedAt - 500 WHERE a.endedAt > ?`, since)[0].n);
console.log('learned rules:', q('SELECT key, category FROM learned_rules'));
console.log('ai calls:', q('SELECT kind, COUNT(*) n, ROUND(SUM(costUsd), 5) usd, ROUND(AVG(ms)) avgMs FROM ai_calls GROUP BY kind'));
