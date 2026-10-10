import { describe, expect, it } from 'vitest';
import { AddressBook, handleKey, looksLikeHandle, peopleFromRows } from './address-book.js';
import type { SqliteRunner } from './messages.js';
import { FIELD_SEP, type OsascriptRunner, RECORD_SEP, SUBFIELD_SEP } from './osascript.js';

describe('handleKey / looksLikeHandle', () => {
  it('matches the same phone however it is written', () => {
    expect(handleKey('+1 (555) 555-0123')).toBe('5555550123');
    expect(handleKey('5555550123')).toBe('5555550123');
    expect(handleKey('+15555550123')).toBe('5555550123');
    expect(handleKey('Jo.Park@Example.com')).toBe('jo.park@example.com');
  });
  it('tells a number or an email from a name', () => {
    expect(looksLikeHandle('+1 555 555 0123')).toBe(true);
    expect(looksLikeHandle('jo@example.com')).toBe(true);
    expect(looksLikeHandle('Sam Rivera')).toBe(false);
    expect(looksLikeHandle('Room 101')).toBe(false);
  });
});

describe('peopleFromRows', () => {
  it('folds rows into people, merging one person across two account databases', () => {
    const people = peopleFromRows([
      [
        { id: 1, first: 'Sam', last: 'Rivera', handle: '+1 555 555 0123' },
        { id: 1, first: 'Sam', last: 'Rivera', handle: 'sam@example.com' },
        { id: 2, first: '', last: '', org: 'Acme Plumbing', handle: '+1 555 555 0150' },
        { id: 3, first: 'No', last: 'Handle', handle: null },
      ],
      [{ id: 9, first: 'Sam', last: 'Rivera', handle: '+15555550123' }],
    ]);
    expect(people).toEqual([
      { name: 'Sam Rivera', handles: ['+1 555 555 0123', 'sam@example.com'] },
      { name: 'Acme Plumbing', handles: ['+1 555 555 0150'] },
    ]);
  });
});

describe('AddressBook without Full Disk Access', () => {
  const deniedSqlite: SqliteRunner = {
    async query() {
      return {
        stdout: '',
        stderr: 'Error: unable to open database file',
        exitCode: 1,
        timedOut: false,
        truncated: false,
      };
    },
  };
  it('falls back to Contacts over AppleScript to resolve a name', async () => {
    const calls: string[][] = [];
    const osa: OsascriptRunner = {
      async run(_s, args) {
        calls.push([...args]);
        const row = [
          'Jo Park',
          'jo@example.com',
          `+1 555 555 0170${SUBFIELD_SEP}+1 555 555 0171`,
          '',
        ].join(FIELD_SEP);
        return {
          stdout: `${row}${RECORD_SEP}\n`,
          stderr: '',
          exitCode: 0,
          timedOut: false,
          truncated: false,
        };
      },
    };
    const book = new AddressBook({
      sqlite: deniedSqlite,
      osascript: osa,
      dbPaths: () => ['/nowhere/ab.abcddb'],
      osaOptions: { platform: 'darwin' },
    });
    expect(await book.lookup('jo')).toEqual([
      { name: 'Jo Park', handles: ['+1 555 555 0170', '+1 555 555 0171', 'jo@example.com'] },
    ]);
    expect(calls[0]?.[0]).toBe('jo');
    // No names for chat handles without the databases.
    expect(await book.nameFor('+15555550170')).toBeUndefined();
  });
});
