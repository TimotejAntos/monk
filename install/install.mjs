// Monk LIVE installer. Start it with install.cmd (that asks Windows for admin first).
//
// What it does, in order:
//   1. stops an old Monk guard (a reinstall is safe)
//   2. copies the guard to C:\ProgramData\Monk\app and the shield extension to C:\ProgramData\Monk\shield
//   3. registers this PC with the live lock server (once; a reinstall keeps the same device)
//   4. browser rules (Chrome + Edge policies): no private windows, no guest, family DNS, safe search
//   5. Windows DNS = free Cloudflare family filter (1.1.1.3 / 1.0.0.3)
//   6. the shield's native host (the line from Chrome/Edge to the guard)
//   7. folder rights: only SYSTEM and admins can change anything; the device secret is admin-only
//   8. waits while Tim loads the shield in Chrome and Edge, then starts the guard task (SYSTEM, at boot, every 5 min)
//
// Escape hatch: monk-pause.cmd (guard closes nothing) / monk-resume.cmd. Full removal: uninstall.cmd.
// Test without admin: node install/install.mjs --test-files <empty dir>   (files only: no registry, DNS, task or server)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import * as P from './paths.mjs';
import { run, isAdmin, say, step, stopGuard, repairRights } from './sys.mjs';

const args = process.argv.slice(2);
const testDir = args.includes('--test-files') ? path.resolve(args[args.indexOf('--test-files') + 1]) : null;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const NODE = process.execPath;
const EXT_ID = fs.readFileSync(path.join(P.SRC, 'extension', 'EXTENSION_ID.txt'), 'utf8').trim();

// In test mode every path moves under the test folder.
const D = testDir
  ? Object.fromEntries(['DEST', 'APP', 'SHIELD', 'HOST', 'GUARD_CFG', 'ESCAPE_FILE'].map((k) => [k, P[k].replace(P.DEST, testDir)]))
  : P;

export function taskXml({ node, guardScript, config, workDir }) {
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Monk guard: keeps the porn block and focus locks on.</Description></RegistrationInfo>
  <Triggers>
    <BootTrigger><Enabled>true</Enabled></BootTrigger>
    <LogonTrigger><Enabled>true</Enabled></LogonTrigger>
    <TimeTrigger>
      <Repetition><Interval>PT5M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
      <StartBoundary>2026-01-01T00:00:00</StartBoundary>
      <Enabled>true</Enabled>
    </TimeTrigger>
  </Triggers>
  <Principals><Principal id="Author"><UserId>S-1-5-18</UserId><RunLevel>HighestAvailable</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
    <RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${node}</Command>
      <Arguments>"${guardScript}" --config "${config}"</Arguments>
      <WorkingDirectory>${workDir}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
}

function copyFiles() {
  fs.mkdirSync(D.DEST, { recursive: true });
  fs.rmSync(D.APP, { recursive: true, force: true });
  fs.rmSync(D.SHIELD, { recursive: true, force: true });
  fs.cpSync(path.join(P.SRC, 'guard'), path.join(D.APP, 'guard'), { recursive: true, filter: (s) => !s.includes(`${path.sep}host`) });
  fs.cpSync(path.join(P.SRC, 'supabase', 'functions', '_shared'), path.join(D.APP, 'supabase', 'functions', '_shared'), { recursive: true });
  // Chrome refuses folders that start with "_" in a hand-loaded extension; the test door (dev.flag) never ships.
  fs.cpSync(path.join(P.SRC, 'extension'), D.SHIELD, {
    recursive: true,
    filter: (s) => { const b = path.basename(s); return !(b.startsWith('_') || b === 'dev.flag'); },
  });
}

function writeHostFiles() {
  fs.mkdirSync(D.HOST, { recursive: true });
  const bat = path.join(D.HOST, 'monk-host.bat');
  fs.writeFileSync(bat, `@echo off\r\nrem Monk native host: Chrome/Edge start this for the Monk shield.\r\n"${NODE}" "${path.join(D.APP, 'guard', 'native-host.mjs')}" %*\r\n`);
  const manifest = path.join(D.HOST, `${P.HOST_NAME}.json`);
  fs.writeFileSync(manifest, JSON.stringify({
    name: P.HOST_NAME,
    description: 'Monk guard bridge for the Monk shield extension',
    path: bat,
    type: 'stdio',
    allowed_origins: [`chrome-extension://${EXT_ID}/`],
  }, null, 2));
  return manifest;
}

