/**
 * FAKE chat.db AND Contacts databases for the tests — built in a temp folder
 * with the real `sqlite3` CLI from SQL written here, never the user's own.
 *
 * The chat.db has the columns the reader uses (and only the shape macOS uses
 * for them): handles, a 1:1 chat and a group chat, a tapback that must be
 * dropped, unread rows, and messages whose words are only in `attributedBody`
 * (`X'…'` blobs from ./test-blobs.ts). Sample people and numbers are generic
 * (555 numbers, example.com addresses).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { typedstreamBlob } from './test-blobs.js';

/** Apple's epoch (2001-01-01) in unix seconds. */
const APPLE_EPOCH = 978_307_200;

/** chat.db's `date` (ns since 2001) for "this many hours ago". */
export function appleDate(hoursAgo: number, now = Date.now()): number {
  const unix = Math.floor(now / 1000) - hoursAgo * 3600;
  return (unix - APPLE_EPOCH) * 1_000_000_000;
}

const blob = (text: string) => `X'${typedstreamBlob(text).toString('hex').toUpperCase()}'`;
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

export const SAM = '+15555550123';
export const JO = 'jo.park@example.com';
export const RILEY = '+15555550188';

export function chatDbSql(now = Date.now()): string {
  const rows: string[] = [
    'CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT, service TEXT);',
    'CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, guid TEXT, chat_identifier TEXT, display_name TEXT, style INTEGER);',
    'CREATE TABLE message (ROWID INTEGER PRIMARY KEY, guid TEXT, text TEXT, attributedBody BLOB, date INTEGER, handle_id INTEGER, is_from_me INTEGER, is_read INTEGER, associated_message_type INTEGER, cache_has_attachments INTEGER);',
    'CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);',
    'CREATE TABLE chat_handle_join (chat_id INTEGER, handle_id INTEGER);',
    `INSERT INTO handle VALUES (1, ${q(SAM)}, 'iMessage'), (2, ${q(JO)}, 'iMessage'), (3, ${q(RILEY)}, 'SMS');`,
    `INSERT INTO chat VALUES (1, ${q(`iMessage;-;${SAM}`)}, ${q(SAM)}, '', 45), (2, 'iMessage;+;chat900001', 'chat900001', 'Weekend Trip', 43), (3, ${q(`SMS;-;${RILEY}`)}, ${q(RILEY)}, '', 45);`,
    'INSERT INTO chat_handle_join VALUES (1, 1), (2, 1), (2, 2), (3, 3);',
  ];
  const msgs: [
    number,
    string | null,
    string | null,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ][] = [
    // id, text, attributedBody, hoursAgo, handle, from_me, is_read, assoc, attach, chat
    [1, 'Are we still on for six?', null, 30, 1, 0, 1, 0, 0, 1],
    [2, 'Yes, see you there', null, 29, 0, 1, 1, 0, 0, 1],
    [3, null, blob('Running late \u{1F604} save me a seat'), 2, 1, 0, 0, 0, 0, 1],
    [4, null, null, 1.9, 1, 0, 1, 2000, 0, 1], // a tapback ("Loved"), never shown
    [5, 'Who is bringing the tent?', null, 5, 2, 0, 0, 0, 0, 2],
    [6, null, blob('I have the tent and the café coffee'), 4, 1, 0, 1, 0, 0, 2],
    [7, '', null, 3, 2, 0, 1, 0, 1, 2],
    [8, 'Your code is 123456', null, 240, 3, 0, 1, 0, 0, 3],
  ];
  for (const [id, text, body, hours, handle, fromMe, read, assoc, attach, chat] of msgs) {
    rows.push(
      `INSERT INTO message VALUES (${id}, 'm${id}', ${text === null ? 'NULL' : q(text)}, ${body ?? 'NULL'}, ${appleDate(hours, now)}, ${handle}, ${fromMe}, ${read}, ${assoc}, ${attach});`,
      `INSERT INTO chat_message_join VALUES (${chat}, ${id});`,
    );
  }
  return rows.join('\n');
}

export function addressBookSql(): string {
  return [
    'CREATE TABLE ZABCDRECORD (Z_PK INTEGER PRIMARY KEY, ZFIRSTNAME TEXT, ZLASTNAME TEXT, ZORGANIZATION TEXT);',
    'CREATE TABLE ZABCDPHONENUMBER (Z_PK INTEGER PRIMARY KEY, ZOWNER INTEGER, ZFULLNUMBER TEXT);',
    'CREATE TABLE ZABCDEMAILADDRESS (Z_PK INTEGER PRIMARY KEY, ZOWNER INTEGER, ZADDRESS TEXT);',
    "INSERT INTO ZABCDRECORD VALUES (1, 'Sam', 'Rivera', NULL), (2, 'Jo', 'Park', NULL), (3, 'Sam', 'Ortiz', NULL), (4, 'Alex', 'Kim', NULL);",
    // Sam Rivera's number written the way Contacts shows it: it must still match chat.db's.
    "INSERT INTO ZABCDPHONENUMBER VALUES (1, 1, '+1 (555) 555-0123'), (2, 3, '+1 555 555 0177'), (3, 4, '+1 555 555 0140'), (4, 4, '+1 555 555 0141');",
    "INSERT INTO ZABCDEMAILADDRESS VALUES (1, 2, 'Jo.Park@example.com');",
  ].join('\n');
}

/** Write a database from SQL with the real sqlite3; returns its path. */
export function buildDb(sql: string, name: string, dir?: string): string {
  const folder = dir ?? mkdtempSync(join(tmpdir(), 'pd-fake-db-'));
  const sqlFile = join(folder, `${name}.sql`);
  const dbFile = join(folder, name);
  writeFileSync(sqlFile, sql);
  execFileSync('sqlite3', [dbFile, `.read ${sqlFile}`]);
  return dbFile;
}
