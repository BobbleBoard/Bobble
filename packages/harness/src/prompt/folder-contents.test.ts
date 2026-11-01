import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { folderContentsLine } from './folder-contents.js';

describe('what the folder holds', () => {
  const dirs: string[] = [];
  const dir = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'folder-contents-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('empty, apart from the app’s own dotfile', () => {
    const d = dir();
    writeFileSync(join(d, '.bobble-chat'), 'x');
    expect(folderContentsLine(d)).toContain('It is empty');
  });
  it('a folder not made yet is empty too', () => {
    expect(folderContentsLine(join(dir(), 'not-yet'))).toContain('It is empty');
  });
  it('names what is there, folders marked', () => {
    const d = dir();
    writeFileSync(join(d, 'b.md'), 'x');
    mkdirSync(join(d, 'a'));
    expect(folderContentsLine(d)).toBe('It holds: a/, b.md.');
  });
  it('a long list stops, and says how much is left', () => {
    const d = dir();
    for (let i = 0; i < 25; i++) writeFileSync(join(d, `f${String(i).padStart(2, '0')}`), '');
    expect(folderContentsLine(d)).toMatch(/f19, and 5 more\.$/);
  });
});
