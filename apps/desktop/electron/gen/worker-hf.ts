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
import { existsSync, lstatSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { cacheRoot } from '@bobble/inference';
import { hubEntryName } from '@bobble/model-store';
import {
  type CloneFile,
  type CloneTree,
  cloneTree,
  materializeOutsideLinks,
} from '../storage/repo-links';

export type { CloneFile, CloneTree };

/**
 * EVERY REPO HOLDS ITS OWN FILES. huggingface_hub 1.x otherwise keeps one copy
 * of each file for the whole cache (`hub/blobs/xx/<hash>`) and links repos to
 * it with relative links, which point at nothing once the library migration
 * moves a repo onto a shelf (storage/repo-links.ts). Set for every worker here,
 * and in the app's own environment at startup (main.ts) so each Python it
 * starts — the 3D engine, dictation, the chat engines — inherits it.
 */
export const HF_NO_SHARED_BLOBS = { HF_HUB_DISABLE_SHARED_BLOBS: '1' } as const;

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
  const out: Record<string, string> = { HF_HOME: hfHome, ...HF_NO_SHARED_BLOBS };
  const inherited = env.HF_TOKEN_PATH;
  if (inherited !== undefined && inherited.length > 0) return out;
  if (exists(path.join(hfHome, 'token'))) return out;
  const theirs = path.join(userHfHome(env, deps.home), 'token');
  if (theirs !== path.join(hfHome, 'token') && exists(theirs)) out.HF_TOKEN_PATH = theirs;
  return out;
}

function lstatOrNull(p: string): ReturnType<typeof lstatSync> | null {
  try {
    return lstatSync(p);
  } catch {
    return null;
  }
}

/**
 * WHAT THE OLD LEAK LEFT BEHIND IS USED, NOT FETCHED AGAIN. Until this fix the
 * workers downloaded into the user's own cache (see the header), so a Mac that
 * generated with an earlier Bobble has the model there — FLUX.2 klein alone is
 * 8.6 GB. Before a job, each of its repos that Bobble's hub lacks and the
 * user's hub has is CLONED into Bobble's hub: an APFS clone shares the blocks,
 * so it costs no disk, and the user's cache is only read. Where the disk
 * cannot clone (another volume) the files are copied, which takes the same
 * space the download would have and no network. The job's end then shelves it
 * like any download (gen-manager). If the copy fails, nothing is left and the
 * job downloads as before. Returns the repos it brought in.
 */
export async function adoptUserHubCopies(
  repos: readonly string[],
  deps: {
    readonly env?: NodeJS.ProcessEnv;
    readonly home?: string;
    readonly hfHome?: string;
    readonly clone?: CloneTree;
    readonly cloneFile?: CloneFile;
    readonly onSkip?: (repo: string, reason: string) => void;
  } = {},
): Promise<string[]> {
  const hub = path.join(deps.hfHome ?? workersHfHome(), 'hub');
  const theirs = path.join(userHfHome(deps.env ?? process.env, deps.home), 'hub');
  if (path.resolve(theirs) === path.resolve(hub)) return [];
  const clone = deps.clone ?? cloneTree;
  const adopted: string[] = [];
  for (const repo of repos) {
    const entry = hubEntryName(repo);
    const dest = path.join(hub, entry);
    // Already here: a download, or a link onto its shelf (even a broken one —
    // hub-relink's business, not this).
    if (lstatOrNull(dest) !== null) continue;
    const src = path.join(theirs, entry);
    if (lstatOrNull(src)?.isDirectory() !== true) continue;
    // A dot name: the migration (which takes `models--*`) never sees a half clone.
    const tmp = path.join(hub, `.${entry}.adopting-${process.pid}`);
    try {
      await mkdir(hub, { recursive: true });
      await rm(tmp, { recursive: true, force: true });
      await clone(src, tmp);
      // huggingface_hub 1.x links a repo's blobs into a store shared by the
      // whole hub (repo-links.ts): those links are made real files here, or
      // they would point at nothing in Bobble's hub.
      await materializeOutsideLinks(tmp, src, {
        ...(deps.cloneFile !== undefined ? { clone: deps.cloneFile } : {}),
      });
      await rename(tmp, dest);
      adopted.push(repo);
    } catch (err) {
      await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
      deps.onSkip?.(repo, err instanceof Error ? err.message : String(err));
    }
  }
  return adopted;
}
