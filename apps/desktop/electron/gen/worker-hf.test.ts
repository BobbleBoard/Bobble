import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { adoptUserHubCopies, genWorkerHfEnv, userHfHome, workersHfHome } from './worker-hf';

const HOME = '/Users/someone';
const OURS = '/support/gen3d/hf';

describe('the gen workers’ Hugging Face cache', () => {
  it('is the workers’ hub the 3D engine and dictation use, under the support root', () => {
    expect(workersHfHome('/support')).toBe(path.join('/support', 'gen3d', 'hf'));
  });

  it('every repo holds its own files: huggingface_hub’s shared blob store is off', () => {
    // Its relative links into hub/blobs/ point at nothing once a repo is shelved.
    expect(
      genWorkerHfEnv({ env: {}, home: HOME, hfHome: OURS, exists: () => false }),
    ).toMatchObject({
      HF_HUB_DISABLE_SHARED_BLOBS: '1',
    });
  });

  it('sets HF_HOME to it, never leaving the user’s ~/.cache/huggingface as the default', () => {
    const env = genWorkerHfEnv({ env: {}, home: HOME, hfHome: OURS, exists: () => false });
    expect(env).toEqual({ HF_HOME: OURS, HF_HUB_DISABLE_SHARED_BLOBS: '1' });
  });
});

describe('the token', () => {
  it('uses Bobble’s own token when its cache has one', () => {
    const env = genWorkerHfEnv({
      env: {},
      home: HOME,
      hfHome: OURS,
      exists: (p) => p === `${OURS}/token`,
    });
    expect(env.HF_TOKEN_PATH).toBeUndefined();
  });

  it('otherwise points at the token the user saved with `hf auth login`', () => {
    const theirs = `${HOME}/.cache/huggingface/token`;
    const env = genWorkerHfEnv({ env: {}, home: HOME, hfHome: OURS, exists: (p) => p === theirs });
    expect(env).toEqual({ HF_HOME: OURS, HF_HUB_DISABLE_SHARED_BLOBS: '1', HF_TOKEN_PATH: theirs });
  });

  it('follows the user’s own HF_HOME, or XDG_CACHE_HOME, to find it', () => {
    expect(userHfHome({ HF_HOME: '/hf' }, HOME)).toBe('/hf');
    expect(userHfHome({ XDG_CACHE_HOME: '/xdg' }, HOME)).toBe('/xdg/huggingface');
    expect(userHfHome({}, HOME)).toBe(`${HOME}/.cache/huggingface`);
    const env = genWorkerHfEnv({
      env: { HF_HOME: '/hf' },
      home: HOME,
      hfHome: OURS,
      exists: (p) => p === '/hf/token',
    });
    expect(env.HF_TOKEN_PATH).toBe('/hf/token');
    expect(env.HF_HOME).toBe(OURS);
  });

  it('leaves an inherited HF_TOKEN_PATH alone (it wins, as before)', () => {
    const env = genWorkerHfEnv({
      env: { HF_TOKEN_PATH: '/mine/token' },
      home: HOME,
      hfHome: OURS,
      exists: () => true,
    });
    expect(env).toEqual({ HF_HOME: OURS, HF_HUB_DISABLE_SHARED_BLOBS: '1' });
  });

  it('with no token anywhere, sets none', () => {
    expect(genWorkerHfEnv({ env: {}, home: HOME, hfHome: OURS, exists: () => false })).toEqual({
      HF_HOME: OURS,
      HF_HUB_DISABLE_SHARED_BLOBS: '1',
    });
  });
});

