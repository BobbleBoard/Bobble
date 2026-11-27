/**
 * ONE uv ENVIRONMENT PER MODULE.
 *
 * `uv run --with …` builds an environment for every distinct dependency set it
 * resolves and keeps each one in its cache for good: `environments-v2/<a>/<b>`
 * is a link to the env's folder in `archive-v0/`, and `uv cache prune` keeps
 * anything a link points at. MEASURED on the user's Mac 2026-11-27: 157 cached
 * environments, 76 GB by `du`, 43 of them mflux+torch image envs of ~1.1 GB, one
 * per change to the image module's pins since September (or to anything they
 * resolve to) — and about 8 from November. Nothing ever retired the others.
 *
 * So after a launch that worked, the caller tells this module which env it ran
 * in, and the env that ROLE used before is removed:
 *
 *   1. ask uv where the env is: the same `uv run --offline <env> python -c …`
 *      probe uv-run.ts uses, printing the cached env's site-packages from
 *      `sys.path` (a `--with` run is a throwaway overlay in `builds-v0/` over
 *      the cached env, so `sys.prefix` is NOT the cached env — MEASURED);
 *   2. record it in a small ledger inside uv's cache (`bobble-envs.json`, one
 *      entry per role), so the ledger always describes the cache it sits in;
 *   3. retire the role's previous env: its `environments-v2` link first (uv
 *      never resolves to a half-removed env), then its folder.
 *
 * A ROLE is what the env is FOR, not what it pins: the requested Python plus
 * the names of its `--with` requirements, versions dropped (see
 * {@link uvEnvRole}). `mflux==0.18.0` → `mflux==0.19.0` is the same role, so the
 * old env goes; Kokoro's `mlx-audio` + `misaki[en]` is a different role from
 * Qwen3-TTS's `mlx-audio`, so both stay.
 *
 * NEVER UNDER A RUNNING PROCESS. Every live `--with` process shows its overlay's
 * python on its command line (`…/builds-v0/.tmpXXXX/bin/python worker.py` —
 * MEASURED), and the overlay's `_uv_ephemeral_overlay.pth` names the cached env
 * it extends. An env some process is using — another copy of the app, a probe
 * from a worktree with other pins — is left alone and tried again on the next
 * launch. When the process table cannot be read, nothing is removed.
 *
 * Removing an env costs little if it is wanted again: its wheels stay in uv's
 * cache, so the next offline probe rebuilds it from them in about a second
 * (MEASURED: 44 packages in 118 ms). Best-effort throughout: a failure here is
 * logged by the caller and never fails the launch.
 */
import { execFile } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { UV_PROBE_TIMEOUT_MS, type UvProbeChild, uvRunArgs } from './uv-run.js';

/** What the where-probe runs: the cached env's site-packages, one per line. */
export const UV_ENV_WHERE_SCRIPT =
  'import sys\nfor p in sys.path:\n    if "/archive-v0/" in p:\n        print(p)';

/** `uv run --offline <env…> python -c <where>`. Pure. */
export function uvEnvWhereArgs(env: readonly string[]): string[] {
  return uvRunArgs(env, ['python', '-c', UV_ENV_WHERE_SCRIPT], { offline: true });
}

/** Where a cached env lives: uv's cache root and the env's folder name in `archive-v0/`. */
export interface UvEnvLocation {
  readonly cacheDir: string;
  readonly id: string;
}

/** uv's archive ids: URL-safe base64 (`yWq6eHgoy2zS76Bp`, `-oRj5KrzkXwADZP3`). */
const ARCHIVE_ID = /^[A-Za-z0-9_-]{6,64}$/;

/** The env behind the where-probe's output, or null when it named none. Pure. */
export function parseUvEnvWhere(stdout: string): UvEnvLocation | null {
  for (const line of stdout.split('\n')) {
    const m = /^(.+)\/archive-v0\/([^/]+)\/lib\/[^/]+\/site-packages\/?$/.exec(line.trim());
    if (m?.[1] !== undefined && m[2] !== undefined && ARCHIVE_ID.test(m[2])) {
      return { cacheDir: m[1], id: m[2] };
    }
  }
  return null;
}

/** A package name as PyPI compares them (PEP 503): lowercase, runs of `-_.` → `-`. */
function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

/**
 * One `--with` requirement's part of a role: its name and extras, version
 * dropped. A wheel file is `<name> (file)` whatever its version or local label
 * — a rebuilt bundled wheel replaces the old one, while the PyPI release of the
 * same package (the image module's pinned mflux beside Qwen-Image 2.1's own
 * build) stays a role of its own. Pure.
 */
