import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { MODALITY_CATALOG } from './catalog.ts';
import {
  buildMfluxSaveCommand,
  buildWorkerCommand,
  bundledMlxVlmWheel,
  DEFAULT_PYTHON_VERSION,
  defaultWorkerEnv,
  GEN_WORKER_PATH_ENV,
  locksDir,
  MLX_VLM_COMMIT,
  MLX_VLM_RESOLVED_BEFORE,
  MLX_VLM_WHEEL,
  resolveWorkerScript,
  WORKER_ENV_IDS,
  workerEnvFor,
  workerEnvSpec,
  workerProcessEnv,
} from './worker-command.ts';

/** packages/gen-service/python — worker.py, wheels/, locks/, mlx-vlm-ming/. */
const PYTHON_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'python');
const WORKER = path.join(PYTHON_DIR, 'worker.py');
/** The 3D engine's prebuilt tree, which locks its Mage-Flow env the same way. */
const PREBUILT = path.resolve(PYTHON_DIR, '..', '..', 'gen3d-engine', 'prebuilt', 'darwin-arm64');

describe('which env a job runs in', () => {
  it('is its backend’s, unless the model names its own', () => {
    expect(defaultWorkerEnv('mflux')).toBe('image');
    expect(defaultWorkerEnv('mlx-audio')).toBe('audio');
    expect(defaultWorkerEnv('mlx-vlm')).toBe('design');
    expect(workerEnvFor('mflux', { workerEnv: 'image-qwen21' })).toBe('image-qwen21');
    expect(workerEnvFor('mlx-audio', {})).toBe('audio');
  });

  it('refuses a backend with no locked env rather than resolve one at launch', () => {
    for (const b of ['comfyui', 'hyperframes'] as const) {
      expect(() => defaultWorkerEnv(b)).toThrow(/no locked environment/);
    }
  });

  it('every live uv-worker model in the catalog has an env; Kokoro, Qwen-Image 2.1 and its Turbo their own', () => {
    const uvWorker = MODALITY_CATALOG.filter(
      (m) => ['mflux', 'mlx-audio', 'mlx-vlm'].includes(m.backend) && m.reserved !== true,
    );
    expect(uvWorker.length).toBeGreaterThan(4);
    for (const m of uvWorker) expect(WORKER_ENV_IDS).toContain(workerEnvFor(m.backend, m));
    const env = (id: string) => {
      const m = MODALITY_CATALOG.find((x) => x.id === id);
      return m === undefined ? undefined : workerEnvFor(m.backend, m);
    };
    expect(env('qwen-image-2.1')).toBe('image-qwen21');
    expect(env('qwen-image-2.1-turbo')).toBe('image-qwen21-turbo');
    expect(env('kokoro-82m')).toBe('audio-kokoro');
    expect(env('flux2-klein-4b')).toBe('image');
    expect(env('qwen3-tts-1.7b')).toBe('audio');
  });
});

describe('the worker command', () => {
  it('is the env’s own interpreter running worker.py — no uv, no resolve at launch', () => {
    expect(
      buildWorkerCommand({ envDir: '/s/gen/envs/image', workerScript: '/r/worker.py' }),
    ).toEqual({
      command: '/s/gen/envs/image/bin/python',
      args: ['/r/worker.py'],
    });
  });

  it('puts --serve after the script for the persistent mode, and only then', () => {
    expect(
      buildWorkerCommand({ envDir: '/e', workerScript: '/r/worker.py', serveMode: true }).args,
    ).toEqual(['/r/worker.py', '--serve']);
  });

  it('runs with the env’s bin first on PATH (the mflux console scripts) and VIRTUAL_ENV set', () => {
    const env = workerProcessEnv('/s/gen/envs/image', { PATH: '/usr/bin:/bin', HF_HOME: '/h' });
    expect(env.PATH).toBe(`/s/gen/envs/image/bin${path.delimiter}/usr/bin:/bin`);
    expect(env.VIRTUAL_ENV).toBe('/s/gen/envs/image');
    expect(env.HF_HOME).toBe('/h');
  });

  it('converts with the env’s own mflux-save', () => {
    expect(
      buildMfluxSaveCommand('/e', {
        model: '/rel',
        baseModel: 'qwen-image-2.1',
        bits: 4,
        dest: '/d',
      }),
    ).toEqual({
      command: '/e/bin/mflux-save',
      args: ['--model', '/rel', '--base-model', 'qwen-image-2.1', '-q', '4', '--path', '/d'],
    });
    expect(buildMfluxSaveCommand('/e', { model: '/rel', bits: 8, dest: '/d' }).args).toEqual([
      '--model',
      '/rel',
      '-q',
      '8',
      '--path',
      '/d',
    ]);
  });

  it('installs each env from its lock beside worker.py, on the worker’s Python', () => {
    expect(workerEnvSpec(WORKER, 'audio')).toEqual({
      id: 'audio',
      python: DEFAULT_PYTHON_VERSION,
      lockFile: path.join(PYTHON_DIR, 'locks', 'audio.lock.txt'),
    });
    expect(locksDir('/Resources/gen-worker/worker.py')).toBe('/Resources/gen-worker/locks');
  });
});

