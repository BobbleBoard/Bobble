import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ensureLockedEnv,
  envBuildSteps,
  envIsCurrent,
  envStamp,
  type LockedEnvDeps,
  type LockedEnvSpec,
  pruneLockedEnvs,
  STAMP_FILE,
} from './locked-env.ts';

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

function world(lockText = 'six==1.17.0 --hash=sha256:aa\n'): { root: string; spec: LockedEnvSpec } {
  const dir = mkdtempSync(path.join(tmpdir(), 'locked-env-'));
  made.push(dir);
  mkdirSync(path.join(dir, 'locks'));
  const lockFile = path.join(dir, 'locks', 'image.lock.txt');
  writeFileSync(lockFile, lockText);
  return { root: path.join(dir, 'envs'), spec: { id: 'image', python: '3.12', lockFile } };
}

/** A uv that "builds" a venv: `venv <dir>` makes bin/python; `pip install` succeeds unless told. */
function fakeUv(opts: { failOffline?: boolean; failAlways?: boolean; pythonHome?: string } = {}) {
  const calls: { args: string[]; cwd: string }[] = [];
  const run: NonNullable<LockedEnvDeps['run']> = async (args, o) => {
    calls.push({ args, cwd: o.cwd });
    o.onLine?.(`uv ${args[0]}`);
    const offline = args.includes('--offline');
    if (opts.failAlways === true || (opts.failOffline === true && offline)) {
      return { code: 2, tail: 'error: Failed to fetch: https://pypi.org/simple/six/\n' };
    }
    if (args[0] === 'venv') {
      const dir = args.at(-1) ?? '';
      mkdirSync(path.join(dir, 'bin'), { recursive: true });
      writeFileSync(path.join(dir, 'bin', 'python'), '');
      writeFileSync(path.join(dir, 'pyvenv.cfg'), `home = ${opts.pythonHome ?? tmpdir()}\n`);
    }
    return { code: 0, tail: '' };
  };
  return { run, calls };
}

describe('envBuildSteps', () => {
  const spec: LockedEnvSpec = {
    id: 'audio',
    python: '3.12',
    lockFile: '/app/locks/audio.lock.txt',
  };

  it('makes a relocatable venv, then installs exactly the lock: hashes required, no deps, no builds', () => {
    expect(envBuildSteps(spec, '/envs/.audio.building')).toEqual([
      {
        args: ['venv', '--quiet', '--relocatable', '--python', '3.12', '/envs/.audio.building'],
        cwd: '/app/locks',
      },
      {
        args: [
          'pip',
          'install',
          '--python',
          '/envs/.audio.building/bin/python',
          '--require-hashes',
          '--no-deps',
          '--no-build',
          '-r',
          '/app/locks/audio.lock.txt',
        ],
        // A bundled wheel's relative path in the lock resolves against the cwd.
        cwd: '/app/locks',
      },
    ]);
  });

  it('offline puts --offline on both steps', () => {
    for (const step of envBuildSteps(spec, '/d', { offline: true })) {
      expect(step.args).toContain('--offline');
    }
  });
});

describe('envStamp', () => {
  it('changes with the lock and with the Python', () => {
    const a = envStamp({ python: '3.12' }, 'x==1\n');
    expect(envStamp({ python: '3.12' }, 'x==1\n')).toBe(a);
    expect(envStamp({ python: '3.12' }, 'x==2\n')).not.toBe(a);
    expect(envStamp({ python: '3.13' }, 'x==1\n')).not.toBe(a);
  });
});

