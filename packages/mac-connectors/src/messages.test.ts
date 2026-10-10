import { beforeAll, describe, expect, it } from 'vitest';
import { AddressBook } from './address-book.js';
import {
  buildChatsQuery,
  buildMessagesQuery,
  ChatDb,
  type ChatRow,
  chatsFromRows,
  escapeLike,
  escapeSqlString,
  isAccessError,
  type MessageRow,
  messagesFromRows,
  PROBE_SQL,
  resolveRecipient,
  resolveWho,
  runMessagesSend,
  type SqliteProcessResult,
  type SqliteRunner,
  sendBody,
  sendToChatBody,
  shapeFromProbe,
  systemSqliteRunner,
} from './messages.js';
import type { OsascriptProcessResult, OsascriptRunner } from './osascript.js';
import { addressBookSql, buildDb, chatDbSql, JO, RILEY, SAM } from './test-chatdb.js';

function fakeSqlite(
  over: Partial<SqliteProcessResult> = {},
  throwErr?: Error,
): { runner: SqliteRunner; calls: { dbPath: string; sql: string }[] } {
  const calls: { dbPath: string; sql: string }[] = [];
  const runner: SqliteRunner = {
    async query(dbPath, sql) {
      calls.push({ dbPath, sql });
      if (throwErr !== undefined) throw throwErr;
      return { stdout: '', stderr: '', exitCode: 0, timedOut: false, truncated: false, ...over };
    },
  };
  return { runner, calls };
}
function fakeOsa(over: Partial<OsascriptProcessResult> = {}): OsascriptRunner {
  return {
    async run() {
      return { stdout: '', stderr: '', exitCode: 0, timedOut: false, truncated: false, ...over };
    },
  };
}
/** An osascript that must never run (Contacts over AppleScript is the no-FDA path). */
const noOsa: OsascriptRunner = {
  async run() {
    throw new Error('osascript must not run in this test');
  },
};
const darwin = { platform: 'darwin' as const };

describe('escaping', () => {
  it('doubles single quotes to neutralise injection in a quoted literal', () => {
    expect(escapeSqlString("O'Brien")).toBe("O''Brien");
    expect(escapeSqlString("x' OR '1'='1")).toBe("x'' OR ''1''=''1");
  });
  it('escapes LIKE wildcards as well', () => {
    expect(escapeLike("50%_off's")).toBe("50\\%\\_off''s");
  });
});

describe('buildMessagesQuery', () => {
  it('drops tapbacks and clamps the limit', () => {
    const sql = buildMessagesQuery({ limit: 9999 });
    expect(sql).toContain('NOT BETWEEN 2000 AND 3006');
    expect(sql).toContain('LIMIT 200');
    expect(sql).toContain('ORDER BY m.date DESC');
    expect(sql).toContain('hex(m.attributedBody) AS body_hex');
  });
  it('matches a phone by its last ten digits and an email case-insensitively', () => {
    const sql = buildMessagesQuery({ handles: ['+1 (555) 555-0123', 'Jo.Park@Example.com'] });
    expect(sql).toContain("h.id LIKE '%5555550123' ESCAPE '\\'");
    expect(sql).toContain("lower(h.id) = 'jo.park@example.com'");
  });
  it('narrows to unread, to recent days, and to a group name (escaped)', () => {
    const sql = buildMessagesQuery({ unread: true, days: 2, chats: ["Mom's group"] });
    expect(sql).toContain('m.is_read = 0 AND m.is_from_me = 0');
    expect(sql).toContain('- 172800) * 1000000000');
    expect(sql).toContain("c.display_name LIKE '%Mom''s group%'");
  });
  it('searches text and, byte-exact, the attributedBody blob', () => {
    const sql = buildMessagesQuery({ text: 'Tent' });
    expect(sql).toContain("m.text LIKE '%Tent%'");
    expect(sql).toContain("instr(m.attributedBody, CAST('tent' AS BLOB))");
  });
  it('leaves out the columns an older chat.db does not have', () => {
    const sql = buildMessagesQuery({ unread: true, text: 'x' }, { has: new Set() });
    expect(sql).not.toContain('attributedBody');
    expect(sql).not.toContain('associated_message_type');
    expect(sql).not.toContain('is_read = 0');
    expect(sql).toContain("'' AS body_hex");
  });
});

