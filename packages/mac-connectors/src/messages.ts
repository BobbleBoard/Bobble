/**
 * Messages — `apple messages chats | recent | search | send`.
 *
 *  - **Reading** queries `~/Library/Messages/chat.db` directly through the
 *    `sqlite3` CLI, read-only. That database is TCC-protected: without **Full
 *    Disk Access** it cannot be opened, and the tool says so in words (the user
 *    turns FDA on in System Settings; macOS never asks). Messages has no
 *    AppleScript for history, so there is no other way in.
 *  - **Names**: chat.db knows 1:1 chats by number or email only; the
 *    {@link AddressBook} puts contact names on them, and turns a typed name
 *    into handles for `--with` and `--to`.
 *  - **Text**: on macOS 13+ many rows keep their words only in
 *    `attributedBody`; ./typedstream.ts reads it by its declared length.
 *  - **Sending** goes through AppleScript (`osascript`), and only ever after the
 *    user's yes (tool-bus confirmOutward, in index.ts). The recipient must
 *    resolve to exactly ONE handle — a name with two numbers, or two people
 *    called Sam, comes back as the choices and nothing is sent.
 *
 * Query shapes (unread = `is_read = 0 AND is_from_me = 0`; groups by
 * `chat.style = 43`; tapbacks dropped by `associated_message_type` 2000–3006)
 * are adapted from wolfies-imessage-gateway (MIT, github.com/wolfiesch/
 * wolfies-imessage-gateway). None of its code runs here.
 *
 * chat.db changes shape between macOS releases, so the `message` table's
 * columns are probed once; an optional one that is missing is left out of the
 * query, and a required one that is missing is said in words.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AddressBook } from './address-book.js';
import { handleKey, looksLikeHandle } from './address-book.js';
import { spawnCapture } from './exec.js';
import {
  boundLimit,
  macOnlyError,
  type OsascriptRunner,
  parseRecords,
  type RunOsascriptOptions,
  runOsascript,
} from './osascript.js';
import { attributedBodyText } from './typedstream.js';

export const MESSAGES_DEFAULT_LIMIT = 30;
export const MESSAGES_MAX_LIMIT = 200;
export const CHATS_DEFAULT_LIMIT = 20;
export const CHATS_MAX_LIMIT = 100;
export const MESSAGES_TIMEOUT_MS = 15_000;
export const MESSAGES_MAX_OUTPUT_BYTES = 4_000_000;

/** Default path to the Messages SQLite database. */
export function defaultChatDbPath(): string {
  return join(homedir(), 'Library', 'Messages', 'chat.db');
}

export interface SqliteRunOptions {
  readonly timeoutMs: number;
  readonly maxOutputBytes: number;
  readonly signal?: AbortSignal;
}

export interface SqliteProcessResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly truncated: boolean;
}

/** Injectable read-only SQLite seam so unit tests never touch the real chat.db. */
export interface SqliteRunner {
  query(dbPath: string, sql: string, opts: SqliteRunOptions): Promise<SqliteProcessResult>;
}

/** A {@link SqliteRunner} backed by the `sqlite3` CLI, opened read-only. */
export function systemSqliteRunner(): SqliteRunner {
  return {
    async query(dbPath, sql, opts) {
      const r = await spawnCapture(
        'sqlite3',
        ['-readonly', '-json', '-cmd', '.timeout 3000', dbPath, sql],
        { timeoutMs: opts.timeoutMs, maxOutputBytes: opts.maxOutputBytes, signal: opts.signal },
      );
      return {
        stdout: r.stdout,
        stderr: r.stderr,
        exitCode: r.exitCode,
        timedOut: r.timedOut,
        truncated: r.stdoutTruncated,
      };
    },
  };
}