describe('what the old leak left in the user’s cache', () => {
  const made: string[] = [];
  afterEach(() => {
    for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const KLEIN = 'RunPod/FLUX.2-klein-4B-mflux-4bit';
  const ENTRY = 'models--RunPod--FLUX.2-klein-4B-mflux-4bit';

  /** A user's hub holding klein the way huggingface_hub lays it out, and an empty Bobble hub. */
  function world() {
    const root = mkdtempSync(path.join(tmpdir(), 'worker-hf-'));
    made.push(root);
    const theirs = path.join(root, 'home', '.cache', 'huggingface');
    const repo = path.join(theirs, 'hub', ENTRY);
    mkdirSync(path.join(repo, 'blobs'), { recursive: true });
    mkdirSync(path.join(repo, 'snapshots', 'abc'), { recursive: true });
    mkdirSync(path.join(repo, 'refs'));
    writeFileSync(path.join(repo, 'blobs', 'sha1'), 'weights');
    writeFileSync(path.join(repo, 'refs', 'main'), 'abc');
    symlinkSync('../../blobs/sha1', path.join(repo, 'snapshots', 'abc', 'model.safetensors'));
    return { home: path.join(root, 'home'), theirs, hfHome: path.join(root, 'support', 'hf') };
  }
  // The real clone is APFS clonefile; a plain copy stands in so this runs on any filesystem.
  const plainCopy = (src: string, dest: string) =>
    cp(src, dest, { recursive: true, verbatimSymlinks: true });

  /** A deduplicated user cache: the repo's blobs are links into a store shared by the whole hub. */
  function sharedStoreWorld() {
    const w = world();
    const repo = path.join(w.theirs, 'hub', ENTRY);
    mkdirSync(path.join(w.theirs, 'hub', 'blobs', 'aa'), { recursive: true });
    writeFileSync(path.join(w.theirs, 'hub', 'blobs', 'aa', 'sha1'), 'shared weights');
    rmSync(path.join(repo, 'blobs', 'sha1'));
    symlinkSync('../../blobs/aa/sha1', path.join(repo, 'blobs', 'sha1'));
    // And one the user's own cache cannot resolve either.
    symlinkSync('../../blobs/zz/gone', path.join(repo, 'blobs', 'sha2'));
    return w;
  }

  it('clones a repo Bobble lacks into Bobble’s hub, links intact, the user’s copy untouched', async () => {
    const w = world();
    const adopted = await adoptUserHubCopies([KLEIN], {
      env: {},
      home: w.home,
      hfHome: w.hfHome,
      clone: plainCopy,
    });
    expect(adopted).toEqual([KLEIN]);
    const ours = path.join(w.hfHome, 'hub', ENTRY);
    const link = path.join(ours, 'snapshots', 'abc', 'model.safetensors');
    expect(readlinkSync(link)).toBe('../../blobs/sha1');
    expect(readFileSync(link, 'utf8')).toBe('weights');
    expect(existsSync(path.join(w.theirs, 'hub', ENTRY, 'blobs', 'sha1'))).toBe(true);
    // No half clone left beside it.
    expect(readdirSync(path.join(w.hfHome, 'hub'))).toEqual([ENTRY]);
  });

  it('brings in the bytes behind links that leave the repo (a deduplicated cache)', async () => {
    const w = sharedStoreWorld();
    const adopted = await adoptUserHubCopies([KLEIN], {
      env: {},
      home: w.home,
      hfHome: w.hfHome,
      clone: plainCopy,
      cloneFile: (src, dest) => cp(src, dest),
    });
    expect(adopted).toEqual([KLEIN]);
    const ours = path.join(w.hfHome, 'hub', ENTRY);
    const blob = path.join(ours, 'blobs', 'sha1');
    expect(lstatSync(blob).isFile()).toBe(true);
    expect(readFileSync(path.join(ours, 'snapshots', 'abc', 'model.safetensors'), 'utf8')).toBe(
      'shared weights',
    );
    // The unresolvable one is dropped, so the hub fetches that file.
    expect(existsSync(path.join(ours, 'blobs', 'sha2'))).toBe(false);
    expect(lstatSync(path.join(w.theirs, 'hub', ENTRY, 'blobs', 'sha1')).isSymbolicLink()).toBe(
      true,
    );
  });

  it('leaves a repo Bobble already has (a download, or a link onto its shelf) alone', async () => {
    const w = world();
    mkdirSync(path.join(w.hfHome, 'hub'), { recursive: true });
    symlinkSync('../../../shelf/klein', path.join(w.hfHome, 'hub', ENTRY));
    const adopted = await adoptUserHubCopies([KLEIN], {
      env: {},
      home: w.home,
      hfHome: w.hfHome,
      clone: plainCopy,
    });
    expect(adopted).toEqual([]);
    expect(lstatSync(path.join(w.hfHome, 'hub', ENTRY)).isSymbolicLink()).toBe(true);
  });

  it('when the copy fails part-way, leaves nothing behind and lets the job download', async () => {
    const w = world();
    const skipped: string[] = [];
    const adopted = await adoptUserHubCopies([KLEIN, 'Org/not-there'], {
      env: {},
      home: w.home,
      hfHome: w.hfHome,
      clone: async (src, dest) => {
        await plainCopy(src, dest); // a partial copy, then the refusal
        throw new Error('ENOSPC: no space left on device, copyfile');
      },
      onSkip: (repo) => skipped.push(repo),
    });
    expect(adopted).toEqual([]);
    expect(skipped).toEqual([KLEIN]);
    expect(readdirSync(path.join(w.hfHome, 'hub'))).toEqual([]);
  });

  it('does nothing when the user’s HF_HOME is Bobble’s own', async () => {
    const w = world();
    const adopted = await adoptUserHubCopies([KLEIN], {
      env: { HF_HOME: w.theirs },
      home: w.home,
      hfHome: w.theirs,
      clone: plainCopy,
    });
    expect(adopted).toEqual([]);
  });

  it.runIf(process.platform === 'darwin')(
    'the default clone works on this Mac’s disk (APFS)',
    async () => {
      const w = sharedStoreWorld();
      expect(
        await adoptUserHubCopies([KLEIN], { env: {}, home: w.home, hfHome: w.hfHome }),
      ).toEqual([KLEIN]);
      expect(
        readFileSync(
          path.join(w.hfHome, 'hub', ENTRY, 'snapshots', 'abc', 'model.safetensors'),
          'utf8',
        ),
      ).toBe('shared weights');
    },
  );
});
