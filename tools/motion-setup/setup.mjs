#!/usr/bin/env node
/**
 * MOTION MODULE, ASSEMBLED ON THIS MAC — HeyGen's HyperFrames (Apache-2.0), the
 * pieces Bobble's `motion` command runs sealed (packages/gen-tools/src/motion).
 * The user (2026-10-25): "why don't we use the actual hyperframes framework",
 * then "ensure absolute zero telemetry at all occurring, everything is headless
 * and it's adapted to CLI".
 *
 * Everything is fetched HERE, once, by this script — never by HyperFrames,
 * which only ever runs with no network but localhost (seal.ts):
 *   pkg/       hyperframes@0.8.194 and the libraries its blocks load from a CDN
 *              (gsap 3.14.2 and 3.15.0, three 0.147.0, d3 7, topojson-client 3.1.0)
 *   registry/  its block registry at the v0.8.194 tag (sparse clone, 106 MB)
 *   skills/    its agent skills at the same tag (the source of Bobble's guide)
 *   home/      the HOME it runs under (its config and caches stay in here)
 * Chrome's headless shell and FFmpeg come from what this Mac has (Puppeteer's
 * cache; Homebrew) unless CHROME / FFMPEG name them; motion.json records all.
 *
 *   node tools/motion-setup/setup.mjs [--root <dir>]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const VERSION = '0.8.194';
const TAG = `v${VERSION}`;
const LIBS = [
  'gsap@3.14.2',
  'gsap315@npm:gsap@3.15.0',
  'three@0.147.0',
  'd3@7',
  'topojson-client@3.1.0',
];
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const ROOT = arg('root', path.join(homedir(), '.cache', 'bobble', 'gen', 'hyperframes'));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
mkdirSync(ROOT, { recursive: true });

// The package and the libraries, without their install scripts.
const pkg = path.join(ROOT, 'pkg');
mkdirSync(pkg, { recursive: true });
if (!existsSync(path.join(pkg, 'package.json'))) {
  writeFileSync(path.join(pkg, 'package.json'), '{"name":"bobble-motion","private":true}\n');
}
run(
  'npm',
  ['install', `hyperframes@${VERSION}`, ...LIBS, '--no-audit', '--no-fund', '--ignore-scripts'],
  pkg,
);
// esbuild's platform binary is an optional dependency it links in its own install script.
run('node', [path.join(pkg, 'node_modules', 'esbuild', 'install.js')], pkg);

// The registry and skills at the tag, sparse.
const reg = path.join(ROOT, 'src');
if (!existsSync(reg)) {
  run('git', [
    'clone',
    '-q',
    '--depth',
    '1',
    '--branch',
    TAG,
    '--filter=blob:none',
    '--sparse',
    'https://github.com/heygen-com/hyperframes.git',
    reg,
  ]);
  run('git', ['sparse-checkout', 'set', 'registry', 'skills'], reg);
}

const chrome =
  process.env.CHROME ??
  (() => {
    const base = path.join(homedir(), '.cache', 'puppeteer', 'chrome-headless-shell');
    if (!existsSync(base)) return null;
    const v = readdirSync(base)
      .filter((d) => d.startsWith('mac_arm-152'))
      .sort()
      .pop();
    return v
      ? path.join(base, v, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell')
      : null;
  })();
const ffmpeg =
  process.env.FFMPEG ??
  ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(existsSync) ??
  null;
mkdirSync(path.join(ROOT, 'home'), { recursive: true });
const manifest = {
  version: VERSION,
  tag: TAG,
  cli: path.join(pkg, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs'),
  vendor: path.join(pkg, 'node_modules'),
  registry: path.join(reg, 'registry'),
  skills: path.join(reg, 'skills'),
  home: path.join(ROOT, 'home'),
  chrome,
  ffmpeg,
  ffprobe: ffmpeg === null ? null : path.join(path.dirname(ffmpeg), 'ffprobe'),
};
writeFileSync(path.join(ROOT, 'motion.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest, null, 2));
