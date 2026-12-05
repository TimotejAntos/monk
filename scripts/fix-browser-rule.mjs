// One-off repair: remove AI rules learned for a whole browser ("app:Chrome") and put the notes
// they changed back to "miscellaneous". Prints counts only, never titles.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
const file = path.join(process.env.APPDATA, 'Monk', 'monk.db');
const db = new DatabaseSync(file);
const browsers = ['Chrome', 'Edge', 'Firefox', 'Brave', 'Opera', 'Vivaldi', 'Arc'];
for (const b of browsers) {
  const rule = db.prepare("SELECT category FROM learned_rules WHERE key = ? AND source = 'ai'").get(`app:${b}`);
  if (!rule) continue;
  db.prepare('DELETE FROM learned_rules WHERE key = ?').run(`app:${b}`);
  const r = db.prepare("UPDATE events SET category = 'miscellaneous' WHERE appName = ? AND (domain IS NULL OR domain = '') AND category = ? AND deviceId != 'demo'").run(b, rule.category);
  console.log(`removed rule app:${b} → ${rule.category}; ${r.changes} notes set back to miscellaneous`);
}
db.close();
