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
 *   fonts/     with --fonts: the Google Fonts families the blocks name, as woff2
 *              files + fonts.json (packages/gen-tools/src/motion/fonts.ts), so a
 *              sealed render declares them locally and asks nobody for them
 *
 *   node tools/motion-setup/setup.mjs [--root <dir>] [--fonts]
 *
 * The APP fetches the same module itself when Bobble motion is turned on in
 * Connectors (apps/desktop/electron/gen/motion-install.ts), with no npm or git:
 * from the lockfile this script's npm install writes, turned into
 * motion-lock.ts by lock-to-ts.mjs. Change the pinned versions here, run this,
 * then lock-to-ts.mjs, and the app follows.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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
  'lottie-web@5.12.2',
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

/*
 * THE FONT PACK (--fonts). Exactly the stylesheets the blocks ask Google for —
 * read out of the registry, so every weight requested is one that exists — the
 * latin and latin-ext faces of each, saved as woff2 beside a fonts.json that
 * fonts.ts reads. Done here, once, online; the renderer never fetches a font.
 */
const fontsDir = path.join(ROOT, 'fonts');
if (process.argv.includes('--fonts')) {
  const WOFF2_UA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const urls = new Set();
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) {
        for (const m of readFileSync(p, 'utf8').matchAll(
          /https:\/\/fonts\.googleapis\.com\/css2?\?[^"')\s>]+/g,
        )) {
          urls.add(m[0].replace(/&amp;/g, '&'));
        }
      }
    }
  };
  walk(path.join(reg, 'registry', 'blocks'));
  const pack = {};
  const slug = (f) => f.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  for (const url of urls) {
    const css = await (await fetch(url, { headers: { 'user-agent': WOFF2_UA } })).text();
    for (const m of css.matchAll(/\/\*\s*([a-z-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g)) {
      const [, subset, body] = m;
      if (subset !== 'latin' && subset !== 'latin-ext') continue;
      const family = /font-family:\s*'([^']+)'/.exec(body)?.[1];
      const style = /font-style:\s*(\w+)/.exec(body)?.[1] ?? 'normal';
      const weight = /font-weight:\s*([\d ]+)/.exec(body)?.[1]?.trim() ?? '400';
      const src = /src:\s*url\(([^)]+)\)/.exec(body)?.[1];
      const range = /unicode-range:\s*([^;]+)/.exec(body)?.[1]?.trim();
      if (family === undefined || src === undefined) continue;
      const file = `${slug(family)}/${weight.replace(/ /g, '-')}-${style}-${subset}.woff2`;
      const entry = (pack[family.toLowerCase()] ??= { family, faces: [] });
      if (entry.faces.some((f) => f.file === file)) continue;
      const out = path.join(fontsDir, file);
      if (!existsSync(out)) {
        mkdirSync(path.dirname(out), { recursive: true });
        writeFileSync(out, Buffer.from(await (await fetch(src)).arrayBuffer()));
      }
      entry.faces.push({ weight, style, file, ...(range ? { unicodeRange: range } : {}) });
    }
  }
  writeFileSync(path.join(fontsDir, 'fonts.json'), `${JSON.stringify(pack, null, 1)}\n`);
  console.log(`font pack: ${Object.keys(pack).length} families from ${urls.size} stylesheets`);
}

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
  ...(existsSync(path.join(fontsDir, 'fonts.json')) ? { fonts: fontsDir } : {}),
};
writeFileSync(path.join(ROOT, 'motion.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest, null, 2));
