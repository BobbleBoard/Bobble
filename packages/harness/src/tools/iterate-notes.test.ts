import { describe, expect, it } from 'vitest';
import { lookNote, rewriteNote } from './iterate-notes.js';

const page = Array.from({ length: 20 }, (_, i) => `<rect id="r${i}" x="${i * 10}" />`).join('\n');

describe('iterate on the file, not in the head (2026-11-22)', () => {
  it('names a write that sent a whole file again to change a few lines', () => {
    const next = page.replace('x="30"', 'x="35"').replace('x="40"', 'x="45"');
    const note = rewriteNote(page, next);
    expect(note).toContain('18 of these 20 lines were already in the file');
    expect(note).toContain('to change 2');
    expect(note).toContain('`edit`');
  });

  it('is quiet for a new file, a small one, a real rewrite, or no change', () => {
    expect(rewriteNote(null, page)).toBeNull();
    expect(rewriteNote('a\nb\nc', 'a\nb\nd')).toBeNull();
    expect(rewriteNote(page, page.replace(/x="/g, 'cx="'))).toBeNull();
    expect(rewriteNote(page, page)).toBeNull();
  });

  it('says how to look at a first drawing or page, and nothing for other files', () => {
    expect(lookNote('pelican.svg')).toContain(
      '`qlmanage -t -s 1280 -o . pelican.svg` makes `pelican.svg.png`',
    );
    expect(lookNote('site/index.html')).toContain('-o site site/index.html');
    expect(lookNote('site/index.html')).toContain('browser snapshot --screenshot');
    expect(lookNote('build.py')).toBeNull();
  });
});
