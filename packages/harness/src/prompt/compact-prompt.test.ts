import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alsoFoldersSentence } from './capability-prompt.js';
import { compactParts, compactPrompt, promptMode } from './compact-prompt.js';

const FULL = readFileSync(new URL('./fixtures/full-prompt-cli.md', import.meta.url), 'utf8');

describe('compactPrompt', () => {
  it('keeps the date, the folder and which commands are here, on or off', () => {
    const p = compactParts(FULL);
    expect(p.date).toBe('2026-11-16');
    expect(p.folder).toBe('write-a-short-memo');
    expect(p.on).toEqual([
      'browser',
      'mac',
      'chrome',
      'web',
      'media',
      'motion',
      'svg',
      'diagram',
      'chart',
      'math',
      'office',
      '3d',
      'blender',
      'godot',
      'coordinate',
      'machine',
    ]);
    expect(p.off).toEqual([
      { name: 'apple', how: 'apple status' },
      { name: 'google', how: 'google status' },
    ]);
  });
  it('is a few lines, a twentieth of the full prompt', () => {
    const c = compactPrompt(FULL);
    expect(c).toBe(
      [
        'Current date: 2026-11-16',
        'Working folder: `write-a-short-memo` — every path is relative to it, and every command starts in it.',
        'Commands (run with bash): browser, mac, chrome, web, media, motion, svg, diagram, chart, math, office, 3d, blender, godot, coordinate, machine.',
        'Off on this Mac: apple (`apple status` says how to turn it on), google (`google status` says how to turn it on).',
      ].join('\n'),
    );
    expect(c.length * 20).toBeLessThan(FULL.length);
  });
  it('is only on when asked for', () => {
    expect(promptMode({})).toBe('full');
    expect(promptMode({ BOBBLE_PROMPT: 'compact' })).toBe('compact');
  });
});

describe('folders added beside the working folder (Add a folder…, 2026-11-29)', () => {
  it('are said the way the person would say them, and only when there are some', () => {
    expect(alsoFoldersSentence([], '/Users/x')).toBe('');
    expect(alsoFoldersSentence(['/Users/x/site', '/Volumes/d/assets/'], '/Users/x')).toBe(
      ' Also yours to work in: `~/site`, `/Volumes/d/assets` (use these paths).',
    );
  });

  it('the minimal prompt carries them under the working folder', () => {
    const full = FULL.replace(
      'say paths that way too. `pwd` prints where it is on disk.',
      'say paths that way too. `pwd` prints where it is on disk. Also yours to work in: `~/site` (use these paths).',
    );
    expect(compactParts(full).also).toBe('`~/site`');
    expect(compactPrompt(full)).toContain('Also yours to work in: `~/site` (use these paths).');
    expect(compactParts(FULL).also).toBeNull();
  });
});
