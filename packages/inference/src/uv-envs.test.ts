import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EMPTY_LEDGER,
  keepOneUvEnv,
  liveEnvIds,
  parseLedger,
  parseUvEnvWhere,
  planRetirement,
  requirementRole,
  retireUvEnv,
  UV_ENV_WHERE_SCRIPT,
  uvEnvRole,
  uvEnvWhereArgs,
} from './uv-envs.js';
import type { UvProbeChild } from './uv-run.js';

const MFLUX = ['--no-project', '--python', '3.12', '--with', 'mflux==0.18.0'];
const WHEEL = '/app/gen-worker/wheels/mflux-0.19.2+bobble.qwen21.te8-py3-none-any.whl';

describe('requirementRole', () => {
  it('drops the version: a pin bump is the same role', () => {
    expect(requirementRole('mflux==0.18.0')).toBe('mflux');
    expect(requirementRole('mflux==0.19.0')).toBe('mflux');
    expect(requirementRole('transformers>=4.35,<5')).toBe('transformers');
    expect(requirementRole('huggingface_hub==0.34.4')).toBe('huggingface-hub');
  });

  it('keeps extras, normalised and sorted', () => {
    expect(requirementRole('misaki[en]')).toBe('misaki[en]');
    expect(requirementRole('Foo_Bar[B, a]==1')).toBe('foo-bar[a,b]');
  });

  it("names a wheel file by its package: a rebuilt bundled wheel replaces the old one, PyPI's release stays apart", () => {
    expect(requirementRole(WHEEL)).toBe('mflux (file)');
    expect(requirementRole('/x/wheels/mflux-0.20.0+bobble.qwen21.te9-py3-none-any.whl')).toBe(
      'mflux (file)',
    );
    expect(requirementRole('/x/mlx_vlm-0.7.3.dev0+bobble.ming-py3-none-any.whl')).toBe(
      'mlx-vlm (file)',
    );
    expect(requirementRole(WHEEL)).not.toBe(requirementRole('mflux==0.19.2'));
  });
});

describe('uvEnvRole', () => {
  it("is the same role across a module's pin bump", () => {
    const bumped = ['--no-project', '--python', '3.12', '--with', 'mflux==0.19.0'];
    expect(uvEnvRole(bumped)).toBe(uvEnvRole(MFLUX));
    expect(uvEnvRole(MFLUX)).toBe('python 3.12: mflux');
  });

  it('tells apart envs the app needs side by side', () => {
    const qwenTts = ['--no-project', '--python', '3.12', '--with', 'mlx-audio==0.4.5'];
    const kokoro = [...qwenTts, '--with', 'misaki[en]'];
    expect(uvEnvRole(kokoro)).not.toBe(uvEnvRole(qwenTts));
    const qwenImage = ['--no-project', '--python', '3.12', '--with', WHEEL];
    expect(uvEnvRole(qwenImage)).not.toBe(uvEnvRole(MFLUX));
    expect(uvEnvRole(['--python', '3.11', '--with', 'mflux==0.18.0'])).not.toBe(uvEnvRole(MFLUX));
  });

  it('ignores flags that only steer the resolve, and the order of --with', () => {
    const frozen = [
      '--no-project',
      '--python',
      '3.12',
      '--no-build',
      '--exclude-newer',
      '2026-09-24T00:00:00Z',
      '--with',
      'b==1',
      '--with',
      'a==2',
    ];
    const later = ['--python=3.12', '--with=a==3', '--exclude-newer', '2026-12-01T00:00:00Z'];
    expect(uvEnvRole([...later, '--with', 'b==9'])).toBe(uvEnvRole(frozen));
  });
});

describe('a locked env', () => {
  it('is named by its lock file, whatever it pins today', () => {
    const a = [
      '--no-project',
      '--python',
      '3.12',
      '--with-requirements',
      '/app/python/sidecar.lock.txt',
    ];
    const b = [
      '--no-project',
      '--python',
      '3.12',
      '--with-requirements',
      '/other/python/sidecar.lock.txt',
    ];
    expect(uvEnvRole(a)).toBe('python 3.12: requirements sidecar.lock.txt');
    expect(uvEnvRole(b)).toBe(uvEnvRole(a));
  });
});

