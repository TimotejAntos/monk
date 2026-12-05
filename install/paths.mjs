// Where the live Monk lives on this PC. Shared by install, uninstall, pause and resume.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LIVE_DIR = path.join(SRC, '.live'); // Tim's private copies (never in git)
export const DEST = 'C:\\ProgramData\\Monk';
export const APP = path.join(DEST, 'app');
export const SHIELD = path.join(DEST, 'shield');
export const HOST = path.join(DEST, 'host');
export const GUARD_CFG = path.join(DEST, 'guard.json');
export const ESCAPE_FILE = path.join(DEST, 'escape.key');
export const TASK = 'Monk\\Guard';
export const HOST_NAME = 'com.monk.host';
export const HOST_KEYS = [
  `HKLM\\SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`,
  `HKLM\\SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts\\${HOST_NAME}`,
];
