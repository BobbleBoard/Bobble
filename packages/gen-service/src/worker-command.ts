/**
 * Which environment a generation job runs in, and the command that launches
 * the Python worker there. Pure + injectable so the argv is testable without
 * spawning (mirrors inference/mlx-manager's `assembleMlxServerArgs`).
 *
 * Every uv-worker backend runs in ONE locked env per module (locked-env.ts):
 * `python/locks/<env>.lock.txt` beside worker.py names every package, its
 * exact version and the sha256 of its artifacts, the module's bundled wheel
 * included. The worker launches as that env's own interpreter — no uv, no
 * resolve, no network at launch:
 *
 *   <support>/gen/envs/<env>/bin/python <worker.py> [--serve]
 *
 * What each env holds, and why it holds no more, is in python/locks/README.md.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LockedEnvSpec } from './locked-env.js';
import type { Backend } from './protocol.js';

/** uv-provisioned CPython version for the worker (matches web-tools/mlx). */
export const DEFAULT_PYTHON_VERSION = '3.12';

/**
 * The design models (Ming-Image-0.1-Design) run on mlx-vlm at the commit that
 * merged Ming support (Blaizzy/mlx-vlm#2334, 2026-09-23). No PyPI release has
 * it yet: 0.7.2 predates it, and a bare `mlx-vlm` would resolve that, import
 * fine, and fail at the first picture. So the app ships a wheel built from
 * this commit's source archive plus four patches (python/mlx-vlm-ming/) and
 * never asks PyPI for mlx-vlm.
 */
export const MLX_VLM_COMMIT = '7b3397a621533fbebe31be0d9ac05441f2e7d845';

/**
 * The wheel `python/mlx-vlm-ming/build-wheel.sh` builds from
 * {@link MLX_VLM_COMMIT} plus the patches. It sits in `wheels/` beside
 * worker.py and the design lock names it by its relative path.
 */
export const MLX_VLM_WHEEL = 'mlx_vlm-0.7.3.dev0+bobble.ming-py3-none-any.whl';

/**
 * The design lock resolves as PyPI stood at this instant (`uv pip compile
 * --exclude-newer`, python/locks/lock.sh). python/mlx-vlm-ming/README.md
 * records that resolution: every package a wheel, 0 source builds. Bump it
 * together with the wheel, and re-lock.
 */
export const MLX_VLM_RESOLVED_BEFORE = '2026-09-24T00:00:00Z';

/** The bundled mlx-vlm wheel beside a given worker.py (checkout or packaged app). */
export function bundledMlxVlmWheel(workerScript: string): string {
  return bundledWheelPath(workerScript, MLX_VLM_WHEEL);
}

/**
 * The module envs, one lock each. `image` runs FLUX.2 klein (mflux 0.18.0,
 * lean); `image-qwen21`
 * Qwen-Image 2.1 — drawing, editing and its conversion (mflux 0.24.0, lean);
 * `image-qwen21-turbo` Qwen-Image 2.1 Turbo (mflux 0.23.0, lean); `audio` the
 * mlx-audio speech models; `audio-kokoro` Kokoro, whose G2P adds spaCy and
 * its English model; `audio-isolator` the voice isolator, the one audio model
 * that runs on PyTorch; `design` the Ming design models (mlx-vlm wheel).
 */
export const WORKER_ENV_IDS = [
  'image',
  'image-qwen21',
  'image-qwen21-turbo',
  'audio',
  'audio-kokoro',
  'audio-isolator',
  'design',
] as const;
export type WorkerEnvId = (typeof WORKER_ENV_IDS)[number];

export function isWorkerEnvId(value: unknown): value is WorkerEnvId {
  return typeof value === 'string' && (WORKER_ENV_IDS as readonly string[]).includes(value);
}

/**
 * A backend's env when the model names none of its own (catalog
 * `workerEnv`). Throws for a backend that has no locked env — the
 * persistent-server (ComfyUI) and Node (HyperFrames) backends never reach
 * the uv worker: refusing here beats resolving an unpinned env at launch.
 */
export function defaultWorkerEnv(backend: Backend): WorkerEnvId {
  switch (backend) {
    case 'mflux':
      return 'image';
    case 'mlx-audio':
      return 'audio';
    case 'mlx-vlm':
      return 'design';
    default:
      throw new Error(`the ${backend} backend has no locked environment to run in`);
  }
}

/** The env a job runs in: the model's own when it names one, else its backend's. */
export function workerEnvFor(
  backend: Backend,
  model?: { readonly workerEnv?: WorkerEnvId },
): WorkerEnvId {
  return model?.workerEnv ?? defaultWorkerEnv(backend);
}

/** `locks/` beside worker.py — shipped with it (the packaged app's `gen-worker/`). */
export function locksDir(workerScript: string): string {
  return path.join(path.dirname(workerScript), 'locks');
}

