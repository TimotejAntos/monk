// Removes the live Monk from this PC: guard task, browser rules, native host, DNS change, the ProgramData folder.
// Start it with uninstall.cmd (admin). The shield extension: remove it by hand in chrome://extensions and edge://extensions.
// The Supabase server and its log stay (the device simply goes silent; you get one "went silent" mail).
import fs from 'node:fs';
import * as P from './paths.mjs';
import { run, isAdmin, say, step, stopGuard, repairRights } from './sys.mjs';
import { expectedPolicies, LIVE_ROOT } from '../guard/policy.mjs';
import { deleteValue } from '../guard/reg.mjs';
import { resetDns } from '../guard/dns.mjs';

async function main() {
  if (!(await isAdmin())) { say('This needs admin. Start uninstall.cmd.'); process.exit(1); }
  const EXT_ID = fs.readFileSync(`${P.SRC}\\extension\\EXTENSION_ID.txt`, 'utf8').trim();

  step(1, 'Stop and remove the guard task');
  await run('schtasks.exe', ['/Delete', '/TN', P.TASK, '/F']);
  await stopGuard();

  step(2, 'Remove the browser rules');
  const exp = expectedPolicies({ extensionId: EXT_ID, forceInstall: true });
  for (const p of exp) await deleteValue(`${LIVE_ROOT}\\${p.key}`, p.name);
  say(`    ${exp.length} rules removed.`);

  step(3, 'Remove the shield native host');
  for (const key of P.HOST_KEYS) await run('reg.exe', ['delete', key, '/f']);

  step(4, 'Windows DNS back to automatic');
  await resetDns();

  step(5, `Remove ${P.DEST}`);
  await repairRights(P.DEST);
  try { fs.rmSync(P.DEST, { recursive: true, force: true }); say('    Removed.'); }
  catch (err) { say(`    Some files are in use (${err.code}). Restart the PC and run uninstall.cmd again.`); }

  say('\nMonk is removed. Now remove the shield by hand: chrome://extensions and edge://extensions -> Monk shield -> Remove.');
}

main().catch((err) => { console.error(`\nUninstall stopped: ${err.message}`); process.exitCode = 1; });
