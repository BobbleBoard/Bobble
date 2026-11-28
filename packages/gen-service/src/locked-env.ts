/**
 * ONE PYTHON ENVIRONMENT PER MODULE, INSTALLED FROM A HASHED LOCK.
 *
 * The generation workers used to start under `uv run --with <pins>`. That had
 * three costs, all MEASURED 2026-11-27:
 *
 *   - uv kept every environment it ever resolved: 157 of them, 96 GB by `du`
 *     (18.6 GB of real disk, APFS clones sharing blocks) in `~/.cache/uv`;
 *   - only the top-level packages were pinned, so everything beneath them
 *     resolved to whatever PyPI had that day (torch came out 2.15.0 on a Mac
 *     whose working env had 2.14.1; Pillow 13.0.0 broke every mflux model);
 *   - nothing checked what was downloaded: `uv run --with-requirements`
 *     installs a requirement whose `--hash` is wrong (tested).
 *
 * Now each module has a lock file (`python/locks/<id>.lock.txt`: every package,
 * exact version, sha256 of every artifact, the module's own bundled wheel by
 * a path relative to the lock) and ONE venv, `<support>/gen/envs/<id>`, made
 * from it with `uv pip install --require-hashes --no-deps --no-build`: exactly
 * the lock, every byte checked, nothing resolved, nothing compiled on the Mac.
 * The venv records the lock it was made from; a different lock (an app update)
 * builds a fresh venv beside it and swaps it in, so there is never a second
 * env for a module and never a half-built one in its place.
 *
 * Offline first, as every launch here has been (inference uv-run.ts): the
 * install runs `--offline` and only goes to the network when uv's cache cannot
 * supply it. A built env needs no network and no uv at launch at all.
 */
