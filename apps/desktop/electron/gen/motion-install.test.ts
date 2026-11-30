/**
 * Bobble motion's installer: the pinned packages for this platform, their
 * checksums, the Mac's own Chrome and FFmpeg before any download, and a whole
 * install whose downloads and tools are stand-ins.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const TARBALL = Buffer.from('a package tarball');
/** The blocks' archive as the fake fetch serves it, pinned by its sha256. */
const PIN = {
  commit: 'c0ffee',
  sha256: '0512ee047bf2f728818388cd6012db0a5663ab39c333bfd757a687638f148a46',
  tree: 'not used when the archive matches',
};
const SRI = `sha512-${createHash('sha512').update(TARBALL).digest('base64')}`;

vi.mock('./motion-lock', async () => {
  const { createHash: hash } = await import('node:crypto');
  const SRI = `sha512-${hash('sha512').update(Buffer.from('a package tarball')).digest('base64')}`;
  return {
    MOTION_LOCK: [
      {
        path: 'node_modules/hyperframes',
        version: '0.8.194',
        url: 'https://registry.example/hyperframes.tgz',
        integrity: SRI,
      },
      {
        path: 'node_modules/@esbuild/darwin-arm64',
        version: '0.25.12',
        url: 'https://registry.example/esbuild-darwin-arm64.tgz',
        integrity: SRI,
        os: ['darwin'],
        cpu: ['arm64'],
      },
      {
        path: 'node_modules/@esbuild/linux-x64',
        version: '0.25.12',
        url: 'https://registry.example/esbuild-linux-x64.tgz',
        integrity: SRI,
        os: ['linux'],
        cpu: ['x64'],
      },
    ],
  };
});

import {
  findChrome,
  findFfmpeg,
  installMotion,
  integrityMatches,
  lockFor,
  type MotionLockPackage,
  treeHash,
} from './motion-install';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = mkdtempSync(path.join(tmpdir(), 'motion-install-'));
  dirs.push(d);
  return d;
};

describe('the pinned packages', () => {
  const lock: MotionLockPackage[] = [
    { path: 'a', version: '1', url: 'u', integrity: 'i' },
    { path: 'mac', version: '1', url: 'u', integrity: 'i', os: ['darwin'], cpu: ['arm64'] },
    { path: 'linux', version: '1', url: 'u', integrity: 'i', os: ['linux'], cpu: ['x64'] },
    { path: 'not-win', version: '1', url: 'u', integrity: 'i', os: ['!win32'] },
  ];
  it('keeps what this Mac runs and leaves another platform’s native builds out', () => {
    expect(lockFor(lock, 'darwin', 'arm64').map((p) => p.path)).toEqual(['a', 'mac', 'not-win']);
    expect(lockFor(lock, 'win32', 'x64').map((p) => p.path)).toEqual(['a']);
  });
  it('checks a tarball against its sha512', () => {
    expect(integrityMatches(TARBALL, SRI)).toBe(true);
    expect(integrityMatches(Buffer.from('tampered'), SRI)).toBe(false);
  });
});