async function makeConfig() {
  const server = JSON.parse(fs.readFileSync(path.join(P.LIVE_DIR, 'server.json'), 'utf8'));
  let old = null;
  try { old = JSON.parse(fs.readFileSync(D.GUARD_CFG, 'utf8')); } catch { /* first install */ }
  let deviceId = old?.deviceId, secret = old?.secret;
  if (old?.serverUrl !== server.serverUrl) deviceId = secret = undefined;
  if (!deviceId) {
    if (testDir) { deviceId = 'test0000test0000'; secret = 'ab'.repeat(24); }
    else {
      const { registerDevice } = await import('../guard/server-client.mjs');
      ({ deviceId, secret } = await registerDevice(server.serverUrl, server.enrollToken));
      say(`    New device registered: ${deviceId}`);
    }
  } else say(`    Same device as before: ${deviceId}`);
  // the pause key: Tim keeps it in monk\.live\escape.key; pause.cmd copies it in
  const escFile = path.join(P.LIVE_DIR, 'escape.key');
  if (!fs.existsSync(escFile)) fs.writeFileSync(escFile, crypto.randomBytes(24).toString('hex'));
  const escape = fs.readFileSync(escFile, 'utf8').trim();
  const cfg = {
    note: 'LIVE Monk guard config. Written by install.mjs. Admin-only file.',
    serverUrl: server.serverUrl, deviceId, secret, publicKey: server.publicKey,
    pipe: 'tcp:5812', mode: 'enforce',
    extensionId: EXT_ID, policyRoot: 'HKLM\\SOFTWARE\\Policies', allowLivePolicies: true, manageDns: true,
    stateFile: path.join(D.DEST, 'guard-state.json'), logFile: path.join(D.DEST, 'guard.log'),
    devEscapeFile: D.ESCAPE_FILE, devEscapeHash: sha(escape),
  };
  fs.writeFileSync(D.GUARD_CFG, JSON.stringify(cfg, null, 2));
  return cfg;
}

async function lockDownRights() {
  const SYSTEM = '*S-1-5-18', ADMINS = '*S-1-5-32-544', USERS = '*S-1-5-32-545';
  // 1. the top folder only: SYSTEM + admins full, Users read (inherited by everything inside)
  const r1 = await run('icacls.exe', [D.DEST, '/inheritance:r', '/grant:r', `${SYSTEM}:(OI)(CI)F`, `${ADMINS}:(OI)(CI)F`, `${USERS}:(OI)(CI)RX`, '/C', '/Q']);
  // 2. everything inside: drop own rights, take the top folder's (files need this; (OI)(CI) on a file grants nothing)
  const r2 = await run('icacls.exe', [path.join(D.DEST, '*'), '/reset', '/T', '/C', '/Q']);
  // 3. the device secret: SYSTEM + admins only
  const r3 = await run('icacls.exe', [D.GUARD_CFG, '/inheritance:r', '/grant:r', `${SYSTEM}:F`, `${ADMINS}:F`, '/C', '/Q']);
  if (!r1.ok || !r2.ok || !r3.ok) throw new Error(`icacls failed: ${r1.err || r2.err || r3.err}`);
  // 4. check: normal users must be able to read the shield (Chrome runs without admin)
  const chk = await run('icacls.exe', [path.join(D.SHIELD, 'manifest.json')]);
  if (!/BUILTIN\\Users:\(I\)\(RX\)/i.test(chk.out)) throw new Error(`the shield is not readable for normal users:\n${chk.out}`);
}

async function guardStatus() {
  const { connectPipe } = await import('../guard/pipe.mjs');
  for (let i = 0; i < 15; i++) {
    try {
      const l = await connectPipe('tcp:5812', { role: 'app' });
      const r = await l.request('status');
      l.close();
      if (r.ok) return r.status;
    } catch { /* not up yet */ }
    await new Promise((res) => setTimeout(res, 2000));
  }
  return null;
}