export function requirementRole(req: string): string {
  const r = req.trim();
  if (r.toLowerCase().endsWith('.whl')) {
    const file = basename(r);
    return `${normalizeName(file.split('-')[0] ?? file)} (file)`;
  }
  // A path or URL that is not a wheel (a source tree, a git URL): itself.
  if (/^[./~]|:\/\//.test(r)) return r;
  const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*(@)?/.exec(r);
  if (m?.[1] === undefined) return r;
  const extras =
    m[2] === undefined
      ? ''
      : `[${m[2]
          .slice(1, -1)
          .split(',')
          .map((e) => normalizeName(e.trim()))
          .filter((e) => e.length > 0)
          .sort()
          .join(',')}]`;
  return `${normalizeName(m[1])}${extras}${m[3] === '@' ? ' (file)' : ''}`;
}

/**
 * What an env is FOR: the requested Python and its `--with` requirements by
 * name, sorted. Flags that only steer the resolve (`--exclude-newer`,
 * `--no-build`, `--offline`) are not part of it — moving the design env's
 * frozen date forward replaces that env. Pure.
 */
export function uvEnvRole(env: readonly string[]): string {
  let python = 'default';
  const reqs = new Set<string>();
  for (let i = 0; i < env.length; i++) {
    const arg = env[i] ?? '';
    const next = env[i + 1];
    if ((arg === '--python' || arg === '-p') && next !== undefined) {
      python = next;
      i++;
    } else if (arg.startsWith('--python=')) {
      python = arg.slice('--python='.length);
    } else if (arg === '--with' && next !== undefined) {
      reqs.add(requirementRole(next));
      i++;
    } else if (arg.startsWith('--with=')) {
      reqs.add(requirementRole(arg.slice('--with='.length)));
    } else if (arg === '--with-requirements' && next !== undefined) {
      // A lock: what it is for is its file, whatever versions it pins today.
      reqs.add(`requirements ${basename(next)}`);
      i++;
    }
  }
  return `python ${python}: ${[...reqs].sort().join(' + ')}`;
}

/**
 * The cached envs some running process is using, from the process table (`ps`
 * command lines) and the overlays they name. `readOverlay` returns an overlay's
 * `_uv_ephemeral_overlay.pth` text, or null. Pure apart from `readOverlay`.
 */
export function liveEnvIds(
  psOutput: string,
  cacheDir: string,
  readOverlay: (overlayDir: string) => string | null,
): Set<string> {
  const live = new Set<string>();
  const addIds = (text: string): void => {
    for (const m of text.matchAll(/\/archive-v0\/([A-Za-z0-9_-]+)/g)) {
      if (m[1] !== undefined) live.add(m[1]);
    }
  };
  addIds(psOutput);
  const overlays = new Set<string>();
  for (const m of psOutput.matchAll(/\/builds-v0\/(\.tmp[A-Za-z0-9_-]+)/g)) {
    if (m[1] !== undefined) overlays.add(m[1]);
  }
  for (const o of overlays) {
    const pth = readOverlay(join(cacheDir, 'builds-v0', o));
    if (pth !== null) addIds(pth);
  }
  return live;
}

/** The ledger: each role's current env, and envs still waiting to be retired. */
export interface UvEnvLedger {
  readonly version: 1;
  readonly roles: Readonly<Record<string, { readonly id: string; readonly at: string }>>;
  /** Superseded envs a running process held; tried again on the next launch. */
  readonly pending: readonly string[];
}

export const EMPTY_LEDGER: UvEnvLedger = { version: 1, roles: {}, pending: [] };

/** Read a ledger's JSON; anything unreadable is a fresh ledger. Pure. */
export function parseLedger(text: string | null): UvEnvLedger {
  if (text === null) return EMPTY_LEDGER;
  try {
    const raw = JSON.parse(text) as Partial<UvEnvLedger>;
    if (raw.version !== 1 || typeof raw.roles !== 'object' || raw.roles === null) {
      return EMPTY_LEDGER;
    }
    const roles: Record<string, { id: string; at: string }> = {};
    for (const [role, v] of Object.entries(raw.roles)) {
      if (typeof v?.id === 'string' && ARCHIVE_ID.test(v.id)) {
        roles[role] = { id: v.id, at: typeof v.at === 'string' ? v.at : '' };
      }
    }
    const pending = Array.isArray(raw.pending)
      ? raw.pending.filter((p): p is string => typeof p === 'string' && ARCHIVE_ID.test(p))
      : [];
    return { version: 1, roles, pending };
  } catch {
    return EMPTY_LEDGER;
  }
}

/**
 * Record `role → id` and decide what goes: the role's previous env and any
 * still pending, minus every env a role still names, minus the live ones
 * (those stay pending). Pure.
 */
export function planRetirement(
  ledger: UvEnvLedger,
  role: string,
  id: string,
  live: ReadonlySet<string> | null,
  now: string,
): { readonly next: UvEnvLedger; readonly retire: readonly string[] } {
  const roles = { ...ledger.roles, [role]: { id, at: now } };
  const current = new Set(Object.values(roles).map((r) => r.id));
  const previous = ledger.roles[role]?.id;
  const candidates = [
    ...new Set([...ledger.pending, ...(previous !== undefined ? [previous] : [])]),
  ].filter((c) => !current.has(c));
  // No process table → nothing is known to be free; everything waits.
  if (live === null) return { next: { version: 1, roles, pending: candidates }, retire: [] };
  const retire = candidates.filter((c) => !live.has(c));
  const pending = candidates.filter((c) => live.has(c));
  return { next: { version: 1, roles, pending }, retire };
}

/** The file system the retirement touches — injectable for tests. */
export interface UvEnvFs {
  readonly readText: (p: string) => string | null;
  readonly writeText: (p: string, text: string) => void;
  readonly rename: (from: string, to: string) => void;
  readonly readdir: (dir: string) => string[];
  /** A link's target text, or null when `p` is not a link. */
  readonly readlink: (p: string) => string | null;
  readonly exists: (p: string) => boolean;
  readonly unlink: (p: string) => void;
  /** Async: an mflux+torch env is ~1.1 GB of files, too much to remove on the main thread. */
  readonly rmrf: (p: string) => Promise<void>;
}

const realFs: UvEnvFs = {
  readText: (p) => {
    try {
      return readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  },
  writeText: (p, text) => writeFileSync(p, text),
  rename: (from, to) => renameSync(from, to),
  readdir: (dir) => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  },
  readlink: (p) => {
    try {
      return lstatSync(p).isSymbolicLink() ? readlinkSync(p) : null;
    } catch {
      return null;
    }
  },
  exists: (p) => existsSync(p),
  unlink: (p) => unlinkSync(p),
  rmrf: (p) => rm(p, { recursive: true, force: true }),
};

/** Where a retired env sits while it is removed — uv never looks at it. */
const RETIRED_PREFIX = '.bobble-retired-';

/**
 * Remove one cached env: every `environments-v2` link to it, then its folder
 * (renamed aside first, so an interrupted removal leaves nothing uv would
 * read). Refuses a folder that is not an environment (no `pyvenv.cfg`): an
 * `archive-v0` entry can also be an unpacked wheel. Resolves whether it went.
 */
export async function retireUvEnv(
  cacheDir: string,
  id: string,
  fs: UvEnvFs = realFs,
): Promise<boolean> {
  if (!ARCHIVE_ID.test(id)) return false;
  const dir = join(cacheDir, 'archive-v0', id);
  if (fs.exists(dir) && !fs.exists(join(dir, 'pyvenv.cfg'))) return false;
  const envs = join(cacheDir, 'environments-v2');
  for (const bucket of fs.readdir(envs)) {
    for (const entry of fs.readdir(join(envs, bucket))) {
      const at = join(envs, bucket, entry);
      const target = fs.readlink(at);
      if (target !== null && basename(target) === id) {
        try {
          fs.unlink(at);
        } catch {
          /* gone already */
        }
      }
    }
  }
  if (!fs.exists(dir)) return true;
  const aside = join(cacheDir, 'archive-v0', `${RETIRED_PREFIX}${id}`);
  try {
    if (fs.exists(aside)) await fs.rmrf(aside);
    fs.rename(dir, aside);
    await fs.rmrf(aside);
  } catch {
    return false;
  }
  return true;
}

/** The overlay's `.pth` naming the env it extends, from `<overlay>/lib/python3.x/site-packages`. */
function overlayReader(fs: UvEnvFs): (overlayDir: string) => string | null {
  return (overlayDir) => {
    for (const py of fs.readdir(join(overlayDir, 'lib'))) {
      const text = fs.readText(
        join(overlayDir, 'lib', py, 'site-packages', '_uv_ephemeral_overlay.pth'),
      );
      if (text !== null) return text;
    }
    return null;
  };
}

/** Every process's command line (`ps -A -ww -o args=`), or null when it cannot be read. */
export function listProcessArgs(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'ps',
      ['-A', '-ww', '-o', 'args='],
      { maxBuffer: 32 * 1024 * 1024, timeout: 10_000 },
      (err, stdout) => resolve(err === null ? stdout : null),
    );
  });
}