/** What an env is installed from: its lock beside worker.py, on the worker's Python. */
export function workerEnvSpec(workerScript: string, id: WorkerEnvId): LockedEnvSpec {
  return {
    id,
    python: DEFAULT_PYTHON_VERSION,
    lockFile: path.join(locksDir(workerScript), `${id}.lock.txt`),
  };
}

/**
 * The worker's command in an env: its interpreter, worker.py, and `--serve`
 * for the persistent stdin-loop mode (one job envelope per line, weights
 * loaded once). Pure.
 */
export function buildWorkerCommand(opts: {
  readonly envDir: string;
  readonly workerScript: string;
  readonly serveMode?: boolean;
}): { readonly command: string; readonly args: string[] } {
  return {
    command: path.join(opts.envDir, 'bin', 'python'),
    args: [opts.workerScript, ...(opts.serveMode === true ? ['--serve'] : [])],
  };
}

/**
 * The variables a worker runs with inside its env: the env's `bin/` first on
 * PATH (worker.py runs the mflux console scripts by name) and VIRTUAL_ENV, as
 * an activated venv has them. Pure.
 */
export function workerProcessEnv(
  envDir: string,
  base: NodeJS.ProcessEnv,
): Record<string, string | undefined> {
  const bin = path.join(envDir, 'bin');
  return {
    ...base,
    PATH:
      base.PATH !== undefined && base.PATH.length > 0 ? `${bin}${path.delimiter}${base.PATH}` : bin,
    VIRTUAL_ENV: envDir,
    // transformers prints a "PyTorch was not found" advisory on import: the
    // lean envs carry no torch on purpose (only its tokenizers are used).
    TRANSFORMERS_NO_ADVISORY_WARNINGS: '1',
  };
}

export interface MfluxSaveOptions {
  /** The downloaded release to convert (`mflux-save --model`). */
  readonly model: string;
  /** `--base-model`, for a release mflux cannot name by itself. */
  readonly baseModel?: string;
  /** Quantization bits (`-q`). */
  readonly bits: number;
  /** Where the converted model is saved (`--path`). */
  readonly dest: string;
}

/**
 * The command that CONVERTS a model on this Mac (catalog `mflux.prepared`,
 * the app's gen-modules): `mflux-save` from the model's own env, quantized to
 * `bits`. Pure.
 */
export function buildMfluxSaveCommand(
  envDir: string,
  opts: MfluxSaveOptions,
): { readonly command: string; readonly args: string[] } {
  const args = ['--model', opts.model];
  if (opts.baseModel !== undefined) args.push('--base-model', opts.baseModel);
  args.push('-q', String(opts.bits), '--path', opts.dest);
  return { command: path.join(envDir, 'bin', 'mflux-save'), args };
}

/**
 * The command of a model's OWN conversion script (catalog `prepared.script`, a
 * file beside worker.py) in place of `mflux-save`, run by the model's env:
 * Qwen-Image 2.1's `qwen21_export.py`, which keeps the vision tower editing
 * needs and saves one shard at a time. Pure.
 */
export function buildPreparedScriptCommand(
  envDir: string,
  opts: { readonly script: string; readonly model: string; readonly dest: string },
): { readonly command: string; readonly args: string[] } {
  return {
    command: path.join(envDir, 'bin', 'python'),
    args: [opts.script, '--source', opts.model, '--dest', opts.dest],
  };
}

/** Env var an embedder can set to point at an explicit worker.py (packaged app). */
export const GEN_WORKER_PATH_ENV = 'PI_GEN_WORKER_PATH';

/** Absolute path to this package root (…/packages/gen-service), derived from src/. */
function packageRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url)); // …/packages/gen-service/src
  return path.resolve(here, '..');
}

/**
 * Resolve the bundled worker script path, in priority order:
 *   1. an explicit override (packaged app passes the extraResources path),
 *   2. `PI_GEN_WORKER_PATH`,
 *   3. this package's `python/worker.py`.
 */
export function resolveWorkerScript(override?: string): string {
  if (override !== undefined && override.length > 0) return override;
  const fromEnv = process.env[GEN_WORKER_PATH_ENV];
  if (fromEnv !== undefined && fromEnv.length > 0) return fromEnv;
  return path.join(packageRoot(), 'python', 'worker.py');
}

/**
 * Where a bundled wheel sits: `wheels/<name>` beside worker.py, in the
 * checkout (packages/gen-service/python) and in the packaged app
 * (<Resources>/gen-worker) alike, since the whole python/ folder ships.
 */
export function bundledWheelPath(workerScript: string, wheel: string): string {
  return path.join(path.dirname(workerScript), 'wheels', wheel);
}
