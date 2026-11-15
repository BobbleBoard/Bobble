import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cliPageCommand,
  nextPagePath,
  pageHead,
  type ReadingTurn,
  readingDir,
  readingLayerOn,
  shapeFileRead,
  shapePage,
  tildePath,
  untildePath,
} from './reading-layer.js';

function report(): string {
  const out = ['# Field notes', '', 'Kept by the survey team.', ''];
  for (let s = 1; s <= 50; s++) {
    out.push(`## Day ${s}`, '');
    for (let p = 0; p < 5; p++) {
      out.push(
        `Walked the eastern transect and logged the usual birds and weather, day ${s}, entry ${p}.`,
        '',
      );
    }
    if (s === 44) out.push('The rare heron was seen at the north pond at 06:40 by Tomasz.', '');
  }
  return out.join('\n');
}

function turn(over: Partial<ReadingTurn> = {}): ReadingTurn {
  return {
    query: 'when was the rare heron seen and by whom',
    windowTokens: 16_384,
    usedTokens: 2000,
    ownFiles: new Set(),
    shaped: new Set(),
    ...over,
  };
}

describe('shapeFileRead', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reading-'));
  const doc = join(dir, 'notes.md');
  writeFileSync(doc, report());
  const code = join(dir, 'big.ts');
  writeFileSync(code, 'export const x = 1;\n'.repeat(5000));

  it('shapes an unbounded read of a long document, from the whole file', () => {
    const t = turn();
    const r = shapeFileRead({ path: 'notes.md' }, dir, dir, t);
    expect(r?.kind).toBe('shaped');
    expect(r?.text).toContain('The rare heron was seen at the north pond at 06:40 by Tomasz.');
    expect(r?.text).toContain(`The whole file is ${doc}`);
    expect(t.shaped.has(doc)).toBe(true);
  });
  it('gives the text itself, bounded, when the same document is read again', () => {
    const t = turn();
    shapeFileRead({ path: doc }, dir, dir, t);
    const again = shapeFileRead({ path: doc }, dir, dir, t);
    expect(again?.kind).toBe('page');
    expect(again?.text.startsWith('# Field notes')).toBe(true);
    expect(again?.text).toMatch(/\[Lines 1-\d+ of /);
  });
  it('leaves bounded reads, code, short files and the chat’s own files alone', () => {
    expect(shapeFileRead({ path: doc, offset: 200, limit: 40 }, dir, dir, turn())).toBeNull();
    expect(shapeFileRead({ path: doc, limit: 40 }, dir, dir, turn())).toBeNull();
    expect(shapeFileRead({ path: code }, dir, dir, turn())).toBeNull();
    const short = join(dir, 'short.md');
    writeFileSync(short, '# Hi\n\nA short note.\n');
    expect(shapeFileRead({ path: short }, dir, dir, turn())).toBeNull();
    expect(shapeFileRead({ path: doc }, dir, dir, turn({ ownFiles: new Set([doc]) }))).toBeNull();
    expect(shapeFileRead({ path: join(dir, 'missing.md') }, dir, dir, turn())).toBeNull();
  });
  it('gives a big window room to see a mid-sized document whole', () => {
    const mid = join(dir, 'mid.md');
    writeFileSync(mid, report().slice(0, 12_000));
    expect(shapeFileRead({ path: mid }, dir, dir, turn({ windowTokens: 16_384 }))).not.toBeNull();
    expect(shapeFileRead({ path: mid }, dir, dir, turn({ windowTokens: 131_072 }))).toBeNull();
  });
});

describe('shapePage', () => {
  it('saves a long page, points at the copy and quotes the matching passage', () => {
    const home = mkdtempSync(join(tmpdir(), 'reading-home-'));
    const text = `# Field notes\nURL: https://example.org/notes\n\n${report()}`;
    const r = shapePage(text, home, turn(), new Date(2026, 10, 15, 9, 5, 7));
    expect(r?.text).toContain('This page is long');
    expect(r?.text).toContain(
      'The whole page (https://example.org/notes) is saved at ~/.bobble/reading/page-1.md',
    );
    expect(r?.text).toContain('by Tomasz');
    const saved = readdirSync(readingDir(home));
    expect(saved).toEqual(['page-1.md']);
    expect(readFileSync(join(readingDir(home), saved[0] as string), 'utf8')).toBe(text);
  });
  it('reads the longer copy the fetch already saved', () => {
    const home = mkdtempSync(join(tmpdir(), 'reading-home-'));
    const full = join(home, 'full.md');
    writeFileSync(full, `# Field notes\nURL: https://example.org/notes\n\n${report()}`);
    const capped = `# Field notes\nURL: https://example.org/notes\n(content truncated)\nThe whole page is saved at ${full}.\n\n${report().slice(0, 9000)}`;
    const r = shapePage(capped, home, turn(), new Date());
    expect(r?.text).toContain('by Tomasz'); // past the cap: only in the saved copy
    expect(r?.text).toContain('is saved at ~/full.md'); // under home, shown with ~
  });
  it('answers a plain read of the saved copy with the text itself', () => {
    const home = mkdtempSync(join(tmpdir(), 'reading-home-'));
    const t = turn();
    const text = `# Field notes\nURL: https://example.org/notes\n\n${report()}`;
    shapePage(text, home, t, new Date());
    const again = shapeFileRead({ path: '~/.bobble/reading/page-1.md' }, home, home, t);
    expect(again?.kind).toBe('page');
    expect(again?.text.startsWith('# Field notes')).toBe(true);
  });
  it('leaves a page that fits', () => {
    const home = mkdtempSync(join(tmpdir(), 'reading-home-'));
    expect(
      shapePage('# Short\nURL: https://e.org\n\nA little text.', home, turn(), new Date()),
    ).toBeNull();
  });
});