describe('the Mac’s own Chrome and FFmpeg first', () => {
  const home = '/Users/someone';
  const root = '/cache/motion';
  it('prefers a headless shell, newest first, then the one it fetched, then Google Chrome', () => {
    const shell = (v: string): string =>
      `${home}/.cache/puppeteer/chrome-headless-shell/${v}/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const list = (): string[] => ['mac_arm-151.0.7922.77', 'mac_arm-152.0.7977.54'];
    const has = (set: string[]) => (p: string) => set.includes(p);
    expect(
      findChrome(
        root,
        home,
        {},
        has([shell('mac_arm-151.0.7922.77'), shell('mac_arm-152.0.7977.54'), chrome]),
        list,
      ),
    ).toBe(shell('mac_arm-152.0.7977.54'));
    expect(findChrome(root, home, {}, has([chrome]), list)).toBe(chrome);
    expect(findChrome(root, home, {}, has([]), list)).toBeNull();
    expect(findChrome(root, home, { CHROME: '/x/chrome' }, has(['/x/chrome', chrome]), list)).toBe(
      '/x/chrome',
    );
  });
  it('takes Homebrew’s FFmpeg (with its ffprobe) before fetching one', () => {
    const has = (set: string[]) => (p: string) => set.includes(p);
    expect(
      findFfmpeg(root, {}, has(['/opt/homebrew/bin/ffmpeg', '/opt/homebrew/bin/ffprobe'])),
    ).toEqual({
      ffmpeg: '/opt/homebrew/bin/ffmpeg',
      ffprobe: '/opt/homebrew/bin/ffprobe',
    });
    // An ffmpeg without its ffprobe is not enough.
    expect(findFfmpeg(root, {}, has(['/opt/homebrew/bin/ffmpeg']))).toBeNull();
  });
});

describe('a whole install, its downloads and tools stood in', () => {
  it('unpacks this platform’s packages, the blocks and the fonts, and records the Mac’s own Chrome and FFmpeg', async () => {
    const root = tmp();
    const home = tmp();
    const ffdir = tmp();
    const chromeBin = path.join(home, 'Chrome');
    writeFileSync(chromeBin, '');
    writeFileSync(path.join(ffdir, 'ffmpeg'), '');
    writeFileSync(path.join(ffdir, 'ffprobe'), '');
    const fetched: string[] = [];
    const fakeFetch = (async (url: string) => {
      fetched.push(String(url));
      if (String(url).includes('fonts.googleapis.com')) {
        return new Response(
          "/* latin */ @font-face { font-family: 'Inter'; font-style: normal; font-weight: 400; src: url(https://fonts.gstatic.com/inter.woff2) format('woff2'); unicode-range: U+0000-00FF; }",
        );
      }
      if (String(url).includes('codeload.github.com')) return new Response('tarball of the tag');
      return new Response(TARBALL);
    }) as typeof fetch;
    const ran: string[][] = [];
    const run = async (cmd: string, args: readonly string[]): Promise<void> => {
      ran.push([cmd, ...args]);
      // Stand-in for tar: a package lands with its package.json; the tag's
      // tarball lands as the registry (one block naming a font) and the skills.
      if (cmd === 'tar' && args[1] === '-') {
        const dir = args[args.indexOf('-C') + 1] as string;
        const hf = dir.endsWith('hyperframes');
        writeFileSync(
          path.join(dir, 'package.json'),
          JSON.stringify({ version: hf ? '0.8.194' : '0.25.12' }),
        );
        if (hf) {
          mkdirSync(path.join(dir, 'bin'), { recursive: true });
          writeFileSync(path.join(dir, 'bin', 'hyperframes.mjs'), '');
        }
      } else if (cmd === 'tar') {
        const src = args[args.indexOf('-C') + 1] as string;
        mkdirSync(path.join(src, 'registry', 'blocks', 'title'), { recursive: true });
        mkdirSync(path.join(src, 'skills'), { recursive: true });
        writeFileSync(
          path.join(src, 'registry', 'blocks', 'title', 'index.html'),
          '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400&amp;display=swap">',
        );
      }
    };
    const notes: string[] = [];
    await installMotion((d) => notes.push(d), {
      root,
      home,
      env: { CHROME: chromeBin, FFMPEG: path.join(ffdir, 'ffmpeg') },
      platform: 'darwin',
      arch: 'arm64',
      fetch: fakeFetch,
      run,
      registryPin: PIN,
    });
    // This Mac's two packages, not the Linux build.
    expect(fetched.filter((u) => u.includes('registry.example'))).toEqual([
      'https://registry.example/hyperframes.tgz',
      'https://registry.example/esbuild-darwin-arm64.tgz',
    ]);
    // Neither Chrome nor FFmpeg was fetched: the Mac had both.
    expect(fetched.some((u) => /chrome-for-testing|martin-riedl/.test(u))).toBe(false);
    expect(ran.some(([cmd]) => cmd === 'ditto')).toBe(false);
    const manifest = JSON.parse(readFileSync(path.join(root, 'motion.json'), 'utf8'));
    expect(manifest.chrome).toBe(chromeBin);
    expect(manifest.ffmpeg).toBe(path.join(ffdir, 'ffmpeg'));
    expect(manifest.fonts).toBe(path.join(root, 'fonts'));
    const fonts = JSON.parse(readFileSync(path.join(root, 'fonts', 'fonts.json'), 'utf8'));
    expect(fonts.inter.faces[0]).toMatchObject({ weight: '400', style: 'normal' });
    expect(existsSync(path.join(root, 'fonts', 'inter', '400-normal-latin.woff2'))).toBe(true);
    expect(notes).toContain('Fetching the motion blocks…');

    // A second install fetches nothing it already has.
    fetched.length = 0;
    await installMotion(() => {}, {
      root,
      home,
      env: { CHROME: chromeBin, FFMPEG: path.join(ffdir, 'ffmpeg') },
      platform: 'darwin',
      arch: 'arm64',
      fetch: fakeFetch,
      run,
      // A copy already there is reused only once it matches the content pin.
      registryPin: {
        ...PIN,
        tree: treeHash([
          { name: 'registry', dir: path.join(root, 'src', 'registry') },
          { name: 'skills', dir: path.join(root, 'src', 'skills') },
        ]),
      },
    });
    expect(fetched).toEqual([]);
  });

  it('refuses a package that does not match its checksum', async () => {
    const root = tmp();
    const bad = (async () => new Response('not the package')) as unknown as typeof fetch;
    await expect(
      installMotion(() => {}, {
        root,
        home: tmp(),
        env: {},
        platform: 'darwin',
        arch: 'arm64',
        fetch: bad,
        run: async () => {},
      }),
    ).rejects.toThrow(/did not match its checksum/);
  });

  const stage = async (registryPin: { commit: string; sha256: string; tree: string }) => {
    const root = tmp();
    const home = tmp();
    const ffdir = tmp();
    writeFileSync(path.join(ffdir, 'ffmpeg'), '');
    writeFileSync(path.join(ffdir, 'ffprobe'), '');
    writeFileSync(path.join(home, 'Chrome'), '');
    const fakeFetch = (async (url: string) =>
      new Response(
        String(url).includes('codeload') ? 'a re-compressed archive' : TARBALL,
      )) as typeof fetch;
    const run = async (cmd: string, args: readonly string[]): Promise<void> => {
      if (cmd !== 'tar') return;
      const dir = args[args.indexOf('-C') + 1] as string;
      if (args[1] === '-') {
        writeFileSync(
          path.join(dir, 'package.json'),
          JSON.stringify({ version: dir.endsWith('hyperframes') ? '0.8.194' : '0.25.12' }),
        );
        mkdirSync(path.join(dir, 'bin'), { recursive: true });
        writeFileSync(path.join(dir, 'bin', 'hyperframes.mjs'), '');
        return;
      }
      mkdirSync(path.join(dir, 'registry', 'blocks'), { recursive: true });
      mkdirSync(path.join(dir, 'skills'), { recursive: true });
      writeFileSync(path.join(dir, 'registry', 'blocks', 'a.html'), '<p>a</p>');
      writeFileSync(path.join(dir, 'registry', 'b.json'), '{}');
      writeFileSync(path.join(dir, 'skills', 's.md'), 'skill');
    };
    const go = () =>
      installMotion(() => {}, {
        root,
        home,
        env: { CHROME: path.join(home, 'Chrome'), FFMPEG: path.join(ffdir, 'ffmpeg') },
        platform: 'darwin',
        arch: 'arm64',
        fetch: fakeFetch,
        run,
        registryPin,
      });
    return { root, go };
  };

  it('takes re-compressed archive bytes when the unpacked blocks match their pin', async () => {
    const { root, go } = await stage({ commit: 'c0ffee', sha256: 'not these bytes', tree: TREE });
    await go();
    expect(existsSync(path.join(root, 'src', 'registry', 'blocks', 'a.html'))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(root, 'motion.json'), 'utf8')).commit).toBe('c0ffee');
  });

  it('installs no blocks that match neither pin', async () => {
    const { root, go } = await stage({
      commit: 'c0ffee',
      sha256: 'not these bytes',
      tree: 'nor this tree',
    });
    await expect(go()).rejects.toThrow(/did not match their checksum/);
    expect(existsSync(path.join(root, 'src', 'registry'))).toBe(false);
    expect(existsSync(path.join(root, 'src.staging'))).toBe(false);
  });
});

/** The same three files hashed by an independent Python version of the rule. */
const TREE = '061007f5888bab978e0b55d1b79a2b8d9b909297716e270a2e7d300f23753f32';

describe('the content hash of the blocks', () => {
  it('is the same whatever archive they came from', () => {
    const d = tmp();
    mkdirSync(path.join(d, 'registry', 'blocks'), { recursive: true });
    mkdirSync(path.join(d, 'skills'), { recursive: true });
    writeFileSync(path.join(d, 'registry', 'blocks', 'a.html'), '<p>a</p>');
    writeFileSync(path.join(d, 'registry', 'b.json'), '{}');
    writeFileSync(path.join(d, 'skills', 's.md'), 'skill');
    expect(
      treeHash([
        { name: 'registry', dir: path.join(d, 'registry') },
        { name: 'skills', dir: path.join(d, 'skills') },
      ]),
    ).toBe(TREE);
  });
});

describe('a copy already on the Mac', () => {
  it('is fetched afresh when it is not the pinned content', async () => {
    const root = tmp();
    const home = tmp();
    const ffdir = tmp();
    writeFileSync(path.join(ffdir, 'ffmpeg'), '');
    writeFileSync(path.join(ffdir, 'ffprobe'), '');
    writeFileSync(path.join(home, 'Chrome'), '');
    // An old copy: a block someone changed.
    mkdirSync(path.join(root, 'src', 'registry', 'blocks'), { recursive: true });
    mkdirSync(path.join(root, 'src', 'skills'), { recursive: true });
    writeFileSync(path.join(root, 'src', 'registry', 'blocks', 'a.html'), '<p>changed</p>');
    const fetched: string[] = [];
    await installMotion(() => {}, {
      root,
      home,
      env: { CHROME: path.join(home, 'Chrome'), FFMPEG: path.join(ffdir, 'ffmpeg') },
      platform: 'darwin',
      arch: 'arm64',
      fetch: (async (url: string) => {
        fetched.push(String(url));
        return new Response(String(url).includes('codeload') ? 'a re-compressed archive' : TARBALL);
      }) as typeof fetch,
      run: async (cmd: string, args: readonly string[]) => {
        if (cmd !== 'tar') return;
        const dir = args[args.indexOf('-C') + 1] as string;
        if (args[1] === '-') {
          writeFileSync(
            path.join(dir, 'package.json'),
            JSON.stringify({ version: dir.endsWith('hyperframes') ? '0.8.194' : '0.25.12' }),
          );
          mkdirSync(path.join(dir, 'bin'), { recursive: true });
          writeFileSync(path.join(dir, 'bin', 'hyperframes.mjs'), '');
          return;
        }
        mkdirSync(path.join(dir, 'registry', 'blocks'), { recursive: true });
        mkdirSync(path.join(dir, 'skills'), { recursive: true });
        writeFileSync(path.join(dir, 'registry', 'blocks', 'a.html'), '<p>a</p>');
        writeFileSync(path.join(dir, 'registry', 'b.json'), '{}');
        writeFileSync(path.join(dir, 'skills', 's.md'), 'skill');
      },
      registryPin: { commit: 'c0ffee', sha256: 'not these bytes', tree: TREE },
    });
    expect(fetched.some((u) => u.includes('codeload'))).toBe(true);
    expect(readFileSync(path.join(root, 'src', 'registry', 'blocks', 'a.html'), 'utf8')).toBe(
      '<p>a</p>',
    );
  });
});