async function main() {
  say('Monk installer');
  if (testDir) {
    say(`TEST MODE: files only, into ${testDir}. No registry, no DNS, no task, no server.`);
    copyFiles();
    await makeConfig();
    writeHostFiles();
    fs.writeFileSync(path.join(D.DEST, 'monk-guard-task.xml'), Buffer.from('\ufeff' + taskXml({ node: NODE, guardScript: path.join(D.APP, 'guard', 'guard.mjs'), config: D.GUARD_CFG, workDir: D.DEST }), 'utf16le'));
    say('Done (test files).');
    return;
  }
  if (!(await isAdmin())) {
    say('This needs admin. Start install.cmd (it asks Windows for admin).');
    process.exit(1);
  }

  step(1, 'Stop an old Monk guard');
  await stopGuard();

  step(2, `Copy the guard and the shield to ${P.DEST}`);
  const fixedOld = await repairRights(P.DEST);
  if (!fixedOld.ok) say(`    Note: could not reset all old rights: ${fixedOld.err.trim().slice(0, 300)}`);
  copyFiles();

  step(3, 'Register this PC with the lock server');
  const cfg = await makeConfig();

  step(4, 'Browser rules (Chrome + Edge)');
  const { expectedPolicies, repairPolicies, LIVE_ROOT } = await import('../guard/policy.mjs');
  const fixed = await repairPolicies(LIVE_ROOT, expectedPolicies({ extensionId: EXT_ID }), { allowLive: true });
  say(`    ${fixed.length} rules written.`);

  step(5, 'Windows DNS = Cloudflare family filter');
  const { repairDns, checkDns } = await import('../guard/dns.mjs');
  await repairDns();
  const dns = await checkDns();
  say(dns.ok ? '    OK: adult sites now answer 0.0.0.0.' : `    Not fully OK yet: ${dns.bad.join('; ')}`);

  step(6, 'Shield native host');
  const manifest = writeHostFiles();
  for (const key of P.HOST_KEYS) {
    const r = await run('reg.exe', ['add', key, '/ve', '/t', 'REG_SZ', '/d', manifest, '/f']);
    if (!r.ok) throw new Error(`reg add ${key}: ${r.err}`);
  }

  step(7, 'Folder rights');
  await lockDownRights();

  step(8, 'Load the Monk shield now (Chrome AND Edge)');
  say('    Chrome: open chrome://extensions');
  say('            switch on "Developer mode" (top right)');
  say('            click "Load unpacked" and pick this folder:');
  say(`            ${P.SHIELD}`);
  say('    Edge:   open edge://extensions and do the same (Developer mode at the left).');
  say(`    The shield ID must be ${EXT_ID}.`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await rl.question('\n    Press Enter when the shield is loaded in both. The guard then starts. ');
  rl.close();

  const xmlFile = path.join(P.DEST, 'monk-guard-task.xml');
  fs.writeFileSync(xmlFile, Buffer.from('\ufeff' + taskXml({ node: NODE, guardScript: path.join(P.APP, 'guard', 'guard.mjs'), config: P.GUARD_CFG, workDir: P.DEST }), 'utf16le'));
  const t = await run('schtasks.exe', ['/Create', '/TN', P.TASK, '/XML', xmlFile, '/F']);
  if (!t.ok) throw new Error(`schtasks /Create: ${t.err || t.out}`);
  await run('schtasks.exe', ['/Run', '/TN', P.TASK]);

  say('\nChecking the guard ...');
  const st = await guardStatus();
  if (!st) say('    The guard did not answer yet. Look in C:\\ProgramData\\Monk\\guard.log');
  else {
    say(`    Guard: ${st.mode}${st.devEscape ? ' (PAUSED by the escape key)' : ''}. Server: ${st.online ? 'online' : 'OFFLINE'}.`);
    say(`    Walls: DNS ${st.walls.dns ? 'on' : 'off'}, shield ${st.walls.ext ? 'on' : 'not seen yet'}, browser rules ${st.walls.policy ? 'on' : 'off'}.`);
  }
  say(`\nMonk is live. Device ${cfg.deviceId}. To pause: monk-pause.cmd. To remove all: uninstall.cmd.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(`\nInstall stopped: ${err.message}`); process.exitCode = 1; });
}