/** A lock file's requirements: one entry per package, with its hashes. */
function parseLock(file: string): { req: string; hashes: string[] }[] {
  const out: { req: string; hashes: string[] }[] = [];
  const text = readFileSync(file, 'utf8').replace(/\\\n\s*/g, ' ');
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (t.length === 0 || t.startsWith('#')) continue;
    const [req = '', ...rest] = t.split(/\s+--hash=/);
    out.push({ req: req.trim(), hashes: rest.map((h) => h.trim()) });
  }
  return out;
}

describe('the shipped locks', () => {
  const locks = [
    ...WORKER_ENV_IDS.map((id) => ({ id, file: workerEnvSpec(WORKER, id).lockFile })),
    { id: 'mageflow (3D engine)', file: path.join(PREBUILT, 'mflux.lock.txt') },
  ];

  it.each(locks)('$id: every package pinned exactly, every artifact hashed', ({ file }) => {
    const reqs = parseLock(file);
    expect(reqs.length).toBeGreaterThan(10);
    for (const { req, hashes } of reqs) {
      expect(hashes.length, req).toBeGreaterThan(0);
      for (const h of hashes) expect(h).toMatch(/^sha256:[0-9a-f]{64}$/);
      // name==version, a bundled wheel by relative path, or a pinned URL.
      expect(req).toMatch(
        /^([A-Za-z0-9_.-]+(\[[a-z0-9,_-]+\])?==\S+|\.{1,2}\/\S+\.whl|[a-z0-9-]+ @ https:\/\/\S+\.whl)$/,
      );
    }
  });

  it.each(locks)('$id: a bundled wheel is the one beside it, by the hash the lock carries', ({
    file,
  }) => {
    for (const { req, hashes } of parseLock(file).filter(
      (r) => r.req.endsWith('.whl') && r.req.startsWith('.'),
    )) {
      const wheel = path.resolve(path.dirname(file), req);
      expect(existsSync(wheel), wheel).toBe(true);
      const sha = createHash('sha256').update(readFileSync(wheel)).digest('hex');
      expect(hashes).toContain(`sha256:${sha}`);
    }
  });

  it.each(locks)('$id: no path from the machine it was locked on', ({ file }) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(/\/Users\/|file:\/\/|\/home\//);
  });

  it('carry none of the weight Bobble does not run', () => {
    const names = (file: string) =>
      parseLock(file).map((r) => r.req.split(/[=@ []/)[0]?.toLowerCase());
    for (const id of ['image', 'image-qwen21', 'image-qwen21-turbo'] as const) {
      const n = names(workerEnvSpec(WORKER, id).lockFile);
      for (const gone of [
        'torch',
        'opencv-python',
        'matplotlib',
        'twine',
        'fonttools',
        'hf-transfer',
      ])
        expect(n, `${id} ${gone}`).not.toContain(gone);
      expect(n).toContain('mlx');
    }
    const mage = names(path.join(PREBUILT, 'mflux.lock.txt'));
    for (const gone of ['torch', 'opencv-python', 'matplotlib', 'twine'])
      expect(mage).not.toContain(gone);
    for (const id of ['audio', 'audio-kokoro'] as const) {
      const n = names(workerEnvSpec(WORKER, id).lockFile);
      expect(n, id).not.toContain('sounddevice');
      expect(n, id).not.toContain('torch');
      expect(n).toContain('mlx-audio');
    }
    const kokoro = names(workerEnvSpec(WORKER, 'audio-kokoro').lockFile);
    expect(kokoro).toContain('misaki');
    expect(kokoro).toContain('en-core-web-sm');
    expect(kokoro).not.toContain('spacy-curated-transformers');
  });

  it('cap Pillow below 13 where mflux imports PIL._typing (13.0.0 broke those releases)', () => {
    for (const file of [
      workerEnvSpec(WORKER, 'image').lockFile,
      workerEnvSpec(WORKER, 'image-qwen21-turbo').lockFile,
      path.join(PREBUILT, 'mflux.lock.txt'),
    ]) {
      const pillow = parseLock(file).find((r) => r.req.startsWith('pillow=='));
      expect(pillow?.req, file).toMatch(/^pillow==12\./);
    }
    // mflux 0.24 stopped importing it and requires Pillow 13 itself.
    const q21 = parseLock(workerEnvSpec(WORKER, 'image-qwen21').lockFile);
    expect(q21.find((r) => r.req.startsWith('pillow=='))?.req).toMatch(/^pillow==13\./);
  });

  it('install the mflux release each model is catalogued on', () => {
    for (const m of MODALITY_CATALOG) {
      if (m.backend !== 'mflux' || m.reserved === true || m.mflux === undefined) continue;
      const lock = readFileSync(workerEnvSpec(WORKER, workerEnvFor(m.backend, m)).lockFile, 'utf8');
      const release = m.mflux.version ?? '0.18.0';
      expect(lock, m.id).toMatch(
        new RegExp(`mflux-${release.replace(/\./g, '\\.')}\\+bobble\\.lean`),
      );
    }
  });
});

describe('resolveWorkerScript', () => {
  const prev = process.env[GEN_WORKER_PATH_ENV];
  afterEach(() => {
    if (prev === undefined) delete process.env[GEN_WORKER_PATH_ENV];
    else process.env[GEN_WORKER_PATH_ENV] = prev;
  });

  it('honours an explicit override first', () => {
    expect(resolveWorkerScript('/explicit/worker.py')).toBe('/explicit/worker.py');
  });

  it('falls back to the env var', () => {
    delete process.env[GEN_WORKER_PATH_ENV];
    process.env[GEN_WORKER_PATH_ENV] = '/env/worker.py';
    expect(resolveWorkerScript()).toBe('/env/worker.py');
  });

  it('defaults to the bundled python/worker.py inside the package', () => {
    delete process.env[GEN_WORKER_PATH_ENV];
    const resolved = resolveWorkerScript();
    expect(resolved.endsWith(path.join('python', 'worker.py'))).toBe(true);
    expect(path.isAbsolute(resolved)).toBe(true);
  });
});

describe('the shipped mlx-vlm wheel matches its recipe', () => {
  const dir = path.join(PYTHON_DIR, 'mlx-vlm-ming');
  const script = readFileSync(path.join(dir, 'build-wheel.sh'), 'utf8');
  const field = (name: string): string | undefined =>
    new RegExp(`^${name}='?([^'\\s]+)'?`, 'm').exec(script)?.[1];

  it('ships the wheel the design lock names, beside worker.py', () => {
    expect(existsSync(path.join(PYTHON_DIR, 'worker.py'))).toBe(true);
    expect(existsSync(bundledMlxVlmWheel(path.join(PYTHON_DIR, 'worker.py')))).toBe(true);
  });

  it('builds from the pinned commit, at the pinned version, frozen at the same instant', () => {
    expect(field('SHA')).toBe(MLX_VLM_COMMIT);
    expect(MLX_VLM_WHEEL).toBe(`mlx_vlm-${field('VERSION')}-py3-none-any.whl`);
    expect(field('RESOLVED_BEFORE')).toBe(MLX_VLM_RESOLVED_BEFORE);
    // The source is checked, not trusted: a sha256 of the archive, 64 hex digits.
    expect(field('ARCHIVE_SHA256')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('records the resolution it was measured with (resolved.txt)', () => {
    const resolved = readFileSync(path.join(dir, 'resolved.txt'), 'utf8');
    expect(resolved).toContain(`--exclude-newer ${MLX_VLM_RESOLVED_BEFORE}`);
    expect(resolved).toContain('--no-build');
    expect(resolved).toContain(MLX_VLM_WHEEL);
    // Pins only (name==version): nothing floats inside a frozen env.
    const pins = resolved.split('\n').filter((l) => /^[a-z0-9]/i.test(l));
    expect(pins.length).toBeGreaterThan(0);
    for (const pin of pins) expect(pin).toMatch(/^[A-Za-z0-9_.-]+==\S+/);
  });

  it('is the wheel the README documents (sha256)', () => {
    const wheel = readFileSync(bundledMlxVlmWheel(path.join(PYTHON_DIR, 'worker.py')));
    const sha = createHash('sha256').update(wheel).digest('hex');
    expect(readFileSync(path.join(dir, 'README.md'), 'utf8')).toContain(sha);
  });

  it('carries exactly the four patches, each confined to the Ming model', () => {
    const patches = readdirSync(path.join(dir, 'patches')).sort();
    expect(patches).toEqual([
      '0001-on-step-callback.patch',
      '0002-encode-once-many-seeds.patch',
      '0003-per-layer-quantization.patch',
      '0004-per-layer-eval.patch',
    ]);
    for (const name of patches) {
      const body = readFileSync(path.join(dir, 'patches', name), 'utf8');
      const touched = [...body.matchAll(/^\+\+\+ b\/(\S+)/gm)].map((m) => m[1]);
      expect(touched.length).toBeGreaterThan(0);
      for (const file of touched)
        expect(file).toMatch(/^mlx_vlm\/models\/ming_image\/[a-z_]+\.py$/);
    }
  });
});