describe('shapeFromProbe', () => {
  it('finds the optional columns', () => {
    const shape = shapeFromProbe(
      JSON.stringify(
        ['text', 'date', 'handle_id', 'is_from_me', 'attributedBody', 'is_read'].map((name) => ({
          name,
        })),
      ),
    );
    expect('has' in shape && [...shape.has].sort()).toEqual(['attributedBody', 'is_read']);
  });
  it('says in words when a required column is missing', () => {
    const shape = shapeFromProbe(JSON.stringify([{ name: 'date' }]));
    expect('error' in shape && shape.error).toMatch(/no text, handle_id, is_from_me column/);
  });
});

describe('rows → messages and chats', () => {
  it('names the sender and decodes nothing it does not need', () => {
    const rows: MessageRow[] = [
      {
        id: 1,
        date: 'd',
        is_from_me: 0,
        handle: SAM,
        chat_id: SAM,
        chat_style: 45,
        text: 'hi',
        is_read: 0,
      },
      { id: 1, date: 'd', is_from_me: 0, handle: SAM, chat_id: SAM, chat_style: 45, text: 'dup' },
      {
        id: 2,
        date: 'd',
        is_from_me: 1,
        handle: '',
        chat_id: SAM,
        chat_style: 45,
        text: '',
        has_attachment: 1,
      },
    ];
    const msgs = messagesFromRows(rows, new Map([[SAM, 'Sam Rivera']]));
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toMatchObject({
      sender: 'Sam Rivera',
      chat: 'Sam Rivera',
      unread: true,
      text: 'hi',
    });
    expect(msgs[1]).toMatchObject({ sender: 'me', text: '[attachment]', isFromMe: true });
  });
  it('a group is named by its title, or by its members', () => {
    const rows: ChatRow[] = [
      {
        chat_id: 'chat1',
        chat_guid: 'iMessage;+;chat1',
        chat_name: '',
        chat_style: 43,
        members: `${SAM},${JO}`,
        text: 'x',
      },
    ];
    const [chat] = chatsFromRows(rows, new Map([[SAM, 'Sam Rivera']]));
    expect(chat).toMatchObject({
      name: `Sam Rivera, ${JO}`,
      isGroup: true,
      id: 'iMessage;+;chat1',
    });
  });
});