describe('the where-probe', () => {
  it('is an offline run of the same env, printing the cached env from sys.path', () => {
    expect(uvEnvWhereArgs(MFLUX)).toEqual([
      'run',
      '--offline',
      ...MFLUX,
      'python',
      '-c',
      UV_ENV_WHERE_SCRIPT,
    ]);
  });

  it("reads uv's cache root and the env's archive id from its output", () => {
    const out = '/Users/u/.cache/uv/archive-v0/yWq6eHgoy2zS76Bp/lib/python3.12/site-packages\n';
    expect(parseUvEnvWhere(out)).toEqual({
      cacheDir: '/Users/u/.cache/uv',
      id: 'yWq6eHgoy2zS76Bp',
    });
    expect(parseUvEnvWhere('')).toBeNull();
    expect(parseUvEnvWhere('/somewhere/else/lib/python3.12/site-packages')).toBeNull();
  });
});

describe('liveEnvIds', () => {
  it('finds envs named on a command line and through a live overlay', () => {
    const ps = [
      'node electron',
      '/c/uv/builds-v0/.tmpAbC123/bin/python /app/worker.py',
      '/c/uv/archive-v0/DirectId01/bin/python -m something',
    ].join('\n');
    const overlays: Record<string, string> = {
      '/c/uv/builds-v0/.tmpAbC123':
        'import site; site.addsitedir("/c/uv/archive-v0/OverlayId1/lib/python3.12/site-packages")',
    };
    const live = liveEnvIds(ps, '/c/uv', (dir) => overlays[dir] ?? null);
    expect([...live].sort()).toEqual(['DirectId01', 'OverlayId1']);
  });

  it('a leaked overlay with no process does not count', () => {
    const live = liveEnvIds(
      'node electron\n',
      '/c/uv',
      () => 'site.addsitedir("/c/uv/archive-v0/StaleId001/x")',
    );
    expect(live.size).toBe(0);
  });
});

describe('planRetirement', () => {
  const now = '2026-11-27T00:00:00.000Z';

  it('first launch: records the env, retires nothing', () => {
    const plan = planRetirement(EMPTY_LEDGER, 'python 3.12: mflux', 'EnvA000001', new Set(), now);
    expect(plan.retire).toEqual([]);
    expect(plan.next.roles['python 3.12: mflux']?.id).toBe('EnvA000001');
  });

  it("a pin change retires the role's previous env, and only that", () => {
    const ledger = {
      version: 1 as const,
      roles: {
        'python 3.12: mflux': { id: 'EnvA000001', at: now },
        'python 3.12: mlx-audio': { id: 'Audio00001', at: now },
      },
      pending: [],
    };
    const plan = planRetirement(ledger, 'python 3.12: mflux', 'EnvB000002', new Set(), now);
    expect(plan.retire).toEqual(['EnvA000001']);
    expect(plan.next.roles['python 3.12: mlx-audio']?.id).toBe('Audio00001');
  });

  it('the same env again retires nothing', () => {
    const ledger = {
      version: 1 as const,
      roles: { r: { id: 'EnvA000001', at: now } },
      pending: [],
    };
    expect(planRetirement(ledger, 'r', 'EnvA000001', new Set(), now).retire).toEqual([]);
  });

  it('an env a running process holds waits, and goes on a later launch once free', () => {
    const ledger = {
      version: 1 as const,
      roles: { r: { id: 'EnvA000001', at: now } },
      pending: [],
    };
    const held = planRetirement(ledger, 'r', 'EnvB000002', new Set(['EnvA000001']), now);
    expect(held.retire).toEqual([]);
    expect(held.next.pending).toEqual(['EnvA000001']);
    const later = planRetirement(held.next, 'other', 'EnvC000003', new Set(), now);
    expect(later.retire).toEqual(['EnvA000001']);
    expect(later.next.pending).toEqual([]);
  });

  it('never retires an env another role still names', () => {
    const ledger = {
      version: 1 as const,
      roles: { r: { id: 'Shared0001', at: now }, s: { id: 'Shared0001', at: now } },
      pending: [],
    };
    expect(planRetirement(ledger, 'r', 'EnvB000002', new Set(), now).retire).toEqual([]);
  });

  it('with no process table, nothing goes', () => {
    const ledger = {
      version: 1 as const,
      roles: { r: { id: 'EnvA000001', at: now } },
      pending: [],
    };
    const plan = planRetirement(ledger, 'r', 'EnvB000002', null, now);
    expect(plan.retire).toEqual([]);
    expect(plan.next.pending).toEqual(['EnvA000001']);
  });

  it('an unreadable ledger is a fresh one', () => {
    expect(parseLedger(null)).toEqual(EMPTY_LEDGER);
    expect(parseLedger('{not json')).toEqual(EMPTY_LEDGER);
    expect(parseLedger('{"version":2,"roles":{}}')).toEqual(EMPTY_LEDGER);
    expect(
      parseLedger('{"version":1,"roles":{"r":{"id":"../../x"}},"pending":["ok_id_0001", 3]}'),
    ).toEqual({ version: 1, roles: {}, pending: ['ok_id_0001'] });
  });
});