describe('saved page names', () => {
  it('counts up from the highest page there, short enough to copy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'reading-pages-'));
    expect(nextPagePath(dir)).toBe(join(dir, 'page-1.md'));
    writeFileSync(join(dir, 'page-1.md'), 'a');
    writeFileSync(join(dir, 'page-9.md'), 'b');
    writeFileSync(join(dir, 'notes.md'), 'c');
    expect(nextPagePath(dir)).toBe(join(dir, 'page-10.md'));
  });
  it('shows a path under home with ~ and reads ~ back', () => {
    expect(tildePath('/Users/a/.bobble/reading/page-2.md', '/Users/a')).toBe(
      '~/.bobble/reading/page-2.md',
    );
    expect(tildePath('/tmp/x.md', '/Users/a')).toBe('/tmp/x.md');
    expect(untildePath('~/.bobble/reading/page-2.md', '/Users/a')).toBe(
      '/Users/a/.bobble/reading/page-2.md',
    );
  });
  it('reads a copy the fetch saved under ~', () => {
    const home = mkdtempSync(join(tmpdir(), 'reading-home-'));
    mkdirSync(readingDir(home), { recursive: true });
    writeFileSync(
      join(readingDir(home), 'page-4.md'),
      `# Field notes\nURL: https://example.org/notes\n\n${report()}`,
    );
    const capped = `# Field notes\nURL: https://example.org/notes\n(content truncated)\nThe whole page is saved at ~/.bobble/reading/page-4.md.\n\n${report().slice(0, 9000)}`;
    const r = shapePage(capped, home, turn(), new Date());
    expect(r?.text).toContain('by Tomasz');
    expect(r?.text).toContain('is saved at ~/.bobble/reading/page-4.md');
  });
});

describe('the small parts', () => {
  it('reads a page head', () => {
    expect(
      pageHead(
        '# T\nURL: https://a.b/c\n(content truncated)\nThe whole page is saved at /h/.bobble/reading/x.md.\n\nbody',
      ),
    ).toEqual({
      title: 'T',
      url: 'https://a.b/c',
      savedPath: '/h/.bobble/reading/x.md',
    });
  });
  it('knows the CLI lines that read a page', () => {
    expect(cliPageCommand('web fetch https://example.org/a')).toEqual({
      url: 'https://example.org/a',
    });
    expect(cliPageCommand('web fetch --url "https://example.org/a"')).toEqual({
      url: 'https://example.org/a',
    });
    expect(cliPageCommand('browser read')).toEqual({});
    // By its full path, as the 4B ran it after \`which web\`.
    expect(
      cliPageCommand('/var/folders/4h/x/T/pi-toolcli-519d/web fetch http://reading-test.localhost:5/a.html'),
    ).toEqual({ url: 'http://reading-test.localhost:5/a.html' });
    expect(cliPageCommand('/tmp/pi-toolcli-1/browser read')).toEqual({});
    // Kept in a file by the model: not a page read here.
    expect(cliPageCommand('web fetch https://example.org/a > /tmp/a.md 2>&1')).toBeNull();
    expect(cliPageCommand('web fetch https://example.org/a 2>&1')).toEqual({ url: 'https://example.org/a' });
    expect(cliPageCommand('web search "heron"')).toBeNull();
    expect(cliPageCommand('cat notes.md')).toBeNull();
  });
  it('is on unless switched off', () => {
    expect(readingLayerOn({})).toBe(true);
    expect(readingLayerOn({ BOBBLE_READING_LAYER: '0' })).toBe(false);
  });
});
