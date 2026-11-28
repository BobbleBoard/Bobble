import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  applyHubRelinks,
  gen3dHubRepos,
  type HubRelink,
  planHubRelinks,
  relinkAtBoot,
  relinkShelvedHubRepos,
  workerHubRepos,
} from './hub-relink';

/** Every scratch world a test made, removed at the end (nothing left in the temp dir). */
const worlds: string[] = [];
afterAll(() => {
  for (const w of worlds) rmSync(w, { recursive: true, force: true });
});

/** A scratch cache + library, and a helper that shelves a repo in the hub layout. */
function scratch() {
  const root = mkdtempSync(join(tmpdir(), 'pd-hub-relink-'));
  worlds.push(root);
  const cache = join(root, 'cache');
  const lib = join(root, 'Models');
  const hub = join(cache, 'gen3d', 'hf', 'hub');
  mkdirSync(join(cache, 'gen3d'), { recursive: true });
  /** `<lib>/<shelf>/<folder>` as the migration leaves it: blobs + a snapshot linking into them. */
  const shelveHubRepo = (shelf: string, folder: string, rev = 'abc123'): string => {
    const dir = join(lib, ...shelf.split('/'), folder);
    mkdirSync(join(dir, 'blobs'), { recursive: true });
    mkdirSync(join(dir, 'refs'), { recursive: true });
    mkdirSync(join(dir, 'snapshots', rev), { recursive: true });
    writeFileSync(join(dir, 'blobs', 'b10b'), '{"_class_name": "Trellis2ImageTo3DPipeline"}');
    writeFileSync(join(dir, 'refs', 'main'), rev);
    symlinkSync(join('..', '..', 'blobs', 'b10b'), join(dir, 'snapshots', rev, 'model_index.json'));
    return dir;
  };
  return { root, cache, lib, hub, shelveHubRepo };
}

describe('the 3D engine’s hub repos', () => {
  it('names every source and every legacy repo, each once, in the catalog’s spelling', () => {
    const repos = gen3dHubRepos();
    expect(repos).toContain('microsoft/TRELLIS.2-4B');
    expect(repos).toContain('Roblox/cubepart');
    expect(repos).toContain('Qwen/Qwen3-VL-4B-Instruct');
    // Hi3D's weights and the encoders it pins.
    expect(repos).toContain('devin-lai/Hi3Dv1.0-mlx-shared');
    expect(repos).toContain('facebook/dinov2-large');
    // Mage-Flow left the engine (2026-11-27): its repos are not the engine's.
    expect(repos.some((r) => /mage-flow/i.test(r))).toBe(false);
    expect(new Set(repos).size).toBe(repos.length);
  });
});

describe('the image and voice workers’ repos', () => {
  it('are relinked too: they share the hub cache since 2026-11-27', () => {
    const repos = workerHubRepos();
    for (const r of gen3dHubRepos()) expect(repos).toContain(r);
    expect(repos).toContain('RunPod/FLUX.2-klein-4B-mflux-4bit');
    expect(repos).toContain('Qwen/Qwen3-TTS-12Hz-1.7B-Base');
    expect(repos).toContain('mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit');
    expect(new Set(repos).size).toBe(repos.length);
  });
});

