// Where logs, glossaries and settings live. Never the working directory, so the program
// behaves the same no matter which folder it is started from.
//
// - Default:  ~/chzzk-chat-collector
// - Portable: the program's own folder, if it contains a file named portable.txt (or portable)

import { existsSync, realpathSync, statSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';

const PORTABLE_MARKERS = ['portable.txt', 'portable'];

/** Folder of the executable, or of the script when run from source */
function programDir() {
    if (process.pkg) return dirname(realpathSync(process.execPath));
    const script = realpathSync(process.argv[1]);
    return statSync(script).isDirectory() ? script : dirname(script); // "node ." passes a folder
}

export const PROGRAM_DIR = programDir();
export const IS_PORTABLE = PORTABLE_MARKERS.some(name => existsSync(join(PROGRAM_DIR, name)));
export const DATA_DIR = IS_PORTABLE ? PROGRAM_DIR : join(homedir(), 'chzzk-chat-collector');

export const LOG_DIR = join(DATA_DIR, 'logs');
export const GLOSSARY_DIR = join(DATA_DIR, 'glossary');
export const SETTINGS_FILE = join(DATA_DIR, 'translate-settings.json');

/** Older versions could leave data next to the program; true if it is there but not being used */
export function hasUnusedProgramData() {
    return DATA_DIR !== PROGRAM_DIR
        && ['logs', 'translate-settings.json'].some(name => existsSync(join(PROGRAM_DIR, name)));
}
