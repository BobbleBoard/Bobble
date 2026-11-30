/**
 * BOBBLE MOTION, FETCHED BY THE APP — HeyGen's HyperFrames (Apache-2.0) and
 * what it renders with, put together the way tools/motion-setup/setup.mjs puts
 * them together on a developer's Mac, with no developer tools on this one.
 *
 * The user (2026-11-29): "upon fetching Bobble motion connector (have it as
 * that) fetch fonts, for rendering and ffmpeg, try to use something on the
 * system if possible otherwise install with motion module whats needed."
 *
 *   pkg/        hyperframes@0.8.194 and the libraries its blocks load from a
 *               CDN — 169 tarballs from the npm registry, pinned with their
 *               sha512 (motion-lock.ts), unpacked with the system's tar. No npm:
 *               a Mac need not have Node's package manager.
 *   src/        the block registry and the agent skills at the release tag's
 *               commit, out of GitHub's tarball of it, checked by sha256 (no
 *               git: on a Mac without the command-line tools /usr/bin/git
 *               opens an install dialog).
 *   fonts/      the Google Fonts families the blocks name, as woff2 files and
 *               fonts.json (gen-tools motion/fonts.ts), so a sealed render asks
 *               nobody for a font.
 *   Chrome      the Mac's own first: a headless shell in Puppeteer's cache
 *               (frame-exact capture), else Google Chrome or Chromium
 *               (HyperFrames falls back to screenshot capture there). Only
 *               with neither is Chrome for Testing's headless shell fetched,
 *               checked by sha256.
 *   FFmpeg      the Mac's own first (Homebrew, MacPorts); else a static build,
 *               pinned by its sha256. GPL, and run only as its own process.
 *
 * motion.json records all of it; gen-tools' `readMotionInstall` reads it back,
 * and the `motion` commands exist only where every piece is there.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isInstalled, motionRoot, readMotionInstall } from '@bobble/gen-tools/motion/manifest';
import { MOTION_LOCK } from './motion-lock';

export const MOTION_VERSION = '0.8.194';
export const MOTION_TAG = `v${MOTION_VERSION}`;
/**
 * THE BLOCKS AND SKILLS, PINNED BY CONTENT. Every render runs those blocks and
 * the model reads those skills, and a tag can be moved: so the archive is
 * fetched by the tag's COMMIT and checked against its sha256 (MEASURED stable:
 * two fetches, the same bytes). Should GitHub ever re-compress its archives,
 * the unpacked registry/ and skills/ are checked instead (`treeHash`, 1,970
 * files); with neither matching, nothing is installed.
 */
export const REGISTRY_PIN = {
  commit: '2e397dba596f78d34b66f5a0d3704685b5ae2ce8',
  sha256: '32879e12ffc3ada9d39a2324cd1a12e7c4b850751fe25668c30d1b1b0a131dd3',
  tree: '1905db3706c3c66b159d566db790fe118e3f815d476749d47c84c5e3aa6ae55a',
} as const;
const registryTarball = (commit: string): string =>
  `https://codeload.github.com/heygen-com/hyperframes/tar.gz/${commit}`;

/** One pinned package from the module's lockfile. */
export interface MotionLockPackage {
  readonly path: string;
  readonly version: string;
  readonly url: string;
  readonly integrity: string;
  readonly os?: readonly string[];
  readonly cpu?: readonly string[];
}

/** A download the installer may fall back to, with what it must hash to. */
interface PinnedDownload {
  readonly url: string;
  readonly sha256?: string;
  /** base64 MD5, as Google's storage reports it (x-goog-hash). */
  readonly md5?: string;
}

/** Chrome for Testing's headless shell, the version this Mac's own renders use. */
export const CHROME_SHELL: Record<string, PinnedDownload> = {
  'darwin/arm64': {
    url: 'https://storage.googleapis.com/chrome-for-testing-public/152.0.7977.54/mac-arm64/chrome-headless-shell-mac-arm64.zip',
    sha256: 'ef5d61434f13d9d2d9bdc7c9ab4bff92225979e196458cf846640862b25f127d',
    md5: 'FMyzeLmNM5OqJGPkKe8C5g==',
  },
};
/** Static FFmpeg 9.1 (ffmpeg.martin-riedl.de), checksums from the release. */
export const FFMPEG_BUILD: Record<string, { ffmpeg: PinnedDownload; ffprobe: PinnedDownload }> = {
  'darwin/arm64': {
    ffmpeg: {
      url: 'https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffmpeg.zip',
      sha256: '1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1',
    },
    ffprobe: {
      url: 'https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffprobe.zip',
      sha256: '6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd',
    },
  },
};

export type Report = (detail: string, percent?: number) => void;

