// Escape hatch. "pause": the guard closes nothing and repairs nothing (dry run) until "resume".
// The porn DNS filter and browser rules already in place stay as they are.
// node install/pause.mjs pause | resume   (start through pause.cmd / resume.cmd: needs admin)
import fs from 'node:fs';
import path from 'node:path';
import * as P from './paths.mjs';
import { isAdmin, say } from './sys.mjs';

const what = process.argv[2];
if (!(await isAdmin())) { say('This needs admin. Use monk-pause.cmd or monk-resume.cmd.'); process.exit(1); }
if (what === 'pause') {
  fs.copyFileSync(path.join(P.LIVE_DIR, 'escape.key'), P.ESCAPE_FILE);
  say('Monk is PAUSED. The guard closes nothing now. Run monk-resume.cmd to turn it back on.');
} else if (what === 'resume') {
  fs.rmSync(P.ESCAPE_FILE, { force: true });
  say('Monk is ON again.');
} else say('Usage: pause.mjs pause | resume');