/** Escape a value for safe embedding in a single-quoted SQL string literal. */
export function escapeSqlString(value: string): string {
  return value.replace(/'/g, "''");
}

/** Escape a value for a LIKE pattern with `ESCAPE '\'` (then for the literal). */
export function escapeLike(value: string): string {
  return escapeSqlString(value.replace(/[\\%_]/g, (c) => `\\${c}`));
}

/** The message shown when chat.db cannot be opened (almost always missing FDA). */
export function fullDiskAccessError(dbPath: string): string {
  return (
    `Messages could not open its database (${dbPath}). This almost always means Full Disk ` +
    'Access is not granted to Bobble. The user turns it on under System Settings › Privacy & ' +
    'Security › Full Disk Access (macOS never asks for it), then quits and reopens Bobble. ' +
    '(If Messages has never been set up on this Mac, the database will not exist.)'
  );
}

/** Detect the sqlite "cannot open / not authorized" failure that signals missing FDA. */
export function isAccessError(result: SqliteProcessResult): boolean {
  if (result.exitCode === 0) return false;
  return /unable to open|not authorized|authorization denied|operation not permitted|disk i\/o|permission denied|no such file/i.test(
    result.stderr,
  );
}

// ── the message table's shape ───────────────────────────────────────────────

/** Columns every query needs; without them the database is not one we can read. */
export const REQUIRED_MESSAGE_COLUMNS = ['ROWID', 'text', 'date', 'handle_id', 'is_from_me'];
/** Columns used when present. */
export const OPTIONAL_MESSAGE_COLUMNS = [
  'attributedBody',
  'associated_message_type',
  'is_read',
  'cache_has_attachments',
] as const;
export type OptionalColumn = (typeof OPTIONAL_MESSAGE_COLUMNS)[number];

export interface MessageShape {
  readonly has: ReadonlySet<OptionalColumn>;
}

export const FULL_SHAPE: MessageShape = { has: new Set(OPTIONAL_MESSAGE_COLUMNS) };

export const PROBE_SQL = "SELECT name FROM pragma_table_info('message');";

/** Read the probe's rows into a shape, or the sentence for what is missing. */
export function shapeFromProbe(stdout: string): MessageShape | { error: string } {
  let rows: { name?: string }[];
  try {
    rows = JSON.parse(stdout.trim() || '[]') as { name?: string }[];
  } catch {
    return { error: 'Messages: the database answered in a shape this version cannot read.' };
  }
  const names = new Set(rows.map((r) => r.name ?? ''));
  // ROWID is implicit and never listed by table_info.
  const missing = REQUIRED_MESSAGE_COLUMNS.filter((c) => c !== 'ROWID' && !names.has(c));
  if (missing.length > 0) {
    return {
      error:
        `Messages: this Mac's Messages database has no ${missing.join(', ')} column — a macOS ` +
        'version Bobble does not know how to read yet.',
    };
  }
  return { has: new Set(OPTIONAL_MESSAGE_COLUMNS.filter((c) => names.has(c))) };
}

// ── queries ─────────────────────────────────────────────────────────────────

/** What narrows a message query. Handles are already resolved (see resolveWho). */
export interface MessageFilter {
  /** Handles (phones/emails) whose messages to include — a 1:1 or anyone in a group. */
  readonly handles?: readonly string[];
  /** Chat identifiers / group names to include. */
  readonly chats?: readonly string[];
  readonly unread?: boolean;
  readonly days?: number;
  /** Text to find (case-insensitive in `text`, byte-exact in `attributedBody`). */
  readonly text?: string;
  readonly limit?: number;
}

function handleClause(handles: readonly string[]): string {
  const parts = handles.map((h) => {
    const key = handleKey(h);
    if (key.includes('@')) return `lower(h.id) = '${escapeSqlString(key)}'`;
    return `h.id LIKE '%${escapeLike(key)}' ESCAPE '\\'`;
  });
  return parts.length === 0 ? '0' : `(${parts.join(' OR ')})`;
}

/** The variants of a word a byte-exact blob search tries. */
function caseVariants(text: string): string[] {
  const lower = text.toLowerCase();
  const title = lower.charAt(0).toUpperCase() + lower.slice(1);
  return [...new Set([text, lower, title])];
}

/** The read-only SELECT for messages, newest first. Pure. */
export function buildMessagesQuery(
  filter: MessageFilter,
  shape: MessageShape = FULL_SHAPE,
): string {
  const limit = boundLimit(filter.limit, MESSAGES_DEFAULT_LIMIT, MESSAGES_MAX_LIMIT);
  const where: string[] = [];
  if (shape.has.has('associated_message_type')) {
    // Tapbacks ("Loved", "Laughed at") are reactions, not messages.
    where.push('COALESCE(m.associated_message_type, 0) NOT BETWEEN 2000 AND 3006');
  }
  if (filter.unread === true && shape.has.has('is_read')) {
    where.push('m.is_read = 0 AND m.is_from_me = 0');
  }
  if (filter.days !== undefined && Number.isFinite(filter.days) && filter.days > 0) {
    const secs = Math.round(filter.days * 86_400);
    where.push(`m.date >= (strftime('%s','now') - 978307200 - ${secs}) * 1000000000`);
  }
  const who: string[] = [];
  if (filter.handles !== undefined && filter.handles.length > 0) {
    who.push(handleClause(filter.handles));
  }
  for (const chat of filter.chats ?? []) {
    const c = escapeLike(chat);
    who.push(
      `(c.display_name LIKE '%${c}%' ESCAPE '\\' OR c.chat_identifier LIKE '%${c}%' ESCAPE '\\' OR c.guid = '${escapeSqlString(chat)}')`,
    );
  }
  if (who.length > 0) where.push(`(${who.join(' OR ')})`);
  const text = filter.text?.trim();
  if (text !== undefined && text !== '') {
    const inText = `m.text LIKE '%${escapeLike(text)}%' ESCAPE '\\'`;
    const inBody = shape.has.has('attributedBody')
      ? caseVariants(text).map(
          (v) => ` OR instr(m.attributedBody, CAST('${escapeSqlString(v)}' AS BLOB)) > 0`,
        )
      : [];
    where.push(`(${inText}${inBody.join('')})`);
  }
  const cols = [
    'm.ROWID AS id',
    "datetime(m.date/1000000000 + 978307200, 'unixepoch', 'localtime') AS date",
    'm.is_from_me AS is_from_me',
    "COALESCE(h.id, '') AS handle",
    "COALESCE(c.chat_identifier, '') AS chat_id",
    "COALESCE(c.guid, '') AS chat_guid",
    "COALESCE(c.display_name, '') AS chat_name",
    'COALESCE(c.style, 0) AS chat_style',
    "COALESCE(m.text, '') AS text",
    shape.has.has('attributedBody') ? 'hex(m.attributedBody) AS body_hex' : "'' AS body_hex",
    shape.has.has('cache_has_attachments')
      ? 'COALESCE(m.cache_has_attachments, 0) AS has_attachment'
      : '0 AS has_attachment',
    shape.has.has('is_read') ? 'COALESCE(m.is_read, 1) AS is_read' : '1 AS is_read',
  ];
  return (
    `SELECT ${cols.join(', ')} ` +
    'FROM message m ' +
    'LEFT JOIN handle h ON m.handle_id = h.ROWID ' +
    'LEFT JOIN chat_message_join cmj ON cmj.message_id = m.ROWID ' +
    'LEFT JOIN chat c ON c.ROWID = cmj.chat_id ' +
    (where.length > 0 ? `WHERE ${where.join(' AND ')} ` : '') +
    `ORDER BY m.date DESC LIMIT ${limit};`
  );
}

/** The read-only SELECT for conversations, most recent first. Pure. */
export function buildChatsQuery(
  limitIn: number | undefined,
  shape: MessageShape = FULL_SHAPE,
): string {
  const limit = boundLimit(limitIn, CHATS_DEFAULT_LIMIT, CHATS_MAX_LIMIT);
  const unread = shape.has.has('is_read')
    ? '(SELECT COUNT(*) FROM chat_message_join j2 JOIN message m2 ON m2.ROWID = j2.message_id ' +
      'WHERE j2.chat_id = c.ROWID AND m2.is_read = 0 AND m2.is_from_me = 0' +
      (shape.has.has('associated_message_type')
        ? ' AND COALESCE(m2.associated_message_type, 0) NOT BETWEEN 2000 AND 3006'
        : '') +
      ')'
    : '0';
  return (
    'SELECT c.ROWID AS rowid, ' +
    "COALESCE(c.chat_identifier, '') AS chat_id, " +
    "COALESCE(c.guid, '') AS chat_guid, " +
    "COALESCE(c.display_name, '') AS chat_name, " +
    'COALESCE(c.style, 0) AS chat_style, ' +
    "(SELECT group_concat(h2.id, ',') FROM chat_handle_join chj JOIN handle h2 ON h2.ROWID = chj.handle_id WHERE chj.chat_id = c.ROWID) AS members, " +
    "datetime(lm.date/1000000000 + 978307200, 'unixepoch', 'localtime') AS date, " +
    'lm.is_from_me AS is_from_me, ' +
    "COALESCE(lm.text, '') AS text, " +
    (shape.has.has('attributedBody')
      ? 'hex(lm.attributedBody) AS body_hex, '
      : "'' AS body_hex, ") +
    (shape.has.has('cache_has_attachments')
      ? 'COALESCE(lm.cache_has_attachments, 0) AS has_attachment, '
      : '0 AS has_attachment, ') +
    `${unread} AS unread ` +
    'FROM chat c ' +
    'JOIN (SELECT cmj.chat_id AS chat_id, MAX(m.date) AS last_date FROM chat_message_join cmj ' +
    'JOIN message m ON m.ROWID = cmj.message_id ' +
    // The last MESSAGE — a tapback is a reaction to one, not a message.
    (shape.has.has('associated_message_type')
      ? 'WHERE COALESCE(m.associated_message_type, 0) NOT BETWEEN 2000 AND 3006 '
      : '') +
    'GROUP BY cmj.chat_id) last ON last.chat_id = c.ROWID ' +
    'JOIN chat_message_join lj ON lj.chat_id = c.ROWID ' +
    'JOIN message lm ON lm.ROWID = lj.message_id AND lm.date = last.last_date ' +
    'GROUP BY c.ROWID ' +
    `ORDER BY last.last_date DESC LIMIT ${limit};`
  );
}

// ── rows → messages ─────────────────────────────────────────────────────────

export interface Message {
  readonly id: number;
  /** Local `YYYY-MM-DD HH:MM:SS`. */
  readonly date: string;
  /** "me", the contact name, or the handle when Contacts has no name for it. */
  readonly sender: string;
  /** The sender's handle ("" for me). */
  readonly handle: string;
  readonly text: string;
  /** The group's name, the other person's name, or their handle. */
  readonly chat: string;
  readonly isGroup: boolean;
  readonly isFromMe: boolean;
  readonly unread: boolean;
}

export interface MessageRow {
  readonly id?: number;
  readonly date?: string;
  readonly is_from_me?: number;
  readonly handle?: string;
  readonly chat_id?: string;
  readonly chat_guid?: string;
  readonly chat_name?: string;
  readonly chat_style?: number;
  readonly text?: string;
  readonly body_hex?: string | null;
  readonly has_attachment?: number;
  readonly is_read?: number;
}

/** The words of one row: `text`, else the decoded `attributedBody`, else a marker. */
export function rowText(row: Pick<MessageRow, 'text' | 'body_hex' | 'has_attachment'>): string {
  const plain = typeof row.text === 'string' ? row.text.trim() : '';
  if (plain !== '') return plain;
  const decoded = attributedBodyText(row.body_hex ?? null);
  if (decoded !== null) return decoded;
  return row.has_attachment === 1 ? '[attachment]' : '[no text content]';
}

export function parseRows<T>(stdout: string): T[] {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) return [];
  try {
    const rows = JSON.parse(trimmed) as unknown;
    return Array.isArray(rows) ? (rows as T[]) : [];
  } catch {
    return [];
  }
}

