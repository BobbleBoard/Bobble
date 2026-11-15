import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixCommandPaths, foldName, lookalikeNote, lookalikePath } from './lookalike-path.js';

/** U+202F, written by code point so the file shows it. */
const NNBSP = String.fromCodePoint(0x202f);
const NBSP = String.fromCodePoint(0xa0);

function shotDir(): { dir: string; real: string } {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'lookalike-')), 'Screen Shots');
  mkdirSync(dir, { recursive: true });
  const real = path.join(dir, `Screenshot 2026-11-12 at 9.41.03${NNBSP}PM.png`);
  writeFileSync(real, 'png');
  return { dir, real };
}

describe('a path that misses by a space you cannot see', () => {
  it('finds the screenshot whose name has a narrow no-break space before PM', () => {
    const { dir, real } = shotDir();
    expect(lookalikePath(path.join(dir, 'Screenshot 2026-11-12 at 9.41.03 PM.png'))).toBe(real);
  });

  it('leaves a path that exists, and one that matches nothing', () => {
    const { dir, real } = shotDir();
    expect(lookalikePath(real)).toBeNull();
    expect(lookalikePath(path.join(dir, 'Screenshot 2026-11-12 at 9.41.04 PM.png'))).toBeNull();
  });

  it('never picks between two files that fold to the same name', () => {
    const { dir } = shotDir();
    writeFileSync(path.join(dir, `Screenshot 2026-11-12 at 9.41.03${NBSP}PM.png`), 'other');
    expect(lookalikePath(path.join(dir, 'Screenshot 2026-11-12 at 9.41.03 PM.png'))).toBeNull();
  });

  it('folds odd spaces and composition, nothing else', () => {
    expect(foldName(`a${NNBSP}b${NBSP}c`)).toBe('a b c');
    expect(foldName(`e${String.fromCodePoint(0x301)}`)).toBe(String.fromCodePoint(0xe9));
    expect(foldName('A')).not.toBe(foldName('a'));
  });

  it("makes a bash command's quoted path real and says so", () => {
    const { dir, real } = shotDir();
    const typed = path.join(dir, 'Screenshot 2026-11-12 at 9.41.03 PM.png');
    const r = fixCommandPaths(`python3 -c "from PIL import Image; Image.open('${typed}')"`);
    expect(r.command).toContain(`'${real}'`);
    expect(r.fixed).toEqual([{ from: typed, to: real }]);
    expect(lookalikeNote(typed, real)).toContain('U+202F');
  });

  it('makes a path with escaped spaces real too, still escaped', () => {
    const { dir, real } = shotDir();
    const typed = path.join(dir, 'Screenshot 2026-11-12 at 9.41.03 PM.png');
    const esc = (p: string) => p.replace(/ /g, '\\ ');
    const r = fixCommandPaths(`sips -z 448 448 ${esc(typed)} --out /tmp/out.png`);
    expect(r.command).toBe(`sips -z 448 448 ${esc(real)} --out /tmp/out.png`);
    expect(r.fixed).toEqual([{ from: typed, to: real }]);
  });

  it('makes a name relative to a leading cd real (Spark 4B, 2026-11-14)', () => {
    const { dir, real } = shotDir();
    const name = 'Screenshot 2026-11-12 at 9.41.03 PM.png';
    const r = fixCommandPaths(`cd "${dir}" && magick "${name}" -resize 448x448! "out.png"`);
    expect(r.command).toBe(
      `cd "${dir}" && magick "${path.basename(real)}" -resize 448x448! "out.png"`,
    );
    expect(r.fixed).toEqual([{ from: name, to: path.basename(real) }]);
  });

  it('reads a quoted name against the call folder, and leaves words that are not files', () => {
    const { dir, real } = shotDir();
    const r = fixCommandPaths(
      'echo "hello there" && file "Screenshot 2026-11-12 at 9.41.03 PM.png"',
      undefined,
      undefined,
      dir,
    );
    expect(r.command).toBe(`echo "hello there" && file "${path.basename(real)}"`);
  });

  it('keeps a command whose paths are fine', () => {
    const { real } = shotDir();
    const cmd = `ls -la "${real}" '/tmp' "/no such/place"`;
    expect(fixCommandPaths(cmd)).toEqual({ command: cmd, fixed: [] });
  });
});