describe('ChatDb on a fake chat.db (real sqlite3, temp folder)', () => {
  let chatDb: string;
  let book: AddressBook;
  const sqlite = systemSqliteRunner();
  beforeAll(() => {
    chatDb = buildDb(chatDbSql(), 'chat.db');
    const ab = buildDb(addressBookSql(), 'AddressBook-v22.abcddb');
    book = new AddressBook({ sqlite, osascript: noOsa, dbPaths: () => [ab] });
  });

  const read = async (build: Parameters<ChatDb['query']>[0]) =>
    new ChatDb(sqlite, { ...darwin, dbPath: chatDb }).query<MessageRow>(build, 'test');

  it('probes the shape, decodes attributedBody, drops the tapback', async () => {
    const r = await read((shape) => buildMessagesQuery({ limit: 50 }, shape));
    expect(r.error).toBeUndefined();
    const msgs = messagesFromRows(r.rows);
    expect(msgs.map((m) => m.id)).not.toContain(4);
    const late = msgs.find((m) => m.id === 3);
    expect(late?.text).toBe('Running late \u{1F604} save me a seat');
    expect(late?.unread).toBe(true);
    expect(msgs.find((m) => m.id === 7)?.text).toBe('[attachment]');
  });

  it('--with a NAME resolves through Contacts to that person', async () => {
    const who = await resolveWho('Sam Rivera', book);
    expect(who).toMatchObject({ kind: 'handles', label: 'Sam Rivera' });
    if (who.kind !== 'handles') return;
    const r = await read((shape) => buildMessagesQuery({ handles: who.handles }, shape));
    const msgs = messagesFromRows(r.rows, await book.namesFor([SAM]));
    expect(msgs.length).toBeGreaterThan(0);
    expect(msgs.every((m) => m.handle === SAM || m.isFromMe)).toBe(true);
    expect(msgs.find((m) => !m.isFromMe)?.sender).toBe('Sam Rivera');
  });

  it('an ambiguous name returns the choices and reads nothing', async () => {
    const who = await resolveWho('Sam', book);
    expect(who.kind).toBe('choices');
    expect(who.kind === 'choices' && who.text).toMatch(
      /Sam Rivera .*Sam Ortiz|Sam Ortiz .*Sam Rivera/,
    );
  });

  it('a name with no contact is tried as a group', async () => {
    expect(await resolveWho('Weekend Trip', book)).toEqual({ kind: 'chat', chat: 'Weekend Trip' });
    const r = await read((shape) => buildMessagesQuery({ chats: ['Weekend Trip'] }, shape));
    expect(
      messagesFromRows(r.rows)
        .map((m) => m.id)
        .sort(),
    ).toEqual([5, 6, 7]);
  });

  it('--unread and --days narrow it', async () => {
    const unread = await read((shape) => buildMessagesQuery({ unread: true }, shape));
    expect(
      messagesFromRows(unread.rows)
        .map((m) => m.id)
        .sort(),
    ).toEqual([3, 5]);
    const recent = await read((shape) => buildMessagesQuery({ days: 1 }, shape));
    expect(messagesFromRows(recent.rows).map((m) => m.id)).not.toContain(1);
    expect(messagesFromRows(recent.rows).map((m) => m.id)).not.toContain(8);
  });

  it('search finds words in text and inside attributedBody (accents too)', async () => {
    const tent = await read((shape) => buildMessagesQuery({ text: 'tent' }, shape));
    expect(
      messagesFromRows(tent.rows)
        .map((m) => m.id)
        .sort(),
    ).toEqual([5, 6]);
    const cafe = await read((shape) => buildMessagesQuery({ text: 'café' }, shape));
    expect(messagesFromRows(cafe.rows).map((m) => m.id)).toEqual([6]);
  });

  it('chats: most recent first, names from Contacts, unread counts, group ids', async () => {
    const r = await new ChatDb(sqlite, { ...darwin, dbPath: chatDb }).query<ChatRow>(
      (shape) => buildChatsQuery(10, shape),
      'test',
    );
    const chats = chatsFromRows(r.rows, await book.namesFor([SAM, JO, RILEY]));
    expect(chats.map((c) => c.name)).toEqual(['Sam Rivera', 'Weekend Trip', RILEY]);
    expect(chats[0]).toMatchObject({
      unread: 1,
      lastText: 'Running late \u{1F604} save me a seat',
    });
    expect(chats[1]).toMatchObject({ isGroup: true, id: 'iMessage;+;chat900001', unread: 1 });
  });
});

describe('ChatDb failures are sentences', () => {
  it('gates off non-darwin without querying', async () => {
    const { runner, calls } = fakeSqlite();
    const r = await new ChatDb(runner, { platform: 'linux' }).query(
      () => 'x',
      'apple messages recent',
    );
    expect(r.error).toContain('macOS-only');
    expect(calls).toHaveLength(0);
  });
  it('a database that cannot be opened is Full Disk Access, said with where to turn it on', async () => {
    const { runner, calls } = fakeSqlite({
      exitCode: 1,
      stderr: 'Error: unable to open database file',
    });
    const r = await new ChatDb(runner, { ...darwin, dbPath: '/x/chat.db' }).query(() => 'x', 't');
    expect(r.needsFullDiskAccess).toBe(true);
    expect(r.error).toMatch(/Full Disk Access.*System Settings › Privacy & Security/);
    expect(calls[0]?.sql).toBe(PROBE_SQL);
  });
  it('never throws when sqlite3 cannot spawn', async () => {
    const { runner } = fakeSqlite({}, new Error('spawn sqlite3 ENOENT'));
    const r = await new ChatDb(runner, darwin).query(() => 'x', 'apple messages recent');
    expect(r.error).toContain('could not run sqlite3');
  });
  it('isAccessError reads the shapes sqlite uses', () => {
    const res = (stderr: string, exitCode = 1) => ({
      stdout: '',
      stderr,
      exitCode,
      timedOut: false,
      truncated: false,
    });
    expect(isAccessError(res('authorization denied'))).toBe(true);
    expect(isAccessError(res('', 0))).toBe(false);
  });
});