/** Rows → messages, with names from `names` (handle → contact name). Pure. */
export function messagesFromRows(
  rows: readonly MessageRow[],
  names: ReadonlyMap<string, string> = new Map(),
): Message[] {
  const seen = new Set<number>();
  const out: Message[] = [];
  for (const r of rows) {
    const id = r.id ?? -1;
    // A message in two chats (rare: a merged conversation) is one message.
    if (id >= 0 && seen.has(id)) continue;
    seen.add(id);
    const handle = r.handle ?? '';
    const isGroup = r.chat_style === 43;
    const who = r.is_from_me === 1 ? 'me' : (names.get(handle) ?? (handle || 'unknown'));
    const chatHandle = r.chat_id ?? '';
    const chat = isGroup
      ? r.chat_name || 'a group'
      : (names.get(chatHandle) ?? names.get(handle) ?? (chatHandle || handle || 'unknown'));
    out.push({
      id,
      date: r.date ?? '',
      sender: who,
      handle: r.is_from_me === 1 ? '' : handle,
      text: rowText(r),
      chat,
      isGroup,
      isFromMe: r.is_from_me === 1,
      unread: r.is_read === 0 && r.is_from_me !== 1,
    });
  }
  return out;
}

export interface Chat {
  /** What `--chat` takes for a group send: the conversation's id. */
  readonly id: string;
  readonly name: string;
  readonly isGroup: boolean;
  /** The other people's handles. */
  readonly members: readonly string[];
  readonly lastDate: string;
  readonly lastText: string;
  readonly lastFromMe: boolean;
  readonly unread: number;
}

