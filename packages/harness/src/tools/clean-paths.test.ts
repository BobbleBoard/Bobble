import { describe, expect, it } from 'vitest';
import { cleanResultPaths, relativizeRoots, ROOT_LINE } from './clean-paths.js';

const RAW = '/var/folders/4h/T/home/Bobble/make-a-motion/workspace';
const REAL = `/private${RAW}`;

describe('no tool hands the model its workspace’s absolute path (2026-11-22)', () => {
  it('makes `motion new`’s path relative, in either spelling', () => {
    expect(relativizeRoots(`Write its page: ${REAL}/motion/s/index.html`, [RAW, REAL])).toBe(
      'Write its page: motion/s/index.html',
    );
    expect(relativizeRoots(`⚠ [${RAW}/motion/s/index.html:119:3] nested`, [RAW, REAL])).toBe(
      '⚠ [motion/s/index.html:119:3] nested',
    );
  });

  it('writes the root alone as "." and leaves other paths alone', () => {
    expect(
      relativizeRoots(`cwd: ${REAL}\nother: /var/folders/4h/T/home/Bobble/x`, [RAW, REAL]),
    ).toBe('cwd: .\nother: /var/folders/4h/T/home/Bobble/x');
    // A longer folder that only starts with the root's text is not the root.
    expect(relativizeRoots(`${RAW}-old/a`, [RAW])).toBe(`${RAW}-old/a`);
  });

  it('answers `pwd` with what "." is (Inkling, 2026-11-29: a bare "." read as broken)', () => {
    expect(relativizeRoots(`${REAL}\n`, [RAW, REAL])).toBe(`${ROOT_LINE}\n`);
    expect(relativizeRoots(`before\n${RAW}/\nafter`, [RAW, REAL])).toBe(`before\n${ROOT_LINE}\nafter`);
    expect(ROOT_LINE.includes('/')).toBe(false);
  });

  it('never rewrites a read’s file text (an edit must match the file)', () => {
    const content = [{ type: 'text', text: `${RAW}/a` }];
    expect(cleanResultPaths('read', content, [RAW])).toBeNull();
    expect(cleanResultPaths('bash', content, [RAW])).toEqual([{ type: 'text', text: 'a' }]);
    expect(cleanResultPaths('bash', [{ type: 'text', text: 'nothing here' }], [RAW])).toBeNull();
  });
});