/** Ask uv where `env` is, through the launch's own spawn. Null: not cached, or no answer. */
export function locateUvEnv(
  start: (args: string[]) => UvProbeChild,
  env: readonly string[],
  timeoutMs = UV_PROBE_TIMEOUT_MS,
): Promise<UvEnvLocation | null> {
  return new Promise((resolve) => {
    let child: UvProbeChild;
    try {
      child = start(uvEnvWhereArgs(env));
    } catch {
      resolve(null);
      return;
    }
    let out = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // already gone
      }
      resolve(null);
    }, timeoutMs);
    const settle = (where: UvEnvLocation | null): void => {
      clearTimeout(timer);
      resolve(where);
    };
    child.stdout?.on('data', (chunk) => {
      if (out.length < 65_536) out += String(chunk);
    });
    child.stderr?.on('data', () => {});
    child.on('error', () => settle(null));
    child.on('exit', (code) => settle(code === 0 ? parseUvEnvWhere(out) : null));
  });
}

export interface KeepOneUvEnvOptions {
  /** The role, when the env's requirement names are not what tells it apart. */
  readonly role?: string;
  readonly fs?: UvEnvFs;
  readonly listProcesses?: () => Promise<string | null>;
  readonly now?: () => Date;
  /**
   * The options each role last settled with in this process: a launch with
   * the same options as last time asks nothing (once per session, not once
   * per job); a role whose options moved — a pin bump, or back again — asks.
   */
  readonly memo?: Map<string, string>;
}