export interface ChatRow {
  readonly chat_id?: string;
  readonly chat_guid?: string;
  readonly chat_name?: string;
  readonly chat_style?: number;
  readonly members?: string | null;
  readonly date?: string;
  readonly is_from_me?: number;
  readonly text?: string;
  readonly body_hex?: string | null;
  readonly has_attachment?: number;
  readonly unread?: number;
}

/** Rows → conversations, named from Contacts where possible. Pure. */
export function chatsFromRows(
  rows: readonly ChatRow[],
  names: ReadonlyMap<string, string> = new Map(),
): Chat[] {
  return rows.map((r) => {
    const members = (r.members ?? '')
      .split(',')
      .map((m) => m.trim())
      .filter((m) => m !== '');
    const isGroup = r.chat_style === 43;
    const named = members.map((m) => names.get(m) ?? m);
    const name = isGroup
      ? r.chat_name || named.join(', ') || 'a group'
      : (names.get(r.chat_id ?? '') ?? named[0] ?? (r.chat_id || 'unknown'));
    return {
      id: (isGroup ? r.chat_guid : r.chat_id) || r.chat_id || '',
      name,
      isGroup,
      members,
      lastDate: r.date ?? '',
      lastText: rowText(r),
      lastFromMe: r.is_from_me === 1,
      unread: r.unread ?? 0,
    };
  });
}