describe('putting back the links a reset 3D cache lost', () => {
  it('links a shelved repo back under its exact hub spelling, relative, reaching the snapshot', () => {
    const s = scratch();
    const shelf = s.shelveHubRepo('3D/Generation', 'microsoft__trellis.2-4b');
    const { linked, failed } = relinkShelvedHubRepos(s.cache, s.lib);
    expect(failed).toEqual([]);
    expect(linked.map((r) => r.repo)).toEqual(['microsoft/TRELLIS.2-4B']);
    const at = join(s.hub, 'models--microsoft--TRELLIS.2-4B');
    // The catalog's spelling — the hub cache is keyed by it on a case-sensitive volume.
    expect(readdirSync(s.hub)).toEqual(['models--microsoft--TRELLIS.2-4B']);
    expect(lstatSync(at).isSymbolicLink()).toBe(true);
    // Relative, as the migration writes it, so the pair survives moving together.
    expect(readlinkSync(at).startsWith('/')).toBe(false);
    expect(realpathSync(at)).toBe(realpathSync(shelf));
    // What the engine reads: refs/main, then the snapshot's file through the blob link.
    expect(readFileSync(join(at, 'refs', 'main'), 'utf8')).toBe('abc123');
    expect(readFileSync(join(at, 'snapshots', 'abc123', 'model_index.json'), 'utf8')).toContain(
      'Trellis2ImageTo3DPipeline',
    );
  });

  it('finds a repo on whichever shelf holds it (a support model on Support)', () => {
    const s = scratch();
    s.shelveHubRepo('Support', 'qwen__qwen3-vl-4b-instruct');
    s.shelveHubRepo('3D/Generation', 'devin-lai__hi3dv1.0-mlx-shared');
    const { linked } = relinkShelvedHubRepos(s.cache, s.lib);
    expect(linked.map((r) => r.repo).sort()).toEqual([
      'Qwen/Qwen3-VL-4B-Instruct',
      'devin-lai/Hi3Dv1.0-mlx-shared',
    ]);
    expect(realpathSync(join(s.hub, 'models--Qwen--Qwen3-VL-4B-Instruct'))).toBe(
      realpathSync(join(s.lib, 'Support', 'qwen__qwen3-vl-4b-instruct')),
    );
  });

  it('never touches an entry that is there in any form', () => {
    const s = scratch();
    s.shelveHubRepo('3D/Generation', 'microsoft__trellis.2-4b');
    s.shelveHubRepo('3D/Generation', 'roblox__cubepart');
    s.shelveHubRepo('Support', 'qwen__qwen3-vl-4b-instruct');
    mkdirSync(s.hub, { recursive: true });
    // A real folder (a download under way, or one not migrated yet)…
    mkdirSync(join(s.hub, 'models--microsoft--TRELLIS.2-4B', 'blobs'), { recursive: true });
    // …a link somewhere else…
    symlinkSync('/somewhere/else', join(s.hub, 'models--Roblox--cubepart'));
    // …even a dangling link: someone put it there, and it is not ours to judge.
    symlinkSync(join(s.root, 'gone'), join(s.hub, 'models--Qwen--Qwen3-VL-4B-Instruct'));
    const { linked } = relinkShelvedHubRepos(s.cache, s.lib);
    expect(linked).toEqual([]);
    expect(lstatSync(join(s.hub, 'models--microsoft--TRELLIS.2-4B')).isDirectory()).toBe(true);
    expect(readlinkSync(join(s.hub, 'models--Roblox--cubepart'))).toBe('/somewhere/else');
    expect(readlinkSync(join(s.hub, 'models--Qwen--Qwen3-VL-4B-Instruct'))).toBe(
      join(s.root, 'gone'),
    );
  });

  it('links only a folder in the hub layout — never a model store folder of the same name', () => {
    const s = scratch();
    // The model store keeps plain files + model.json, which no hub cache can read.
    const plain = join(s.lib, '3D', 'Generation', 'comfy-org__trellis.2');
    mkdirSync(join(plain, 'diffusion_models'), { recursive: true });
    writeFileSync(join(plain, 'model.json'), '{}');
    expect(relinkShelvedHubRepos(s.cache, s.lib).linked).toEqual([]);
    expect(existsSync(s.hub)).toBe(false);
  });

  it('leaves alone a repo being downloaded, and is idempotent', () => {
    const s = scratch();
    s.shelveHubRepo('3D/Generation', 'microsoft__trellis.2-4b');
    s.shelveHubRepo('3D/Generation', 'roblox__cubepart');
    const first = relinkShelvedHubRepos(s.cache, s.lib, new Set(['Roblox/cubepart']));
    expect(first.linked.map((r) => r.repo)).toEqual(['microsoft/TRELLIS.2-4B']);
    expect(relinkShelvedHubRepos(s.cache, s.lib, new Set(['Roblox/cubepart'])).linked).toEqual([]);
    // Once the download is over, the next boot links it.
    expect(relinkShelvedHubRepos(s.cache, s.lib).linked.map((r) => r.repo)).toEqual([
      'Roblox/cubepart',
    ]);
    expect(relinkShelvedHubRepos(s.cache, s.lib).linked).toEqual([]);
  });

  it('plans nothing where there is no library', () => {
    const s = scratch();
    expect(
      planHubRelinks({
        cacheRoot: s.cache,
        libraryRoot: join(s.root, 'nope'),
        repos: gen3dHubRepos(),
      }),
    ).toEqual([]);
  });

  it('takes the first shelf in the sidebar order when two hold the same folder', () => {
    const plan = planHubRelinks(
      { cacheRoot: '/c', libraryRoot: '/L', repos: ['microsoft/TRELLIS.2-4B'] },
      {
        present: () => false,
        isHubRepo: (p) =>
          p === '/L/3D/Generation/microsoft__trellis.2-4b' ||
          p === '/L/Unsorted/microsoft__trellis.2-4b',
      },
    );
    expect(plan).toEqual([
      {
        repo: 'microsoft/TRELLIS.2-4B',
        at: '/c/gen3d/hf/hub/models--microsoft--TRELLIS.2-4B',
        to: '/L/3D/Generation/microsoft__trellis.2-4b',
      },
    ]);
  });

  it('at boot says what it did, and a link it cannot make costs nothing else', () => {
    const s = scratch();
    s.shelveHubRepo('3D/Generation', 'microsoft__trellis.2-4b');
    const said: [string, string, Record<string, unknown>][] = [];
    const log = {
      info: (m: string, d: Record<string, unknown>) => said.push(['info', m, d]),
      warn: (m: string, d: Record<string, unknown>) => said.push(['warn', m, d]),
    };
    relinkAtBoot(s.cache, s.lib, new Set(), log);
    expect(said).toEqual([
      [
        'info',
        'hub link put back',
        {
          repo: 'microsoft/TRELLIS.2-4B',
          to: join(s.lib, '3D', 'Generation', 'microsoft__trellis.2-4b'),
        },
      ],
    ]);
    // A cache whose `hf` is a FILE: no folder can be made under it. Reported, not thrown.
    const t = scratch();
    t.shelveHubRepo('3D/Generation', 'microsoft__trellis.2-4b');
    writeFileSync(join(t.cache, 'gen3d', 'hf'), 'not a folder');
    said.length = 0;
    expect(() => relinkAtBoot(t.cache, t.lib, new Set(), log)).not.toThrow();
    expect(said.map(([level, m, d]) => [level, m, d.repo])).toEqual([
      ['warn', 'hub link not put back', 'microsoft/TRELLIS.2-4B'],
    ]);
  });

  it('reports a link it could not make and makes the rest', () => {
    const plan: HubRelink[] = [
      { repo: 'a/one', at: '/c/gen3d/hf/hub/models--a--one', to: '/L/Support/a__one' },
      { repo: 'b/two', at: '/c/gen3d/hf/hub/models--b--two', to: '/L/Support/b__two' },
    ];
    const made: [string, string][] = [];
    const { linked, failed } = applyHubRelinks(plan, {
      mkdirp: () => undefined,
      symlink: (target, at) => {
        if (at.endsWith('one')) throw Object.assign(new Error('nope'), { code: 'EACCES' });
        made.push([target, at]);
      },
    });
    expect(failed).toEqual([{ relink: plan[0], why: 'EACCES' }]);
    expect(linked).toEqual([plan[1]]);
    expect(made).toEqual([['../../../../L/Support/b__two', '/c/gen3d/hf/hub/models--b--two']]);
  });
});