export interface KeepOneUvEnvResult {
  /** Where the env is; null when uv did not say (not cached, a remote uv, no uv). */
  readonly env: UvEnvLocation | null;
  readonly role: string;
  /** Envs removed this time. */
  readonly retired: readonly string[];
  /** Superseded envs left for later because a process is using them. */
  readonly pending: readonly string[];
  /** True when this role last settled with these same options in this session. */
  readonly memo: boolean;
}

const sessionMemo = new Map<string, string>();
/** Ledger updates in this process, one at a time (jobs finish together). */
let ledgerChain: Promise<unknown> = Promise.resolve();

/**
 * After a launch that worked: record which env `env` is, and retire the env
 * its role used before (see the file header). `start` spawns uv exactly as the
 * launch did — same binary, same environment variables — with stdout piped.
 * Never rejects.
 */
export async function keepOneUvEnv(
  start: (args: string[]) => UvProbeChild,
  env: readonly string[],
  opts: KeepOneUvEnvOptions = {},
): Promise<KeepOneUvEnvResult> {
  const role = opts.role ?? uvEnvRole(env);
  const memo = opts.memo ?? sessionMemo;
  const key = JSON.stringify(env);
  if (memo.get(role) === key) return { env: null, role, retired: [], pending: [], memo: true };
  const where = await locateUvEnv(start, env);
  if (where === null) return { env: null, role, retired: [], pending: [], memo: false };
  const fs = opts.fs ?? realFs;
  const run = async (): Promise<KeepOneUvEnvResult> => {
    const ledgerPath = join(where.cacheDir, 'bobble-envs.json');
    const ledger = parseLedger(fs.readText(ledgerPath));
    const now = (opts.now?.() ?? new Date()).toISOString();
    // The process table is read only when something could go.
    const first = planRetirement(ledger, role, where.id, new Set(), now);
    let live: Set<string> | null = new Set();
    if (first.retire.length > 0) {
      const ps = await (opts.listProcesses ?? listProcessArgs)();
      live = ps === null ? null : liveEnvIds(ps, where.cacheDir, overlayReader(fs));
    }
    const plan = planRetirement(ledger, role, where.id, live, now);
    const retired: string[] = [];
    // One that would not go (not an env, a permission) is dropped from the
    // ledger rather than retried on every launch.
    for (const id of plan.retire) {
      if (await retireUvEnv(where.cacheDir, id, fs)) retired.push(id);
    }
    const next = plan.next;
    try {
      const tmp = `${ledgerPath}.${process.pid}.tmp`;
      fs.writeText(tmp, `${JSON.stringify(next, null, 2)}\n`);
      fs.rename(tmp, ledgerPath);
    } catch {
      /* a cache we cannot write: nothing recorded, nothing lost */
    }
    memo.set(role, key);
    return { env: where, role, retired, pending: next.pending, memo: false };
  };
  const result = ledgerChain.then(run, run);
  ledgerChain = result.catch(() => undefined);
  try {
    return await result;
  } catch {
    return { env: where, role, retired: [], pending: [], memo: false };
  }
}