// ── running a read ──────────────────────────────────────────────────────────

export interface MessagesReadOptions extends RunOsascriptOptions {
  /** Override the chat.db path (test seam). */
  readonly dbPath?: string;
}

export interface QueryOutcome<T> {
  readonly rows: T[];
  readonly truncated: boolean;
  readonly needsFullDiskAccess?: boolean;
  readonly error?: string;
}

/**
 * The chat.db reader: probes the message table once, then runs queries built
 * for the shape it found. Every failure is a sentence, never a throw.
 */
export class ChatDb {
  private shape: MessageShape | null = null;

  constructor(
    private readonly runner: SqliteRunner,
    private readonly opts: MessagesReadOptions = {},
  ) {}

  get dbPath(): string {
    return this.opts.dbPath ?? defaultChatDbPath();
  }

  private async run(
    sql: string,
    label: string,
    signal?: AbortSignal,
  ): Promise<QueryOutcome<never> & { stdout?: string }> {
    const platform = this.opts.platform ?? process.platform;
    if (platform !== 'darwin') {
      return { rows: [], truncated: false, error: macOnlyError(label, platform) };
    }
    let result: SqliteProcessResult;
    try {
      result = await this.runner.query(this.dbPath, sql, {
        timeoutMs: this.opts.timeoutMs ?? MESSAGES_TIMEOUT_MS,
        maxOutputBytes: this.opts.maxOutputBytes ?? MESSAGES_MAX_OUTPUT_BYTES,
        ...(signal !== undefined ? { signal } : {}),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { rows: [], truncated: false, error: `${label} could not run sqlite3: ${message}` };
    }
    if (result.timedOut) {
      return {
        rows: [],
        truncated: result.truncated,
        error: `${label} timed out reading the Messages database (Messages may be holding it). Try again in a moment.`,
      };
    }
    if (isAccessError(result)) {
      return {
        rows: [],
        truncated: result.truncated,
        needsFullDiskAccess: true,
        error: fullDiskAccessError(this.dbPath),
      };
    }
    if (result.exitCode !== 0) {
      return {
        rows: [],
        truncated: result.truncated,
        error: `${label} could not read the Messages database: ${result.stderr.trim() || 'unknown sqlite error'}`,
      };
    }
    return { rows: [], truncated: result.truncated, stdout: result.stdout };
  }

  /** The message table's shape (probed once per session). */
  async probe(signal?: AbortSignal): Promise<MessageShape | QueryOutcome<never>> {
    if (this.shape !== null) return this.shape;
    const r = await this.run(PROBE_SQL, 'Messages', signal);
    if (r.error !== undefined) return r;
    const shape = shapeFromProbe(r.stdout ?? '');
    if ('error' in shape) return { rows: [], truncated: false, error: shape.error };
    this.shape = shape;
    return shape;
  }

  /** Run a query built for this database's shape. */
  async query<T>(
    build: (shape: MessageShape) => string,
    label: string,
    signal?: AbortSignal,
  ): Promise<QueryOutcome<T>> {
    const shape = await this.probe(signal);
    if ('rows' in shape) return shape;
    const r = await this.run(build(shape), label, signal);
    if (r.error !== undefined) return r;
    return { rows: parseRows<T>(r.stdout ?? ''), truncated: r.truncated };
  }
}

// ── who: a name, a number, an email, or a group ─────────────────────────────

export type WhoResolution =
  | { readonly kind: 'handles'; readonly handles: readonly string[]; readonly label: string }
  | { readonly kind: 'chat'; readonly chat: string }
  | { readonly kind: 'choices'; readonly text: string }
  | { readonly kind: 'none'; readonly text: string };

/**
 * What `--with WHO` means. A number or an email is used as it is; a name
 * resolves through Contacts to that person's handles (all of them — reading
 * is not sending). Several people → the choices, and nothing is read. No
 * contact → it is tried as a group name.
 */
export async function resolveWho(
  who: string,
  book: AddressBook,
  signal?: AbortSignal,
): Promise<WhoResolution> {
  const w = who.trim();
  if (looksLikeHandle(w)) return { kind: 'handles', handles: [w], label: w };
  let people: Awaited<ReturnType<AddressBook['lookup']>>;
  try {
    people = await book.lookup(w, signal);
  } catch {
    people = [];
  }
  if (people.length === 1) {
    const p = people[0] as (typeof people)[number];
    if (p.handles.length > 0) return { kind: 'handles', handles: p.handles, label: p.name };
  }
  if (people.length > 1) {
    const list = people
      .slice(0, 8)
      .map((p) => `${p.name} (${p.handles.join(', ') || 'no number'})`)
      .join('; ');
    return {
      kind: 'choices',
      text: `Several contacts match "${w}": ${list}. Ask the user which one, then run it again with the full name or the number.`,
    };
  }
  return { kind: 'chat', chat: w };
}

/**
 * The ONE handle a send goes to. Exactly one person with exactly one handle,
 * or a number/email as typed; anything else is the choices, and no send.
 */
export async function resolveRecipient(
  to: string,
  book: AddressBook,
  signal?: AbortSignal,
): Promise<
  | { readonly ok: true; readonly handle: string; readonly name?: string }
  | { readonly ok: false; readonly text: string }
> {
  const t = to.trim();
  if (t === '')
    return { ok: false, text: 'Not sent: say who it is for (--to a name, number or email).' };
  if (looksLikeHandle(t)) {
    let name: string | undefined;
    try {
      name = await book.nameFor(t, signal);
    } catch {
      name = undefined;
    }
    return name === undefined ? { ok: true, handle: t } : { ok: true, handle: t, name };
  }
  let people: Awaited<ReturnType<AddressBook['lookup']>>;
  try {
    people = await book.lookup(t, signal);
  } catch (err) {
    return {
      ok: false,
      text: `Not sent: Contacts could not be searched for "${t}" (${err instanceof Error ? err.message : String(err)}). Send to a number or email instead.`,
    };
  }
  if (people.length === 0) {
    return {
      ok: false,
      text: `Not sent: no contact matches "${t}". Ask the user for the number or email.`,
    };
  }
  if (people.length > 1) {
    const list = people
      .slice(0, 8)
      .map((p) => `${p.name} (${p.handles.join(', ') || 'no number'})`)
      .join('; ');
    return {
      ok: false,
      text: `Not sent: several contacts match "${t}": ${list}. Ask the user which one, then send to that number or email.`,
    };
  }
  const p = people[0] as (typeof people)[number];
  if (p.handles.length === 0) {
    return { ok: false, text: `Not sent: ${p.name} has no number or email in Contacts.` };
  }
  if (p.handles.length > 1) {
    return {
      ok: false,
      text: `Not sent: ${p.name} has more than one: ${p.handles.join(', ')}. Ask the user which, then send to that one.`,
    };
  }
  return { ok: true, handle: p.handles[0] as string, name: p.name };
}

// ── send (write, AppleScript) ───────────────────────────────────────────────

export interface MessagesSendParams {
  /** A resolved handle (phone/email) — or, with `toChat`, a conversation id. */
  readonly to: string;
  readonly text: string;
  /** `to` is a group conversation's id (from `apple messages chats`). */
  readonly toChat?: boolean;
}

/** The `on run argv` body for a send to one person. argv: [handle, text]. */
export function sendBody(): string[] {
  return [
    'tell application "Messages"',
    'set targetService to 1st service whose service type = iMessage',
    'set targetBuddy to buddy (item 1 of argv) of targetService',
    'send (item 2 of argv) to targetBuddy',
    'end tell',
    'return "OK"',
  ];
}

/** The `on run argv` body for a send to a group conversation. argv: [chat id, text]. */
export function sendToChatBody(): string[] {
  return [
    'tell application "Messages"',
    'send (item 2 of argv) to chat id (item 1 of argv)',
    'end tell',
    'return "OK"',
  ];
}

export interface MessagesSendOutcome {
  readonly sent: boolean;
  readonly error?: string;
}

export async function runMessagesSend(
  runner: OsascriptRunner,
  params: MessagesSendParams,
  opts: RunOsascriptOptions = {},
): Promise<MessagesSendOutcome> {
  if (params.to.trim().length === 0) {
    return {
      sent: false,
      error: 'Not sent: a recipient (a number, an email or a chat) is required.',
    };
  }
  if (params.text.length === 0) {
    return { sent: false, error: 'Not sent: the message has no text.' };
  }
  const outcome = await runOsascript(
    runner,
    params.toChat === true ? sendToChatBody() : sendBody(),
    [params.to.trim(), params.text],
    'apple messages send',
    { ...opts, timeoutMs: opts.timeoutMs ?? MESSAGES_TIMEOUT_MS },
  );
  if (outcome.error !== undefined) {
    // An SMS-only recipient cannot be reached over iMessage, and there is no
    // silent fallback to SMS: say what happened.
    const smsHint = /-1728|Can.t get buddy|Can’t get buddy|Invalid key/i.test(outcome.error)
      ? ' This number may not use iMessage; Bobble does not fall back to SMS.'
      : '';
    return { sent: false, error: `${outcome.error}${smsHint}` };
  }
  const rec = parseRecords(outcome.stdout)[0];
  const ok = (rec?.[0] ?? outcome.stdout.trim()) === 'OK' || outcome.stdout.includes('OK');
  return ok
    ? { sent: true }
    : { sent: false, error: 'apple messages send: the send did not confirm.' };
}
