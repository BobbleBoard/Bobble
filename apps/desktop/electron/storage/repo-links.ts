/**
 * A HUB REPO WHOSE LINKS LEAVE IT BREAKS WHEN IT MOVES — so before it moves
 * (and at boot, for one that already did) each such link becomes a real file.
 *
 * huggingface_hub 1.x keeps ONE copy of a file for the whole cache, in
 * `hub/blobs/<xx>/<hash>` (its "shared blob store"), and links each repo to it
 * with a RELATIVE link: `models--Org--Name/blobs/<etag>` → `../../blobs/xx/<hash>`.
 * That link is right only where it was written. The library migration renames
 * `models--Org--Name` onto a shelf (`~/Bobble/Models/Audio/Speech/org__name`),
 * where the same text points at a folder that does not exist — MEASURED
 * 2026-11-28: all eight such links in the library were dangling (both
 * Qwen3-TTS CustomVoice models, FluidVoice, Parakeet, Whisper turbo, the voice
 * isolator), and every "Mlx-audio produced no wav output" was this.
 *
 * Two parts:
 *  - The workers download with `HF_HUB_DISABLE_SHARED_BLOBS=1` (worker-hf.ts,
 *    and the app's own environment), so a new repo holds its files itself.
 *  - A repo written the shared way is made self-contained: each link whose
 *    target — read from where the repo was written — lies outside the repo is
 *    replaced by a CLONE of the file it reaches (APFS: no second copy on disk;
 *    another volume: a copy, the same bytes a download would take). A link the
 *    store can no longer serve is removed, so huggingface_hub fetches that one
 *    file again rather than tripping on a link to nothing.
 *
 * Links inside the repo (`snapshots/<rev>/x` → `../../blobs/<etag>`) move with
 * it and stay as they are.
 *
 * A STORE BLOB A CLEANUP REMOVED is never fetched again behind the user's
 * back. Copies nothing linked to any more were removed from the workers' store
 * on 2026-11-29 (19 blobs, 26.5 GB apparent, 15.3 GB actually freed — the rest
 * were blocks the shelf clones share), and the cleanup leaves a record of each
 * in `<hub>/blobs/.bobble-removed.json`. A link that still reaches one would
 * mean the cleanup missed a user: the boot pass then leaves the link and says
 * so (it does not drop it, which would make huggingface_hub fetch the file
 * again on the next load), and a job using that repo stops before its worker
 * starts with words saying what to do (`removedBlobLinks`).
 */
import { execFile } from 'node:child_process';
import { type Dirent, lstatSync, readdirSync, readlinkSync } from 'node:fs';
import {
  copyFile,
  cp,
  lstat,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
} from 'node:fs/promises';
import path from 'node:path';
import { hubEntryName } from '@bobble/model-store';