describe('resolveRecipient: exactly one handle, or no send', () => {
  let book: AddressBook;
  beforeAll(() => {
    const ab = buildDb(addressBookSql(), 'AddressBook-v22.abcddb');
    book = new AddressBook({ sqlite: systemSqliteRunner(), osascript: noOsa, dbPaths: () => [ab] });
  });
  it('a number is used as typed, and named when Contacts knows it', async () => {
    expect(await resolveRecipient('+15555550123', book)).toEqual({
      ok: true,
      handle: '+15555550123',
      name: 'Sam Rivera',
    });
    expect(await resolveRecipient('+15555550999', book)).toEqual({
      ok: true,
      handle: '+15555550999',
    });
  });
  it('one person with one handle resolves', async () => {
    expect(await resolveRecipient('jo park', book)).toEqual({
      ok: true,
      handle: 'Jo.Park@example.com',
      name: 'Jo Park',
    });
  });
  it('two people, two numbers, or nobody: the choices, never a guess', async () => {
    const two = await resolveRecipient('Sam', book);
    expect(two.ok).toBe(false);
    expect(!two.ok && two.text).toMatch(/several contacts match "Sam"/);
    const numbers = await resolveRecipient('Alex Kim', book);
    expect(!numbers.ok && numbers.text).toMatch(
      /more than one: \+1 555 555 0140, \+1 555 555 0141/,
    );
    const nobody = await resolveRecipient('Morgan', book);
    expect(!nobody.ok && nobody.text).toMatch(/no contact matches "Morgan"/);
  });
});

describe('send scripts', () => {
  it('a 1:1 send and a group send, values only in argv', () => {
    expect(sendBody().join('\n')).toContain('send (item 2 of argv) to targetBuddy');
    expect(sendToChatBody().join('\n')).toContain(
      'send (item 2 of argv) to chat id (item 1 of argv)',
    );
  });
  it('requires a recipient and text', async () => {
    expect((await runMessagesSend(fakeOsa(), { to: '', text: 'hi' }, darwin)).sent).toBe(false);
    expect((await runMessagesSend(fakeOsa(), { to: '+1555', text: '' }, darwin)).sent).toBe(false);
  });
  it('confirms a send when osascript returns OK', async () => {
    const outcome = await runMessagesSend(
      fakeOsa({ stdout: 'OK\n' }),
      { to: '+1555', text: 'hi' },
      darwin,
    );
    expect(outcome.sent).toBe(true);
  });
  it('a recipient iMessage cannot reach says so, with no silent SMS fallback', async () => {
    const outcome = await runMessagesSend(
      fakeOsa({
        exitCode: 1,
        stderr: 'execution error: Messages got an error: Can\'t get buddy id "+1555". (-1728)',
      }),
      { to: '+1555', text: 'hi' },
      darwin,
    );
    expect(outcome.error).toMatch(/does not fall back to SMS/);
  });
  it('gates off non-darwin', async () => {
    const outcome = await runMessagesSend(
      fakeOsa(),
      { to: '+1555', text: 'hi' },
      { platform: 'linux' },
    );
    expect(outcome.sent).toBe(false);
    expect(outcome.error).toContain('macOS-only');
  });
});