export interface MotionInstallDeps {
  readonly root?: string;
  readonly home?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: string;
  readonly arch?: string;
  readonly fetch?: typeof fetch;
  readonly exists?: (p: string) => boolean;
  /** Run a system tool (tar, ditto), optionally feeding it bytes. */
  readonly run?: (cmd: string, args: readonly string[], input?: Buffer) => Promise<void>;
  /** The blocks' pin (tests). */
  readonly registryPin?: {
    readonly commit: string;
    readonly sha256: string;
    readonly tree: string;
  };
}

/**
 * A content hash of folders: every file's path (as `<name>/<relative>`, sorted)
 * with its sha256, one line each, hashed — the same whatever archive they came
 * from. A link counts as its target's text.
 */
export function treeHash(dirs: readonly { readonly name: string; readonly dir: string }[]): string {
  const lines: [string, string][] = [];
  const walk = (base: string, name: string, rel: string): void => {
    for (const e of readdirSync(path.join(base, rel), { withFileTypes: true })) {
      const r = rel === '' ? e.name : `${rel}/${e.name}`;
      const full = path.join(base, r);
      if (e.isDirectory()) walk(base, name, r);
      else {
        const data = e.isSymbolicLink() ? Buffer.from(readlinkSync(full)) : readFileSync(full);
        lines.push([`${name}/${r}`, createHash('sha256').update(data).digest('hex')]);
      }
    }
  };
  for (const d of dirs) walk(d.dir, d.name, '');
  lines.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const h = createHash('sha256');
  for (const [r, d] of lines) h.update(`${r}\0${d}\n`);
  return h.digest('hex');
}

async function fileSha256(file: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
}

/** The packages for this platform: an optional native one for another OS or CPU is left out. */
export function lockFor(
  lock: readonly MotionLockPackage[],
  platform: string,
  arch: string,
): MotionLockPackage[] {
  const fits = (list: readonly string[] | undefined, value: string): boolean => {
    if (list === undefined || list.length === 0) return true;
    const allow = list.filter((x) => !x.startsWith('!'));
    if (list.some((x) => x === `!${value}`)) return false;
    return allow.length === 0 || allow.includes(value);
  };
  return lock.filter((p) => fits(p.os, platform) && fits(p.cpu, arch));
}

/** Does this buffer match an npm `sha512-…` integrity string? */
export function integrityMatches(bytes: Buffer, integrity: string): boolean {
  const [algo, want] = integrity.split('-', 2);
  if (algo === undefined || want === undefined) return false;
  return createHash(algo).update(bytes).digest('base64') === want;
}

/**
 * The Mac's own Chrome, best first: a headless shell (Puppeteer's cache, or
 * the one this module fetched before), then Google Chrome or Chromium.
 */
