/**
 * THE GEN WORKERS' HUGGING FACE CACHE — Bobble's, never the user's.
 *
 * The image (mflux) and voice (mlx-audio) workers load published models by
 * repo id, and huggingface_hub downloads them into `$HF_HOME/hub`. The gen
 * service started them with no HF_HOME at all, so every such download went to
 * the user's default `~/.cache/huggingface` — MEASURED 2026-11-27:
 * `RunPod/FLUX.2-klein-4B-mflux-4bit`, `Qwen/Qwen3-TTS-12Hz-1.7B-Base` and
 * `prince-canuma/Kokoro-82M`, about 9 GB on Nov 25–26, none of it visible in
 * Manage Storage and none of it on the library shelves.
 *
 * They now get the workers' hub cache the 3D engine and dictation already use,
 * `<support>/gen3d/hf`. Its `models--Org--Name` entries are links onto the
 * library shelves: what a job downloads is moved onto its shelf when the job
 * ends (gen-manager → storage-main's runLibraryMigration, the step a finished
 * 3D download takes), and a repo already on a shelf is linked back at boot
 * (hub-relink.ts), so it is used where it is instead of fetched again.
 *
 * THE TOKEN. huggingface_hub reads its token from `HF_TOKEN_PATH`, by default
 * `$HF_HOME/token`. Moving HF_HOME must not lose a token the user saved with
 * `hf auth login` — that lives in THEIR HF_HOME — so when the workers' cache
 * has none of its own, the worker is pointed at the user's. An `HF_TOKEN` or
 * `HF_TOKEN_PATH` already in the environment is inherited and wins, as before.
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { cacheRoot } from '@bobble/inference';

/** `<support>/gen3d/hf` — the HF_HOME every Bobble Python worker shares. */
export function workersHfHome(root: string = cacheRoot()): string {
  return path.join(root, 'gen3d', 'hf');
}

/** Where huggingface_hub would look without us: `$HF_HOME`, else `$XDG_CACHE_HOME/huggingface`, else `~/.cache/huggingface`. */
export function userHfHome(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  const set = env.HF_HOME;
  if (set !== undefined && set.length > 0) return set;
  const xdg = env.XDG_CACHE_HOME;
  return path.join(
    xdg !== undefined && xdg.length > 0 ? xdg : path.join(home, '.cache'),
    'huggingface',
  );
}

/**
 * The variables a gen worker runs with: Bobble's HF_HOME, and the user's token
 * file when Bobble's cache holds none (see the header). Read at every job, so
 * a token saved while the app runs is picked up by the next one.
 */
export function genWorkerHfEnv(
  deps: {
    readonly env?: NodeJS.ProcessEnv;
    readonly home?: string;
    readonly hfHome?: string;
    readonly exists?: (p: string) => boolean;
  } = {},
): Record<string, string> {
  const env = deps.env ?? process.env;
  const exists = deps.exists ?? existsSync;
  const hfHome = deps.hfHome ?? workersHfHome();
  const out: Record<string, string> = { HF_HOME: hfHome };
  const inherited = env.HF_TOKEN_PATH;
  if (inherited !== undefined && inherited.length > 0) return out;
  if (exists(path.join(hfHome, 'token'))) return out;
  const theirs = path.join(userHfHome(env, deps.home), 'token');
  if (theirs !== path.join(hfHome, 'token') && exists(theirs)) out.HF_TOKEN_PATH = theirs;
  return out;
}
