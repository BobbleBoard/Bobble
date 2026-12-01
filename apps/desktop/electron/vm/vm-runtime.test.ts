import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeInstalled } from '@bobble/vm';
import { describe, expect, it } from 'vitest';
import type { VmStatus } from './vm-contract';
import { allowVmRoot, balloonTarget, createVmRuntime } from './vm-runtime';

describe('which folders a command may have shared', () => {
  const home = '/Users/x';
  const base = '/Users/x/.bobble/sandbox';
  const known = ['/Users/x/Desktop/site', '/Volumes/d/assets'];
  it("a chat's own sandbox folder, never the base itself", () => {
    expect(allowVmRoot(`${base}/chat-1`, known, base, home)).toBe(true);
    expect(allowVmRoot(base, known, base, home)).toBe(false);
  });
  it('a folder the person gave, or inside one', () => {
    expect(allowVmRoot('/Users/x/Desktop/site', known, base, home)).toBe(true);
    expect(allowVmRoot('/Users/x/Desktop/site/src', known, base, home)).toBe(true);
    expect(allowVmRoot('/Users/x/Desktop/site-old', known, base, home)).toBe(false);
  });
  it('by real path on both sides (a folder kept as /var/… is the /private/var/… a command asks for)', () => {
    const links = (p: string) => p.replace(/^\/var\//, '/private/var/');
    const chat = '/var/folders/t/home/Bobble/chat-1';
    expect(allowVmRoot(`/private${chat}/workspace`, [chat], base, home)).toBe(false);
    expect(allowVmRoot(`/private${chat}/workspace`, [chat], base, home, links)).toBe(true);
    expect(allowVmRoot('/private/var/h', [], base, '/var/h', links)).toBe(false);
    expect(allowVmRoot('/private/var/b/c1', [], '/var/b', home, links)).toBe(true);
  });
  it('never the home folder or the root, even if listed', () => {
    expect(allowVmRoot(home, [...known, home], base, home)).toBe(false);
    expect(allowVmRoot('/', [...known, '/'], base, home)).toBe(false);
    expect(allowVmRoot('/Users/x/Documents', [home], base, home)).toBe(false);
  });
});

describe('how far the balloon takes a quiet guest', () => {
  it('to what it uses plus headroom, never below the floor', () => {
    expect(balloonTarget(4096, 200)).toBe(1024);
    expect(balloonTarget(4096, 1400)).toBe(2304);
  });
  it('leaves it alone when it is using nearly all of it, or when it did not say', () => {
    expect(balloonTarget(4096, 3300)).toBeNull();
    expect(balloonTarget(4096, undefined)).toBeNull();
    expect(balloonTarget(1024, 100)).toBeNull();
  });
});

describe('the runtime before it runs', () => {
  const make = (dir: string, seen: VmStatus[] = []) =>
    createVmRuntime({
      dir,
      helper: '/nonexistent/bobble-vm',
      agentSource: () => '',
      shares: () => [],
      allowRoot: () => true,
      onStatus: (s) => seen.push(s),
    });

  it('not set up: absent, and commands stay on the Mac', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'vm-rt-'));
    const rt = make(dir);
    expect(rt.status().phase).toBe('absent');
    expect(rt.status().line).toMatch(/Not set up/);
    expect(rt.inUse()).toBe(false);
  });

  it('installed but its first start never finished: not used yet', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'vm-rt-'));
    writeFileSync(path.join(dir, 'disk.raw'), '');
    writeInstalled(dir, {
      image: 'debian-13-arm64',
      sizes: { memoryMiB: 4096, cpus: 4, diskGiB: 32 },
      installedAt: 1,
    });
    const rt = make(dir);
    expect(rt.status().phase).toBe('stopped');
    expect(rt.inUse()).toBe(false);
  });

  it('set up: asleep and in use; switched off it is not, and says so', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'vm-rt-'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'disk.raw'), '');
    writeInstalled(dir, {
      image: 'debian-13-arm64',
      sizes: { memoryMiB: 4096, cpus: 4, diskGiB: 32 },
      installedAt: 1,
      setUp: true,
    });
    const seen: VmStatus[] = [];
    const rt = make(dir, seen);
    expect(rt.inUse()).toBe(true);
    expect(rt.status().line).toMatch(/Asleep/);
    rt.setEnabled(false);
    expect(rt.inUse()).toBe(false);
    expect(rt.status().line).toMatch(/^Off/);
    expect(seen.at(-1)?.enabled).toBe(false);
  });

  it('memory and processors change for the next start; the disk does not', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'vm-rt-'));
    writeFileSync(path.join(dir, 'disk.raw'), '');
    writeInstalled(dir, {
      image: 'debian-13-arm64',
      sizes: { memoryMiB: 4096, cpus: 4, diskGiB: 32 },
      installedAt: 1,
      setUp: true,
    });
    const rt = make(dir);
    const s = rt.setSizes({ memoryMiB: 6144, cpus: 2 });
    expect(s.sizes).toMatchObject({ memoryMiB: 6144, cpus: 2, diskGiB: 32 });
  });
});