export function findChrome(
  root: string,
  home: string,
  env: NodeJS.ProcessEnv,
  exists: (p: string) => boolean,
  list: (dir: string) => readonly string[] = (d) => (existsSync(d) ? readdirSync(d) : []),
): string | null {
  if (env.CHROME !== undefined && exists(env.CHROME)) return env.CHROME;
  const own = path.join(root, 'chrome', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell');
  const cache = path.join(home, '.cache', 'puppeteer', 'chrome-headless-shell');
  const cached = [...list(cache)]
    .filter((d) => d.startsWith('mac_arm-'))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    .map((d) => path.join(cache, d, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'));
  const apps = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    path.join(home, 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'),
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
  return [...cached, own, ...apps].find((p) => exists(p)) ?? null;
}

/** The Mac's own FFmpeg (with its ffprobe), else the one this module fetched. */
export function findFfmpeg(
  root: string,
  env: NodeJS.ProcessEnv,
  exists: (p: string) => boolean,
): { ffmpeg: string; ffprobe: string } | null {
  const dirs = [
    ...(env.FFMPEG !== undefined ? [path.dirname(env.FFMPEG)] : []),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/opt/local/bin',
    path.join(root, 'bin'),
  ];
  for (const d of dirs) {
    const ffmpeg = path.join(d, 'ffmpeg');
    const ffprobe = path.join(d, 'ffprobe');
    if (exists(ffmpeg) && exists(ffprobe)) return { ffmpeg, ffprobe };
  }
  return null;
}

function runTool(cmd: string, args: readonly string[], input?: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, [...args], { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr?.on('data', (d: Buffer) => {
      err += d.toString();
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${cmd}: ${err.trim().split('\n').at(-1) ?? code}`)),
    );
    if (input) child.stdin?.end(input);
  });
}

async function download(f: typeof fetch, url: string): Promise<Buffer> {
  const res = await f(url);
  if (!res.ok) throw new Error(`could not fetch ${url} (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

async function downloadToFile(f: typeof fetch, url: string, file: string): Promise<void> {
  const res = await f(url);
  if (!res.ok || res.body === null) throw new Error(`could not fetch ${url} (${res.status})`);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(file));
}

function checkPinned(bytes: Buffer, pin: PinnedDownload): void {
  if (pin.sha256 !== undefined && createHash('sha256').update(bytes).digest('hex') !== pin.sha256) {
    throw new Error(`${path.basename(pin.url)} did not match its checksum`);
  }
  if (pin.md5 !== undefined && createHash('md5').update(bytes).digest('base64') !== pin.md5) {
    throw new Error(`${path.basename(pin.url)} did not match its checksum`);
  }
}

/** Is the module's package already unpacked at this version? */
function hasPackage(dir: string, version: string, exists: (p: string) => boolean): boolean {
  const file = path.join(dir, 'package.json');
  if (!exists(file)) return false;
  try {
    return (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version === version;
  } catch {
    return false;
  }
}

/**
 * THE FONT PACK — exactly the stylesheets the blocks ask Google for, read out
 * of the registry, saved as woff2 beside a fonts.json (setup.mjs `--fonts`).
 */
async function fetchFonts(
  registry: string,
  fontsDir: string,
  f: typeof fetch,
  report: Report,
): Promise<void> {
  const ua =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const urls = new Set<string>();
  const walk = (d: string): void => {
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
  walk(path.join(registry, 'blocks'));
  const pack: Record<string, { family: string; faces: Record<string, string>[] }> = {};
  const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  let done = 0;
  for (const url of urls) {
    report('Fetching the font pack…', done / Math.max(urls.size, 1));
    done += 1;
    const css = await (await f(url, { headers: { 'user-agent': ua } })).text();
    for (const m of css.matchAll(/\/\*\s*([a-z-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g)) {
      const [, subset, body = ''] = m;
      if (subset !== 'latin' && subset !== 'latin-ext') continue;
      const family = /font-family:\s*'([^']+)'/.exec(body)?.[1];
      const style = /font-style:\s*(\w+)/.exec(body)?.[1] ?? 'normal';
      const weight = /font-weight:\s*([\d ]+)/.exec(body)?.[1]?.trim() ?? '400';
      const src = /src:\s*url\(([^)]+)\)/.exec(body)?.[1];
      const range = /unicode-range:\s*([^;]+)/.exec(body)?.[1]?.trim();
      if (family === undefined || src === undefined) continue;
      const file = `${slug(family)}/${weight.replace(/ /g, '-')}-${style}-${subset}.woff2`;
      pack[family.toLowerCase()] ??= { family, faces: [] };
      const entry = pack[family.toLowerCase()] as {
        family: string;
        faces: Record<string, string>[];
      };
      if (entry.faces.some((x) => x.file === file)) continue;
      const out = path.join(fontsDir, file);
      if (!existsSync(out)) {
        mkdirSync(path.dirname(out), { recursive: true });
        writeFileSync(out, await download(f, src));
      }
      entry.faces.push({ weight, style, file, ...(range ? { unicodeRange: range } : {}) });
    }
  }
  writeFileSync(path.join(fontsDir, 'fonts.json'), `${JSON.stringify(pack, null, 1)}\n`);
}

/** Fetch whatever of the module is missing, then write motion.json. */
export async function installMotion(report: Report, deps: MotionInstallDeps = {}): Promise<void> {
  const root = deps.root ?? motionRoot();
  const home = deps.home ?? homedir();
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const arch = deps.arch ?? process.arch;
  const f = deps.fetch ?? fetch;
  const exists = deps.exists ?? existsSync;
  const run = deps.run ?? runTool;
  const pkg = path.join(root, 'pkg');
  mkdirSync(pkg, { recursive: true });
  mkdirSync(path.join(root, 'home'), { recursive: true });

  // 1. The packages, without npm.
  const wanted = lockFor(MOTION_LOCK, platform, arch);
  let n = 0;
  for (const p of wanted) {
    n += 1;
    const dir = path.join(pkg, p.path);
    if (hasPackage(dir, p.version, exists)) continue;
    report('Fetching HyperFrames and its libraries…', n / wanted.length);
    const bytes = await download(f, p.url);
    if (!integrityMatches(bytes, p.integrity)) {
      throw new Error(`${p.path.replace(/^node_modules\//, '')} did not match its checksum`);
    }
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    await run('tar', ['-xzf', '-', '--strip-components', '1', '-C', dir], bytes);
  }
  writeFileSync(path.join(pkg, 'package.json'), '{"name":"bobble-motion","private":true}\n');

  // 2. The block registry and the skills at the tag.
  const src = path.join(root, 'src');
  const registry = path.join(src, 'registry');
  const skills = path.join(src, 'skills');
  const pin = deps.registryPin ?? REGISTRY_PIN;
  /* A copy already here is used only if it IS the pinned content: a developer
     Mac's sparse clone (tools/motion-setup) or an earlier install is checked
     by the same content hash, and fetched afresh when it does not match. */
  const pinned = (): boolean =>
    exists(registry) &&
    exists(skills) &&
    treeHash([
      { name: 'registry', dir: registry },
      { name: 'skills', dir: skills },
    ]) === pin.tree;
  if (!pinned()) {
    report('Fetching the motion blocks…');
    const tgz = path.join(root, 'registry.tar.gz');
    const staging = path.join(root, 'src.staging');
    rmSync(staging, { recursive: true, force: true });
    mkdirSync(staging, { recursive: true });
    try {
      await downloadToFile(f, registryTarball(pin.commit), tgz);
      const archiveOk = (await fileSha256(tgz)) === pin.sha256;
      const top = `hyperframes-${pin.commit}`;
      /* UNPACKED BEFORE IT IS TRUSTED when the archive's own hash fails (the
         content hash below decides). That is safe only because macOS's tar
         (bsdtar) refuses "..", absolute paths and writes through symlinks by
         default, so a hostile archive cannot reach outside `staging`. Swap in
         another extractor and that stops being true. */
      await run('tar', [
        '-xzf',
        tgz,
        '-C',
        staging,
        '--strip-components',
        '1',
        `${top}/registry`,
        `${top}/skills`,
      ]);
      if (
        !archiveOk &&
        treeHash([
          { name: 'registry', dir: path.join(staging, 'registry') },
          { name: 'skills', dir: path.join(staging, 'skills') },
        ]) !== pin.tree
      ) {
        throw new Error('the motion blocks did not match their checksum');
      }
      mkdirSync(src, { recursive: true });
      for (const d of ['registry', 'skills']) {
        rmSync(path.join(src, d), { recursive: true, force: true });
        renameSync(path.join(staging, d), path.join(src, d));
      }
    } finally {
      rmSync(tgz, { force: true });
      rmSync(staging, { recursive: true, force: true });
    }
  }

  // 3. The fonts the blocks name.
  const fonts = path.join(root, 'fonts');
  if (!exists(path.join(fonts, 'fonts.json'))) {
    mkdirSync(fonts, { recursive: true });
    await fetchFonts(registry, fonts, f, report);
  }

  // 4. Chrome: the Mac's own, else the headless shell.
  let chrome = findChrome(root, home, env, exists);
  if (chrome === null) {
    const pin = CHROME_SHELL[`${platform}/${arch}`];
    if (pin === undefined) throw new Error('no Chrome on this Mac, and no headless shell for it');
    report('Fetching a headless Chrome to render with…');
    const zip = path.join(root, 'chrome.zip');
    const bytes = await download(f, pin.url);
    checkPinned(bytes, pin);
    writeFileSync(zip, bytes);
    await run('ditto', ['-x', '-k', zip, path.join(root, 'chrome')]);
    rmSync(zip, { force: true });
    chrome = findChrome(root, home, env, exists);
    if (chrome === null) throw new Error('the headless Chrome did not unpack');
  }

  // 5. FFmpeg: the Mac's own, else the static build.
  let ff = findFfmpeg(root, env, exists);
  if (ff === null) {
    const pins = FFMPEG_BUILD[`${platform}/${arch}`];
    if (pins === undefined) throw new Error('no FFmpeg on this Mac — install it with Homebrew');
    const bin = path.join(root, 'bin');
    mkdirSync(bin, { recursive: true });
    for (const [name, pin] of Object.entries(pins)) {
      report(`Fetching ${name === 'ffmpeg' ? 'FFmpeg' : 'ffprobe'}…`);
      const bytes = await download(f, pin.url);
      checkPinned(bytes, pin);
      const zip = path.join(root, `${name}.zip`);
      writeFileSync(zip, bytes);
      await run('ditto', ['-x', '-k', zip, bin]);
      rmSync(zip, { force: true });
      try {
        chmodSync(path.join(bin, name), 0o755);
      } catch {
        // checked below
      }
    }
    ff = findFfmpeg(root, env, exists);
    if (ff === null) throw new Error('FFmpeg did not unpack');
  }

  // 6. What the motion commands read.
  const manifest = {
    version: MOTION_VERSION,
    tag: MOTION_TAG,
    commit: (deps.registryPin ?? REGISTRY_PIN).commit,
    cli: path.join(pkg, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs'),
    vendor: path.join(pkg, 'node_modules'),
    registry,
    skills,
    home: path.join(root, 'home'),
    chrome,
    ffmpeg: ff.ffmpeg,
    ffprobe: ff.ffprobe,
    fonts,
  };
  writeFileSync(path.join(root, 'motion.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const back = readMotionInstall(root, exists);
  if (!isInstalled(back))
    throw new Error(`the motion module is missing ${back.missing.join(', ')}`);
}

/** Every piece of Bobble motion is on this Mac (motion.json and what it names). */
export function motionModuleReady(): boolean {
  return isInstalled(readMotionInstall());
}