describe('ensureLockedEnv', () => {
  it('builds a missing env offline first, stamps it, and swaps it into place', async () => {
    const { root, spec } = world();
    const uv = fakeUv();
    const lines: string[] = [];
    const env = await ensureLockedEnv(spec, {
      uvPath: '/uv',
      root,
      run: uv.run,
      onLine: (l) => lines.push(l),
    });
    expect(env).toEqual({
      dir: path.join(root, 'image'),
      python: path.join(root, 'image', 'bin', 'python'),
      built: true,
    });
    expect(uv.calls.map((c) => c.args[0])).toEqual(['venv', 'pip']);
    expect(uv.calls.every((c) => c.args.includes('--offline'))).toBe(true);
    expect(lines).toEqual(['uv venv', 'uv pip']);
    expect(envIsCurrent(env.dir, envStamp(spec, readFileSync(spec.lockFile, 'utf8')))).toBe(true);
    // Nothing left beside it.
    expect(readdirSync(root)).toEqual(['image']);
  });

  it('a ready env is used as it is — no uv at all', async () => {
    const { root, spec } = world();
    await ensureLockedEnv(spec, { uvPath: '/uv', root, run: fakeUv().run });
    const again = fakeUv();
    const env = await ensureLockedEnv(spec, {
      uvPath: async () => {
        throw new Error('uv must not be needed');
      },
      root,
      run: again.run,
    });
    expect(env.built).toBe(false);
    expect(again.calls).toHaveLength(0);
  });

  it('an env whose interpreter is gone (uv python uninstall, another HOME) is built again', async () => {
    const { root, spec } = world();
    await ensureLockedEnv(spec, {
      uvPath: '/uv',
      root,
      run: fakeUv({ pythonHome: '/nowhere/uv/python/cpython-3.12/bin' }).run,
    });
    const again = fakeUv();
    const env = await ensureLockedEnv(spec, { uvPath: '/uv', root, run: again.run });
    expect(env.built).toBe(true);
    expect(again.calls.map((c) => c.args[0])).toEqual(['venv', 'pip']);
  });

  it('a new lock (an app update) replaces the env: one env for the module, never two', async () => {
    const { root, spec } = world('six==1.16.0 --hash=sha256:aa\n');
    await ensureLockedEnv(spec, { uvPath: '/uv', root, run: fakeUv().run });
    writeFileSync(path.join(root, 'image', 'old-marker'), 'from the old lock');
    writeFileSync(spec.lockFile, 'six==1.17.0 --hash=sha256:bb\n');
    const env = await ensureLockedEnv(spec, { uvPath: '/uv', root, run: fakeUv().run });
    expect(env.built).toBe(true);
    expect(existsSync(path.join(root, 'image', 'old-marker'))).toBe(false);
    expect(readdirSync(root)).toEqual(['image']);
  });

  it('goes online only when the offline install cannot be served from the cache', async () => {
    const { root, spec } = world();
    const uv = fakeUv({ failOffline: true });
    const env = await ensureLockedEnv(spec, { uvPath: '/uv', root, run: uv.run });
    expect(env.built).toBe(true);
    expect(uv.calls.map((c) => c.args.includes('--offline'))).toEqual([true, false, false]);
  });

  it('fails with uv’s own last words and leaves neither a half-built env nor a stamp', async () => {
    const { root, spec } = world();
    await expect(
      ensureLockedEnv(spec, { uvPath: '/uv', root, run: fakeUv({ failAlways: true }).run }),
    ).rejects.toThrow(/could not be installed from its lock: error: Failed to fetch/);
    expect(readdirSync(root)).toEqual([]);
  });

  it('two jobs asking at once share one build', async () => {
    const { root, spec } = world();
    const uv = fakeUv();
    const [a, b] = await Promise.all([
      ensureLockedEnv(spec, { uvPath: '/uv', root, run: uv.run }),
      ensureLockedEnv(spec, { uvPath: '/uv', root, run: uv.run }),
    ]);
    expect(a).toEqual(b);
    expect(uv.calls).toHaveLength(2); // one venv + one install
  });

  it('removes an interrupted build whose process is gone, and leaves a live one', async () => {
    const { root, spec } = world();
    mkdirSync(path.join(root, '.image.building-999999-1'), { recursive: true });
    mkdirSync(path.join(root, `.image.building-${process.ppid}-2`), { recursive: true });
    await ensureLockedEnv(spec, { uvPath: '/uv', root, run: fakeUv().run });
    expect(readdirSync(root).sort()).toEqual([`.image.building-${process.ppid}-2`, 'image']);
  });
});

describe('pruneLockedEnvs', () => {
  it('removes stamped envs the app no longer has, and nothing else', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'locked-env-prune-'));
    made.push(dir);
    for (const n of ['image', 'triposr', 'not-ours']) mkdirSync(path.join(dir, n));
    writeFileSync(path.join(dir, 'image', STAMP_FILE), 'x');
    writeFileSync(path.join(dir, 'triposr', STAMP_FILE), 'x');
    expect(await pruneLockedEnvs(dir, ['image', 'audio'])).toEqual(['triposr']);
    expect(readdirSync(dir).sort()).toEqual(['image', 'not-ours']);
  });
});
