import { describe, expect, it } from 'vitest';
import {
  buildNotesSearchArgs,
  escapeNoteHtml,
  noteHtml,
  notesCreateBody,
  notesSearchBody,
  parseNotes,
  runNotesCreate,
  runNotesRead,
  runNotesSearch,
} from './notes.js';
import {
  FIELD_SEP,
  type OsascriptProcessResult,
  type OsascriptRunner,
  RECORD_SEP,
} from './osascript.js';

function fakeOsa(over: Partial<OsascriptProcessResult> = {}) {
  const calls: { script: string; args: string[] }[] = [];
  const runner: OsascriptRunner = {
    async run(script, args) {
      calls.push({ script: script.join('\n'), args: [...args] });
      return { stdout: '', stderr: '', exitCode: 0, timedOut: false, truncated: false, ...over };
    },
  };
  return { runner, calls };
}
const darwin = { platform: 'darwin' as const };
const rec = (...f: string[]) => `${f.join(FIELD_SEP)}${RECORD_SEP}`;

describe('apple notes search', () => {
  it('matches title or text, in a folder, values only in argv', async () => {
    const stdout =
      rec('x-coredata://A/ICNote/p1', 'Packing list', 'Notes', '2026-10-01 09:00:00', '0') +
      rec('x-coredata://A/ICNote/p2', 'Bank', 'Private', '2026-09-01 09:00:00', '1') +
      '\n';
    const { runner, calls } = fakeOsa({ stdout });
    const out = await runNotesSearch(
      runner,
      { query: 'tent "quoted"', folder: 'Trips', limit: 5 },
      darwin,
    );
    expect(calls[0]?.args).toEqual(['tent "quoted"', 'Trips', '5']);
    expect(calls[0]?.script).not.toContain('tent');
    expect(calls[0]?.script).toContain('whose name contains q or plaintext contains q');
    expect(out.notes).toEqual([
      {
        id: 'x-coredata://A/ICNote/p1',
        title: 'Packing list',
        folder: 'Notes',
        modified: '2026-10-01 09:00:00',
        locked: false,
      },
      {
        id: 'x-coredata://A/ICNote/p2',
        title: 'Bank',
        folder: 'Private',
        modified: '2026-09-01 09:00:00',
        locked: true,
      },
    ]);
  });
  it('clamps the limit and lists everything with no query', () => {
    expect(buildNotesSearchArgs({ limit: 9999 })).toEqual(['', '', '100']);
    expect(notesSearchBody().join('\n')).toContain('set theNotes to notes of scope');
  });
  it('a missing Automation consent is said with where to grant it', async () => {
    const { runner } = fakeOsa({
      exitCode: 1,
      stderr: 'Not authorized to send Apple events to Notes. (-1743)',
    });
    const out = await runNotesSearch(runner, {}, darwin);
    expect(out.error).toMatch(/Privacy & Security › Automation/);
  });
  it('parses an empty answer as no notes', () => {
    expect(parseNotes('\n')).toEqual([]);
  });
});

describe('apple notes read', () => {
  it('reads an open note', async () => {
    const stdout = ['Packing list', 'Notes', '2026-10-01 09:00:00', 'OPEN', 'Tent\nStove'].join(
      FIELD_SEP,
    );
    const { runner } = fakeOsa({ stdout: `${stdout}\n` });
    const out = await runNotesRead(runner, { id: 'x-coredata://A/ICNote/p1' }, darwin);
    expect(out.note).toEqual({
      title: 'Packing list',
      folder: 'Notes',
      modified: '2026-10-01 09:00:00',
      text: 'Tent\nStove',
      truncated: false,
    });
  });
  it('never reads a locked note, and says so', async () => {
    const stdout = ['Bank', 'Private', '2026-09-01 09:00:00', 'LOCKED', ''].join(FIELD_SEP);
    const { runner } = fakeOsa({ stdout });
    const out = await runNotesRead(runner, { id: 'x' }, darwin);
    expect(out.locked).toBe(true);
    expect(out.note).toBeUndefined();
    expect(out.error).toMatch(/"Bank" is locked/);
  });
  it('needs an id', async () => {
    const { runner, calls } = fakeOsa();
    expect((await runNotesRead(runner, { id: ' ' }, darwin)).error).toMatch(/note id/);
    expect(calls).toHaveLength(0);
  });
});

describe('apple notes create', () => {
  it('escapes the text into HTML, title first', () => {
    expect(escapeNoteHtml('<b>&</b>')).toBe('&lt;b&gt;&amp;&lt;/b&gt;');
    expect(noteHtml('Plan <A>', 'one\n\ntwo')).toBe(
      '<div><h1>Plan &lt;A&gt;</h1></div><div>one</div><div><br></div><div>two</div>',
    );
  });
  it('makes the note with the HTML in argv and returns its id', async () => {
    const { runner, calls } = fakeOsa({ stdout: 'x-coredata://A/ICNote/p9\n' });
    const out = await runNotesCreate(
      runner,
      { title: 'Ideas', body: 'first', folder: 'Work' },
      darwin,
    );
    expect(out).toEqual({ created: true, id: 'x-coredata://A/ICNote/p9' });
    expect(calls[0]?.args).toEqual(['<div><h1>Ideas</h1></div><div>first</div>', 'Work']);
    expect(notesCreateBody().join('\n')).toContain(
      'make new note at (first folder whose name is folderName)',
    );
  });
  it('needs a title', async () => {
    const { runner, calls } = fakeOsa();
    expect((await runNotesCreate(runner, { title: '' }, darwin)).created).toBe(false);
    expect(calls).toHaveLength(0);
  });
});
