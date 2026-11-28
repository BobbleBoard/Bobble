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
import { execFile } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { copyFile, cp, mkdir, readdir, readlink, realpath, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { cacheRoot } from '@bobble/inference';
import { hubEntryName } from '@bobble/model-store';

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

/** Copies a directory tree, links as links; the default clones each file where the disk can (APFS), else copies it. */
export type CloneTree = (src: string, dest: string) => Promise<void>;
/** Copies one file the same way. */
export type CloneFile = (src: string, dest: string) => Promise<void>;

function runCp(args: readonly string[]): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    execFile('/bin/cp', [...args], (err, _out, stderr) => {
      if (err === null) resolve();
      else reject(new Error(stderr.trim().length > 0 ? stderr.trim() : err.message));
    });
  });
}

/*
 * macOS `cp -c` clones through clonefile(2) and falls back to a copy where it
 * cannot (another volume). Node's COPYFILE_FICLONE does NOT clone on macOS —
 * MEASURED 2026-11-27 on APFS, Node 26: an 800 MB file took 800 MB of free
 * space through `fs.copyFile(…, COPYFILE_FICLONE)` and none through `cp -c` —
 * and FICLONE_FORCE is ENOSYS. `-R` keeps links as links.
 */
const cloneTree: CloneTree = async (src, dest) => {
  if (process.platform !== 'darwin') {
    await cp(src, dest, {
      recursive: true,
      verbatimSymlinks: true,
      errorOnExist: true,
      force: false,
    });
    return;
  }
  await runCp(['-cR', src, dest]);
};

const cloneFile: CloneFile = async (src, dest) => {
  if (process.platform !== 'darwin') {
    await copyFile(src, dest);
    return;
  }
  await runCp(['-c', src, dest]);
};

/*
 * A REPO'S LINKS MAY LEAVE THE REPO. huggingface_hub links `snapshots/<rev>/…`
 * to `../../blobs/<sha>` inside the repo, but a cache that was deduplicated
 * keeps the bytes once for the whole hub — SEEN 2026-11-27 in the user's
 * cache: `models--…/blobs/<sha>` → `../../blobs/2b/<sha>`, a store at
 * `hub/blobs/` shared by every repo. Cloned as links, those point at nothing
 * in Bobble's hub, and the first job failed to open `vae/0.safetensors`. So
 * every link in the clone that reached outside the source repo is replaced by
 * a clone of the file it reached. One the user's own cache cannot resolve
 * either is dropped, and the job fetches that file.
 */
async function bringOutsideLinksIn(src: string, dest: string, file: CloneFile): Promise<void> {
  const inside = (p: string) => p === src || p.startsWith(`${src}${path.sep}`);
  const walk = async (rel: string): Promise<void> => {
    for (const ent of await readdir(path.join(dest, rel), { withFileTypes: true })) {
      const r = path.join(rel, ent.name);
      if (ent.isDirectory()) {
        await walk(r);
        continue;
      }
      if (!ent.isSymbolicLink()) continue;
      const link = path.join(dest, r);
      const target = path.resolve(path.dirname(path.join(src, r)), await readlink(link));
      if (inside(target)) continue;
      await rm(link);
      const real = await realpath(target).catch(() => null);
      if (real !== null) await file(real, link);
    }
  };
  await walk('');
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
      await bringOutsideLinksIn(src, tmp, deps.cloneFile ?? cloneFile);
      await rename(tmp, dest);
      adopted.push(repo);
    } catch (err) {
      await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
      deps.onSkip?.(repo, err instanceof Error ? err.message : String(err));
    }
  }
  return adopted;
}