/** A scratch uv cache with environments laid out the way uv lays them out. */
function scratchCache(): { dir: string; addEnv: (id: string, bucket?: string) => string } {
  const dir = mkdtempSync(join(tmpdir(), 'uv-envs-test-'));
  mkdirSync(join(dir, 'archive-v0'), { recursive: true });
  mkdirSync(join(dir, 'environments-v2'), { recursive: true });
  const addEnv = (id: string, bucket = 'c064826a5a85da8e'): string => {
    const env = join(dir, 'archive-v0', id);
    mkdirSync(join(env, 'lib', 'python3.12', 'site-packages'), { recursive: true });
    writeFileSync(join(env, 'pyvenv.cfg'), 'home = /py\n');
    mkdirSync(join(dir, 'environments-v2', bucket), { recursive: true });
    const link = join(dir, 'environments-v2', bucket, `h-${id}`);
    symlinkSync(`../../archive-v0/${id}`, link);
    return link;
  };
  return { dir, addEnv };
}

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('retireUvEnv', () => {
  it('removes the env folder and every environments-v2 link to it', async () => {
    const c = scratchCache();
    made.push(c.dir);
    const link = c.addEnv('EnvA000001');
    const keep = c.addEnv('EnvB000002');
    expect(await retireUvEnv(c.dir, 'EnvA000001')).toBe(true);
    expect(existsSync(join(c.dir, 'archive-v0', 'EnvA000001'))).toBe(false);
    expect(existsSync(link)).toBe(false);
    expect(existsSync(keep)).toBe(true);
    expect(existsSync(join(c.dir, 'archive-v0', 'EnvB000002', 'pyvenv.cfg'))).toBe(true);
  });

  it('refuses an archive entry that is not an environment (an unpacked wheel)', async () => {
    const c = scratchCache();
    made.push(c.dir);
    mkdirSync(join(c.dir, 'archive-v0', 'Wheel00001', 'mflux'), { recursive: true });
    expect(await retireUvEnv(c.dir, 'Wheel00001')).toBe(false);
    expect(existsSync(join(c.dir, 'archive-v0', 'Wheel00001', 'mflux'))).toBe(true);
  });

  it('refuses an id that could walk out of the cache', async () => {
    const c = scratchCache();
    made.push(c.dir);
    expect(await retireUvEnv(c.dir, '../../etc')).toBe(false);
  });
});

/** A where-probe child that prints `out` and exits `code`. */
function whereChild(out: string, code = 0): UvProbeChild {
  const handlers: Record<string, (...a: never[]) => void> = {};
  const child: UvProbeChild = {
    stdout: {
      on: (_e, cb) => {
        queueMicrotask(() => cb(out));
      },
    },
    stderr: { on: () => {} },
    on(event: 'error' | 'exit', cb: (...a: never[]) => void): void {
      handlers[event] = cb;
      if (event === 'exit') {
        const exit = cb as unknown as (c: number | null, s: string | null) => void;
        setTimeout(() => exit(code, null), 0);
      }
    },
    kill: () => {},
  };
  return child;
}

