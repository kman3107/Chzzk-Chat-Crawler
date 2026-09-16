/**
 * Automatic macOS binary signing script
 *
 * Applies an ad-hoc signature to the macOS binaries in dist/ using
 * rcodesign (apple-platform-rs) on Linux, without needing a Mac.
 *
 * Downloads rcodesign automatically if it is not present.
 */

import { execSync, spawnSync } from 'child_process';
import { existsSync, mkdirSync, chmodSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import os from 'os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIST = join(ROOT, 'dist');
const TOOLS_DIR = join(ROOT, '.tools');

const RCODESIGN_VERSION = '0.29.0';
const RCODESIGN_RELEASES = {
    'linux-arm64':  `https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/${RCODESIGN_VERSION}/apple-codesign-${RCODESIGN_VERSION}-aarch64-unknown-linux-musl.tar.gz`,
    'linux-x64':    `https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/${RCODESIGN_VERSION}/apple-codesign-${RCODESIGN_VERSION}-x86_64-unknown-linux-musl.tar.gz`,
    'darwin-arm64': null, // On Mac, the built-in codesign is used
    'darwin-x64':   null,
    'win32-x64':    null,
};

const MAC_BINARIES = [
    join(DIST, 'chzzk-chat-collector-macos-x64'),
    join(DIST, 'chzzk-chat-collector-macos-arm64'),
];

function log(msg) { console.log(`  \x1b[36m[Sign]\x1b[0m ${msg}`); }
function warn(msg) { console.log(`  \x1b[33m[Warn]\x1b[0m ${msg}`); }
function ok(msg)   { console.log(`  \x1b[32m[✓]\x1b[0m ${msg}`); }

// -- On Mac: use the built-in codesign --
function signWithCodesign(bin) {
    log(`Signing with codesign: ${bin}`);
    const r = spawnSync('codesign', ['--sign', '-', bin], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`codesign failed: ${bin}`);
    ok(`Signed: ${bin}`);
}

// -- On Linux/Windows: download rcodesign, then use it --
function getRcodesignPath() {
    const platform = `${os.platform()}-${os.arch() === 'arm64' ? 'arm64' : 'x64'}`;
    const toolBin = join(TOOLS_DIR, 'rcodesign');
    if (existsSync(toolBin)) return toolBin;

    const url = RCODESIGN_RELEASES[platform];
    if (!url) throw new Error(`Automatic rcodesign installation is not supported on this platform (${platform}).`);

    log(`Downloading rcodesign v${RCODESIGN_VERSION}...`);
    mkdirSync(TOOLS_DIR, { recursive: true });

    const tmpTar = join(os.tmpdir(), 'rcodesign.tar.gz');
    execSync(`curl -sL "${url}" -o "${tmpTar}"`);
    execSync(`tar -xzf "${tmpTar}" -C "${TOOLS_DIR}" --strip-components=1 --wildcards "*/rcodesign"`);

    if (!existsSync(toolBin)) throw new Error('Failed to extract rcodesign');
    chmodSync(toolBin, 0o755);
    ok('rcodesign ready');
    return toolBin;
}

function signWithRcodesign(rcodesign, bin) {
    log(`Signing with rcodesign: ${bin}`);
    const r = spawnSync(rcodesign, ['sign', bin], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`rcodesign signing failed: ${bin}`);
    ok(`Signed: ${bin}`);
}

// -- Main --
const platform = os.platform();
const missing = MAC_BINARIES.filter(b => !existsSync(b));

if (missing.length === MAC_BINARIES.length) {
    warn('No macOS binaries found. Skipping the signing step.');
    process.exit(0);
}

const targets = MAC_BINARIES.filter(b => existsSync(b));
console.log(`\n  Signing macOS binaries (${targets.length})\n`);

try {
    if (platform === 'darwin') {
        for (const bin of targets) signWithCodesign(bin);
    } else {
        const rcodesign = getRcodesignPath();
        for (const bin of targets) signWithRcodesign(rcodesign, bin);
    }
    console.log('');
} catch (err) {
    warn(`Signing failed: ${err.message}`);
    warn('The macOS binaries may not run on Apple Silicon (M1/M2/M3).');
    warn('On Intel Macs, they can be used from the terminal after removing the quarantine attribute.');
    process.exit(0); // Do not fail the whole build
}