import { spawn as nodeSpawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** What a module's env is made from. */
export interface LockedEnvSpec {
  /** The env's name — its folder under the envs root (`image`, `audio-isolator`). */
  readonly id: string;
  /** The uv-provisioned CPython the venv is made with (`3.12`). */
  readonly python: string;
  /** Absolute path of the lock; relative wheel paths in it are relative to its folder. */
  readonly lockFile: string;
}

/** The venv's record of what it was made from (beside pyvenv.cfg). */
export const STAMP_FILE = '.bobble-lock';

/** `<root>/<id>`. */
export function lockedEnvDir(root: string, id: string): string {
  return path.join(root, id);
}

/** The interpreter inside an env folder. */
export function envPython(dir: string): string {
  return path.join(dir, 'bin', 'python');
}

/** What the venv is stamped with: the Python and the lock's exact text. Pure. */
export function envStamp(spec: Pick<LockedEnvSpec, 'python'>, lockText: string): string {
  const digest = createHash('sha256')
    .update(`python ${spec.python}\n`)
    .update(lockText)
    .digest('hex');
  return `${digest}\n`;
}

/**
 * The uv steps that build an env into `dir`, in order. Pure. `offline` makes
 * each step `--offline`; the caller retries online when that fails. The
 * install runs with its working directory at the lock's folder, which is
 * what a relative wheel path in the lock is relative to (uv resolves it
 * against the working directory — tested).
 */
export function envBuildSteps(
  spec: LockedEnvSpec,
  dir: string,
  opts: { readonly offline?: boolean } = {},
): { readonly args: string[]; readonly cwd: string }[] {
  const off = opts.offline === true ? ['--offline'] : [];
  return [
    {
      // Relocatable: it is built beside the live env and renamed into place,
      // and its console scripts (mflux-generate-…) must survive that.
      args: ['venv', ...off, '--quiet', '--relocatable', '--python', spec.python, dir],
      cwd: path.dirname(spec.lockFile),
    },
    {
      args: [
        'pip',
        'install',
        ...off,
        '--python',
        envPython(dir),
        '--require-hashes',
        '--no-deps',
        '--no-build',
        '-r',
        spec.lockFile,
      ],
      cwd: path.dirname(spec.lockFile),
    },
  ];
}

/** What {@link ensureLockedEnv} needs of the machine — injectable for tests. */
export interface LockedEnvDeps {
  /** uv, or how to find it — asked for only when the env has to be built. */
  readonly uvPath: string | (() => Promise<string>);
  /** The folder every module's env lives in (`<support>/gen/envs`). */
  readonly root: string;
  /** Run `uv <args>` in `cwd`; resolve its exit code and its last words. */
  readonly run?: (
    args: string[],
    opts: { readonly cwd: string; readonly onLine?: (line: string) => void },
  ) => Promise<{ readonly code: number; readonly tail: string }>;
  /** Each line uv prints while it builds (the module card's detail line). */
  readonly onLine?: (line: string) => void;
}

/** Real `uv` with its env as the app's, streaming both pipes line by line. */
function runUv(uvPath: string, env: NodeJS.ProcessEnv): NonNullable<LockedEnvDeps['run']> {
  return (args, opts) =>
    new Promise((resolve) => {
      const child = nodeSpawn(uvPath, args, {
        cwd: opts.cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let tail = '';
      let partial = '';
      const onChunk = (chunk: Buffer): void => {
        const text = chunk.toString('utf8');
        tail = (tail + text).slice(-2000);
        const lines = (partial + text).split('\n');
        partial = lines.pop() ?? '';
        for (const line of lines) if (line.trim().length > 0) opts.onLine?.(line);
      };
      child.stdout?.on('data', onChunk);
      child.stderr?.on('data', onChunk);
      child.on('error', (err) => resolve({ code: -1, tail: String(err) }));
      child.on('exit', (code) => resolve({ code: code ?? -1, tail }));
    });
}

export interface LockedEnv {
  readonly dir: string;
  readonly python: string;
  /** True when this call built it (it was missing or made from another lock). */
  readonly built: boolean;
}

/** Is the env at `dir` made from exactly this lock? */
export function envIsCurrent(dir: string, stamp: string): boolean {
  try {
    return (
      existsSync(envPython(dir)) &&
      readFileSync(path.join(dir, STAMP_FILE), 'utf8') === stamp &&
      interpreterPresent(dir)
    );
  } catch {
    return false;
  }
}

/**
 * Does the CPython the venv was made with still exist? A venv's `bin/python`
 * is a link to it (`home` in pyvenv.cfg): uv-managed, so `uv python
 * uninstall`, a cleaned `~/.local/share/uv`, or an env built under another
 * HOME leaves a venv whose stamp is right and whose interpreter is gone —
 * every job would fail to start. Such an env is built again.
 */
function interpreterPresent(dir: string): boolean {
  const cfg = readFileSync(path.join(dir, 'pyvenv.cfg'), 'utf8');
  const home = /^home\s*=\s*(.+)$/m.exec(cfg)?.[1]?.trim();
  return home !== undefined && home.length > 0 && existsSync(home);
}

/** One build per env at a time in this process (two jobs on one model ask together). */
const building = new Map<string, Promise<LockedEnv>>();

/**
 * The env for `spec`, built when it is missing or made from another lock.
 * Builds beside the live env and renames it in; the replaced env and any
 * leftover of an interrupted build are removed after. Rejects with uv's last
 * words when the lock cannot be installed even online.
 */
export function ensureLockedEnv(spec: LockedEnvSpec, deps: LockedEnvDeps): Promise<LockedEnv> {
  const key = path.join(deps.root, spec.id);
  const inFlight = building.get(key);
  if (inFlight !== undefined) return inFlight;
  const job = buildIfNeeded(spec, deps).finally(() => building.delete(key));
  building.set(key, job);
  return job;
}

async function buildIfNeeded(spec: LockedEnvSpec, deps: LockedEnvDeps): Promise<LockedEnv> {
  const dir = lockedEnvDir(deps.root, spec.id);
  const stamp = envStamp(spec, await readFile(spec.lockFile, 'utf8'));
  if (envIsCurrent(dir, stamp)) return { dir, python: envPython(dir), built: false };

  const run =
    deps.run ??
    runUv(typeof deps.uvPath === 'string' ? deps.uvPath : await deps.uvPath(), {
      ...process.env,
      UV_PYTHON_DOWNLOADS: 'automatic',
    });
  await mkdir(deps.root, { recursive: true });
  const fresh = path.join(deps.root, `.${spec.id}.building-${process.pid}-${Date.now()}`);
  await rm(fresh, { recursive: true, force: true });
  const attempt = async (offline: boolean): Promise<{ ok: boolean; tail: string }> => {
    await rm(fresh, { recursive: true, force: true });
    for (const step of envBuildSteps(spec, fresh, { offline })) {
      const res = await run(step.args, {
        cwd: step.cwd,
        ...(deps.onLine !== undefined ? { onLine: deps.onLine } : {}),
      });
      if (res.code !== 0) return { ok: false, tail: res.tail };
    }
    return { ok: true, tail: '' };
  };
  let result = await attempt(true);
  if (!result.ok) result = await attempt(false);
  if (!result.ok) {
    await rm(fresh, { recursive: true, force: true });
    const last = result.tail
      .trim()
      .split('\n')
      .filter((l) => l.trim().length > 0)
      .at(-1);
    throw new Error(
      `the ${spec.id} environment could not be installed from its lock${last !== undefined ? `: ${last}` : ''}`,
    );
  }
  await writeFile(path.join(fresh, STAMP_FILE), stamp);
  // Swap: the old env aside, the new one in, the old one gone.
  const old = path.join(deps.root, `.${spec.id}.old-${process.pid}-${Date.now()}`);
  if (existsSync(dir)) await rename(dir, old);
  try {
    await rename(fresh, dir);
  } catch (err) {
    // Another copy of the app swapped the same lock in a moment ago: use it.
    await rm(fresh, { recursive: true, force: true });
    if (!envIsCurrent(dir, stamp)) throw err;
  }
  await rm(old, { recursive: true, force: true });
  await removeLeftovers(deps.root, spec.id);
  return { dir, python: envPython(dir), built: true };
}

/** Is a process with this pid still running? */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as { code?: string }).code === 'EPERM';
  }
}

/**
 * Interrupted builds and swaps of `id` (`.<id>.building-<pid>-…`,
 * `.<id>.old-<pid>-…`) whose process is gone. Another copy of the app (a probe
 * on the same support folder) may be building the same env right now; its
 * folder stays.
 */
async function removeLeftovers(root: string, id: string): Promise<void> {
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return;
  }
  const prefix = `.${id}.`;
  await Promise.all(
    names
      .map((n) => ({ n, m: /\.(?:building|old)-(\d+)-\d+$/.exec(n) }))
      .filter(({ n, m }) => n.startsWith(prefix) && m !== null && !alive(Number(m[1])))
      .map(({ n }) => rm(path.join(root, n), { recursive: true, force: true })),
  );
}

/**
 * Remove every env under `root` that is not one of `keep` — a module the app
 * no longer has (TripoSR, Chatterbox) or a renamed one. Only names that look
 * like ours are touched (a plain folder holding a stamped venv).
 */
export async function pruneLockedEnvs(root: string, keep: readonly string[]): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }
  const removed: string[] = [];
  for (const n of names) {
    if (n.startsWith('.') || keep.includes(n)) continue;
    const dir = path.join(root, n);
    if (!existsSync(path.join(dir, STAMP_FILE))) continue;
    await rm(dir, { recursive: true, force: true });
    removed.push(n);
  }
  return removed;
}