describe('keepOneUvEnv', () => {
  it('a pin change and a second launch leave one env for the module', async () => {
    const c = scratchCache();
    made.push(c.dir);
    const memo = new Map<string, string>();
    const where = (id: string) => `${c.dir}/archive-v0/${id}/lib/python3.12/site-packages\n`;
    const old = c.addEnv('EnvA000001');
    const asked: string[][] = [];

    const first = await keepOneUvEnv(
      (args) => {
        asked.push(args);
        return whereChild(where('EnvA000001'));
      },
      MFLUX,
      { memo, listProcesses: async () => '' },
    );
    expect(first.retired).toEqual([]);
    expect(asked[0]).toEqual(uvEnvWhereArgs(MFLUX));

    const fresh = c.addEnv('EnvB000002');
    const bumped = ['--no-project', '--python', '3.12', '--with', 'mflux==0.19.0'];
    const second = await keepOneUvEnv(() => whereChild(where('EnvB000002')), bumped, {
      memo,
      listProcesses: async () => '',
    });
    expect(second.retired).toEqual(['EnvA000001']);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(join(c.dir, 'archive-v0', 'EnvA000001'))).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    const ledger = JSON.parse(readFileSync(join(c.dir, 'bobble-envs.json'), 'utf8'));
    expect(ledger.roles['python 3.12: mflux'].id).toBe('EnvB000002');
  });

  it('leaves an env a running process uses, and says so', async () => {
    const c = scratchCache();
    made.push(c.dir);
    const memo = new Map<string, string>();
    const where = (id: string) => `${c.dir}/archive-v0/${id}/lib/python3.12/site-packages\n`;
    c.addEnv('EnvA000001');
    await keepOneUvEnv(() => whereChild(where('EnvA000001')), MFLUX, { memo });
    c.addEnv('EnvB000002');
    const ps = `${c.dir}/archive-v0/EnvA000001/bin/python worker.py\n`;
    const r = await keepOneUvEnv(
      () => whereChild(where('EnvB000002')),
      [...MFLUX.slice(0, 4), 'mflux==0.19.0'],
      { memo, listProcesses: async () => ps },
    );
    expect(r.retired).toEqual([]);
    expect(r.pending).toEqual(['EnvA000001']);
    expect(existsSync(join(c.dir, 'archive-v0', 'EnvA000001', 'pyvenv.cfg'))).toBe(true);
  });

  it('asks once per session for the same options, and not at all when uv does not answer', async () => {
    const memo = new Map<string, string>();
    let spawned = 0;
    const failing = await keepOneUvEnv(
      () => {
        spawned++;
        return whereChild('', 2);
      },
      MFLUX,
      { memo },
    );
    expect(failing.env).toBeNull();
    const c = scratchCache();
    made.push(c.dir);
    c.addEnv('EnvA000001');
    const start = () => {
      spawned++;
      return whereChild(`${c.dir}/archive-v0/EnvA000001/lib/python3.12/site-packages\n`);
    };
    await keepOneUvEnv(start, MFLUX, { memo });
    const again = await keepOneUvEnv(start, MFLUX, { memo });
    expect(again.memo).toBe(true);
    expect(spawned).toBe(2);
    // The role's options move (a pin bump) and back: each move asks again.
    const bumped = [...MFLUX.slice(0, 4), 'mflux==0.19.0'];
    expect((await keepOneUvEnv(start, bumped, { memo })).memo).toBe(false);
    expect((await keepOneUvEnv(start, MFLUX, { memo })).memo).toBe(false);
    expect(spawned).toBe(4);
  });

  it('never rejects when the spawn throws', async () => {
    const r = await keepOneUvEnv(
      () => {
        throw new Error('no uv');
      },
      MFLUX,
      { memo: new Map() },
    );
    expect(r.env).toBeNull();
  });
});
