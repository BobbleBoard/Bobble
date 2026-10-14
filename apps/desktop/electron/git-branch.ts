/**
 * WHICH BRANCH A FOLDER IS ON — read off the disk, no `git` binary.
 *
 * The chat's overview panel names the branch beside the folder (the user,
 * 2026-10-14, after the right-hand overview in other desktop apps). Running
 * `git` would mean a child process per look, a PATH that differs under
 * Finder, and a prompt to install the Command Line Tools on a Mac that has
 * never had them. The answer is one small file: walk up from the folder to
 * the first `.git`, follow a worktree's `gitdir:` pointer when `.git` is a
 * FILE, and read `HEAD`.
 *
 * Read-only, local, bounded: nothing here writes, spawns or reaches a network.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface GitBranchInfo {
  /** The branch name, or a short sha when HEAD is detached; null outside a repo. */
  readonly branch: string | null;
  /** HEAD names a commit rather than a branch. */
  readonly detached: boolean;
}

const NONE: GitBranchInfo = { branch: null, detached: false };

/** Enough levels for any real folder, few enough that a loop cannot run away. */
const MAX_LEVELS = 64;

/** HEAD is one short line; a `.git` pointer file is one line too. */
const MAX_READ_BYTES = 4096;

function readSmall(file: string): string | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(MAX_READ_BYTES);
    const n = fs.readSync(fd, buf, 0, MAX_READ_BYTES, 0);
    return buf.subarray(0, n).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

/**
 * The git directory that governs `start`: the nearest `.git` folder above it,
 * or where a `.git` FILE points (`gitdir: …`, the shape a worktree or a
 * submodule checkout has). Null outside any repository.
 */
export function findGitDir(start: string): string | null {
  let dir = path.resolve(start);
  for (let i = 0; i < MAX_LEVELS; i++) {
    const dotGit = path.join(dir, '.git');
    let stat: fs.Stats | null = null;
    try {
      stat = fs.statSync(dotGit);
    } catch {
      stat = null;
    }
    if (stat?.isDirectory() === true) return dotGit;
    if (stat?.isFile() === true) {
      const pointer = /^gitdir:\s*(.+)$/m.exec(readSmall(dotGit) ?? '');
      return pointer?.[1] === undefined ? null : path.resolve(dir, pointer[1].trim());
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

/**
 * What a HEAD file says: `ref: refs/heads/<branch>`, or a bare commit id when
 * detached (shown as the seven-character short sha everyone recognises).
 */
export function parseHead(text: string): GitBranchInfo | null {
  const line = text.trim();
  const ref = /^ref:\s*(\S+)$/.exec(line);
  if (ref?.[1] !== undefined) {
    const name = ref[1];
    const branch = name.startsWith('refs/heads/') ? name.slice('refs/heads/'.length) : name;
    return branch.length > 0 ? { branch, detached: false } : null;
  }
  if (/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(line)) {
    return { branch: line.slice(0, 7).toLowerCase(), detached: true };
  }
  return null;
}

/** The branch `folder` is on, or `{ branch: null }` when it is not in a repository. */
export function readGitBranch(folder: string): GitBranchInfo {
  if (folder.trim() === '') return NONE;
  try {
    if (!fs.statSync(folder).isDirectory()) return NONE;
  } catch {
    // A folder that is gone is not "inside whatever repo its parent is in".
    return NONE;
  }
  const gitDir = findGitDir(folder);
  if (gitDir === null) return NONE;
  const head = readSmall(path.join(gitDir, 'HEAD'));
  return head === null ? NONE : (parseHead(head) ?? NONE);
}