/** Copies a directory tree, links as links; clones each file where the disk can (APFS), else copies it. */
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
export const cloneTree: CloneTree = async (src, dest) => {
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

export const cloneFile: CloneFile = async (src, dest) => {
  if (process.platform !== 'darwin') {
    await copyFile(src, dest);
    return;
  }
  await runCp(['-c', src, dest]);
};

export interface OutsideLink {
  /** The link, inside the repo as it is now. */
  readonly link: string;
  /** What it points at, read from where the repo was written. */
  readonly target: string;
}

function within(p: string, root: string): boolean {
  return p === root || p.startsWith(`${root}${path.sep}`);
}

/**
 * The links in `dir` that point outside the repo, each with its target read
 * as if the repo still stood at `writtenAt` (where huggingface_hub wrote it:
 * the hub entry, `<hub>/models--Org--Name`, for a repo already on a shelf;
 * `dir` itself for one that has not moved). Synchronous and cheap — a repo is
 * a few dozen entries — for the migration, which decides per repo whether to
 * move it at once or after this pass.
 */
export function outsideLinks(dir: string, writtenAt: string = dir): OutsideLink[] {
  const root = path.resolve(writtenAt);
  const out: OutsideLink[] = [];
  const walk = (rel: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(path.join(dir, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const r = path.join(rel, ent.name);
      if (ent.isDirectory()) walk(r);
      else if (ent.isSymbolicLink()) {
        let text: string;
        try {
          text = readlinkSync(path.join(dir, r));
        } catch {
          continue;
        }
        const target = path.resolve(path.dirname(path.join(root, r)), text);
        if (!within(target, root)) out.push({ link: path.join(dir, r), target });
      }
    }
  };
  walk('');
  return out;
}

/** The async twin of {@link outsideLinks}, for passes that run beside the app (boot repair). */
async function outsideLinksAsync(dir: string, writtenAt: string): Promise<OutsideLink[]> {
  const root = path.resolve(writtenAt);
  const out: OutsideLink[] = [];
  const walk = async (rel: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(path.join(dir, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const r = path.join(rel, ent.name);
      if (ent.isDirectory()) await walk(r);
      else if (ent.isSymbolicLink()) {
        const text = await readlink(path.join(dir, r)).catch(() => null);
        if (text === null) continue;
        const target = path.resolve(path.dirname(path.join(root, r)), text);
        if (!within(target, root)) out.push({ link: path.join(dir, r), target });
      }
    }
  };
  await walk('');
  return out;
}

/** The record a store cleanup leaves beside the blobs it removed: `<hub>/blobs/.bobble-removed.json`. */
export const REMOVED_RECORD = '.bobble-removed.json';

/** One store blob a cleanup removed. */
export interface RemovedBlob {
  /** The store's name for it: `<hub>/blobs/<hash[0:2]>/<hash>`. */
  readonly hash: string;
  readonly bytes: number;
  /** The day it was removed, `YYYY-MM-DD`. */
  readonly at: string;
  /** The repos the store's own `.refs` manifest last named (none of them still linked to it). */
  readonly lastNamedBy: readonly string[];
}

/** The blobs a cleanup removed from `<hub>/blobs`, by hash; empty when it never ran. */
export async function readRemovedBlobs(hub: string): Promise<ReadonlyMap<string, RemovedBlob>> {
  const out = new Map<string, RemovedBlob>();
  let text: string;
  try {
    text = await readFile(path.join(hub, 'blobs', REMOVED_RECORD), 'utf8');
  } catch {
    return out;
  }
  try {
    const parsed = JSON.parse(text) as { removed?: unknown };
    if (Array.isArray(parsed.removed)) {
      for (const r of parsed.removed as Partial<RemovedBlob>[]) {
        if (typeof r?.hash === 'string') {
          out.set(r.hash, {
            hash: r.hash,
            bytes: typeof r.bytes === 'number' ? r.bytes : 0,
            at: typeof r.at === 'string' ? r.at : 'an earlier day',
            lastNamedBy: Array.isArray(r.lastNamedBy) ? r.lastNamedBy : [],
          });
        }
      }
    }
  } catch {
    /* an unreadable record names nothing */
  }
  return out;
}

/** The store blob a link target names, when it is one the cleanup removed. */
function removedBlobOf(
  target: string,
  removed: ReadonlyMap<string, RemovedBlob>,
): RemovedBlob | undefined {
  return removed.size === 0 ? undefined : removed.get(path.basename(target));
}

function removedReason(blob: RemovedBlob): string {
  return (
    `the store cleanup of ${blob.at} removed ${blob.hash.slice(0, 12)}… ` +
    `(${(blob.bytes / 1e9).toFixed(2)} GB) and this repo still links to it; ` +
    'left as it is so nothing fetches it again unasked'
  );
}

export interface MaterializeResult {
  /** Links now real files (clones of what they reached). */
  readonly cloned: string[];
  /** Links to nothing anywhere, removed so the file is fetched again. */
  readonly dropped: string[];
  /** Links left as they were, with why (a target that is a folder, a full disk). */
  readonly failed: { readonly link: string; readonly reason: string }[];
}

/**
 * Make `dir` self-contained: every link that leaves it (read from `writtenAt`)
 * becomes a clone of the file it reaches — from where it was written first,
 * else from wherever it resolves now. Each swap is a clone beside the link,
 * then a rename over it, so a reader sees the link or the file, never neither.
 * Pass `links` when the caller already walked the repo. A link to a blob in
 * `removed` (what a store cleanup took) is left as it is and reported as
 * failed, not dropped: dropping it would have huggingface_hub fetch the file
 * again, unasked, on the next load.
 */
export async function materializeOutsideLinks(
  dir: string,
  writtenAt: string = dir,
  deps: {
    readonly clone?: CloneFile;
    readonly links?: readonly OutsideLink[];
    readonly removed?: ReadonlyMap<string, RemovedBlob>;
  } = {},
): Promise<MaterializeResult> {
  const clone = deps.clone ?? cloneFile;
  const removed = deps.removed ?? new Map<string, RemovedBlob>();
  const links = deps.links ?? (await outsideLinksAsync(dir, writtenAt));
  const result: MaterializeResult = { cloned: [], dropped: [], failed: [] };
  const here = await realpath(dir).catch(() => path.resolve(dir));
  for (const { link, target } of links) {
    let real = await realpath(target).catch(() => null);
    if (real === null) {
      // Not where it was written: does it still resolve where it is (an
      // absolute link, say)? One that lands back inside the repo is fine.
      const now = await realpath(link).catch(() => null);
      if (now !== null && within(now, here)) continue;
      real = now;
    }
    const gone = real === null ? removedBlobOf(target, removed) : undefined;
    if (gone !== undefined) {
      result.failed.push({ link, reason: removedReason(gone) });
      continue;
    }
    if (real === null) {
      await rm(link, { force: true }).catch(() => undefined);
      result.dropped.push(link);
      continue;
    }
    const tmp = `${link}.bobble-clone-${process.pid}`;
    try {
      await rm(tmp, { recursive: true, force: true });
      await clone(real, tmp);
      await rename(tmp, link);
      result.cloned.push(link);
    } catch (err) {
      await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
      result.failed.push({ link, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  return result;
}

/** A shelved repo the boot pass looked at, by its hub entry. */
export interface RepairOutcome extends MaterializeResult {
  readonly entry: string;
  readonly dir: string;
}

/**
 * THE BOOT PASS, for repos that moved before this fix: every hub entry that is
 * a link onto a shelf (`<hub>/models--Org--Name` → the shelf folder) has its
 * outside links — read from the entry, where they were written — made real.
 * The shared store is still in the hub, so nothing is fetched. Entries named
 * in `skip` (a repo a job is writing) are left alone. Reports only the repos
 * it changed or could not.
 */
export async function repairShelvedHubLinks(
  hub: string,
  deps: {
    readonly skip?: (entry: string) => boolean;
    readonly clone?: CloneFile;
  } = {},
): Promise<RepairOutcome[]> {
  const out: RepairOutcome[] = [];
  let names: string[];
  try {
    names = await readdir(hub);
  } catch {
    return out;
  }
  const removed = await readRemovedBlobs(hub);
  for (const entry of names) {
    if (!entry.startsWith('models--') || deps.skip?.(entry) === true) continue;
    const at = path.join(hub, entry);
    let isLink = false;
    try {
      isLink = lstatSync(at).isSymbolicLink();
    } catch {
      continue;
    }
    if (!isLink) continue;
    const dir = await realpath(at).catch(() => null);
    if (dir === null) continue; // a link to a shelf folder that is gone: hub-relink's business
    const links = await outsideLinksAsync(dir, at);
    if (links.length === 0) continue;
    const r = await materializeOutsideLinks(dir, at, {
      links,
      removed,
      ...(deps.clone !== undefined ? { clone: deps.clone } : {}),
    });
    out.push({ entry, dir, ...r });
  }
  return out;
}

/** A file of a job's repo that links to a store blob a cleanup removed. */
export interface RemovedBlobLink {
  readonly repo: string;
  readonly link: string;
  readonly blob: RemovedBlob;
}

/**
 * BEFORE A JOB: the links of `repos` (in the workers' `hub`) that reach a
 * store blob a cleanup removed. Nothing to read when no cleanup ran (no
 * record), so a job pays one failed file open. A repo with any is not
 * handed to its worker — huggingface_hub would fetch each such file again,
 * unasked — but stopped with {@link removedBlobMessage}.
 */
export async function removedBlobLinks(
  hub: string,
  repos: readonly string[],
): Promise<RemovedBlobLink[]> {
  const removed = await readRemovedBlobs(hub);
  const out: RemovedBlobLink[] = [];
  if (removed.size === 0) return out;
  for (const repo of repos) {
    const at = path.join(hub, hubEntryName(repo));
    const st = await lstat(at).catch(() => null);
    if (st === null) continue;
    const dir = st.isSymbolicLink() ? await realpath(at).catch(() => null) : at;
    if (dir === null) continue;
    for (const { link, target } of await outsideLinksAsync(dir, at)) {
      const blob = removedBlobOf(target, removed);
      if (blob === undefined) continue;
      if ((await realpath(link).catch(() => null)) !== null) continue; // it resolves after all
      out.push({ repo, link, blob });
    }
  }
  return out;
}

/** What a stopped job says: which model, what happened, what to do. */
export function removedBlobMessage(found: readonly RemovedBlobLink[]): string {
  const repos = [...new Set(found.map((f) => f.repo))];
  const bytes = [...new Map(found.map((f) => [f.blob.hash, f.blob.bytes])).values()].reduce(
    (a, b) => a + b,
    0,
  );
  const at = found[0]?.blob.at ?? 'an earlier day';
  return (
    `${repos.join(', ')} is missing ${found.length === 1 ? 'a file' : `${found.length} files`} ` +
    `(${(bytes / 1e9).toFixed(2)} GB): the download-store cleanup of ${at} removed ` +
    `${found.length === 1 ? 'it' : 'them'} while this model still pointed there. ` +
    'Nothing was fetched again. To get it back, remove the model in Manage Storage ' +
    'and run this again to download it fresh.'
  );
}
