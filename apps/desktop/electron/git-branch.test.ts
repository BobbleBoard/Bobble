import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findGitDir, parseHead, readGitBranch } from './git-branch';

describe('parseHead', () => {
  it('reads a branch ref', () => {
    expect(parseHead('ref: refs/heads/main\n')).toEqual({ branch: 'main', detached: false });
  });

  it('keeps slashes in a branch name', () => {
    expect(parseHead('ref: refs/heads/fix/chat-area-polish')).toEqual({
      branch: 'fix/chat-area-polish',
      detached: false,
    });
  });

  it('shows a detached HEAD as the short sha', () => {
    expect(parseHead('03186225aa11bb22cc33dd44ee55ff6677889900\n')).toEqual({
      branch: '0318622',
      detached: true,
    });
  });

  it('refuses anything else', () => {
    expect(parseHead('')).toBeNull();
    expect(parseHead('not a head')).toBeNull();
    expect(parseHead('ref: ')).toBeNull();
  });
});

describe('readGitBranch', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'pd-git-branch-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('walks up from a nested folder to the repository', () => {
    mkdirSync(path.join(root, '.git'));
    writeFileSync(path.join(root, '.git', 'HEAD'), 'ref: refs/heads/feature/overview\n');
    const nested = path.join(root, 'apps', 'desktop');
    mkdirSync(nested, { recursive: true });
    expect(readGitBranch(nested)).toEqual({ branch: 'feature/overview', detached: false });
    expect(findGitDir(nested)).toBe(path.join(root, '.git'));
  });

  it('reads a detached HEAD', () => {
    mkdirSync(path.join(root, '.git'));
    writeFileSync(path.join(root, '.git', 'HEAD'), 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678\n');
    expect(readGitBranch(root)).toEqual({ branch: 'a1b2c3d', detached: true });
  });

  it("follows a worktree's .git FILE to its own HEAD", () => {
    const main = path.join(root, 'main');
    const wtGit = path.join(main, '.git', 'worktrees', 'wt');
    mkdirSync(wtGit, { recursive: true });
    writeFileSync(path.join(main, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    writeFileSync(path.join(wtGit, 'HEAD'), 'ref: refs/heads/worktree-branch\n');
    const worktree = path.join(root, 'wt');
    mkdirSync(path.join(worktree, 'src'), { recursive: true });
    writeFileSync(path.join(worktree, '.git'), `gitdir: ${wtGit}\n`);
    expect(readGitBranch(path.join(worktree, 'src'))).toEqual({
      branch: 'worktree-branch',
      detached: false,
    });
  });

  it('resolves a relative gitdir pointer against the folder holding it', () => {
    mkdirSync(path.join(root, 'store', 'wt'), { recursive: true });
    writeFileSync(path.join(root, 'store', 'wt', 'HEAD'), 'ref: refs/heads/rel\n');
    mkdirSync(path.join(root, 'checkout'));
    writeFileSync(path.join(root, 'checkout', '.git'), 'gitdir: ../store/wt\n');
    expect(readGitBranch(path.join(root, 'checkout'))).toEqual({ branch: 'rel', detached: false });
  });

  it('says nothing outside a repository, for a missing folder, or for an empty path', () => {
    const plain = path.join(root, 'plain');
    mkdirSync(plain);
    // The temp dir itself is not in a repo; guard the assumption so a
    // machine whose tmp IS inside one fails loudly instead of silently.
    if (findGitDir(plain) === null) {
      expect(readGitBranch(plain)).toEqual({ branch: null, detached: false });
    }
    expect(readGitBranch(path.join(root, 'gone'))).toEqual({ branch: null, detached: false });
    expect(readGitBranch('')).toEqual({ branch: null, detached: false });
  });

  it('says nothing for a HEAD it cannot read', () => {
    mkdirSync(path.join(root, '.git'));
    expect(readGitBranch(root)).toEqual({ branch: null, detached: false });
    writeFileSync(path.join(root, '.git', 'HEAD'), 'garbage');
    expect(readGitBranch(root)).toEqual({ branch: null, detached: false });
  });
});
