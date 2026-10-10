/**
 * NAMES FOR THE NUMBERS IN chat.db, AND HANDLES FOR A NAME.
 *
 * chat.db knows a 1:1 conversation only by its handle — "+15555550123" or an
 * email — so before this "messages from Sam" matched only a GROUP called Sam,
 * and every 1:1 chat read as a bare number. Two ways to put names on them:
 *
 *  - With Full Disk Access (which reading chat.db already needs), the Contacts
 *    databases themselves, read-only through `sqlite3`:
 *    `~/Library/Application Support/AddressBook/Sources/<id>/AddressBook-v22.abcddb`
 *    (one per account) plus the top-level one. Records, phone numbers, emails.
 *  - Without it, Contacts.app over AppleScript (`contacts_search`), which needs
 *    only the Automation consent — enough to resolve a NAME to its handles for
 *    a send, though not to name every number in a chat list.
 *
 * Nothing is copied to disk: the table lives in memory for the session (a few
 * minutes), and is rebuilt on the next look after that. A copy of the address
 * book on disk would be a privacy cost the feature does not need.
 *
 * Phones are compared by their last ten digits (or all of them when shorter),
 * which matches "+1 (555) 555-0123", "5555550123" and "+15555550123" to each
 * other; emails case-insensitively.
 */
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runContactsSearch } from './contacts.js';
import type { SqliteRunner } from './messages.js';
import type { OsascriptRunner, RunOsascriptOptions } from './osascript.js';

export interface Person {
  readonly name: string;
  /** Every phone and email this person has, as stored. */
  readonly handles: readonly string[];
}

/** The comparison key for a handle: last ten digits of a phone, a lowercased email. */
export function handleKey(handle: string): string {
  const h = handle.trim();
  if (h.includes('@')) return h.toLowerCase();
  const digits = h.replace(/\D/g, '');
  if (digits === '') return h.toLowerCase();
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/** Does this look like something Messages can send to as it is (a number or an email)? */
export function looksLikeHandle(text: string): boolean {
  const t = text.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return true;
  const digits = t.replace(/[\s()+.-]/g, '');
  return /^\d{5,15}$/.test(digits);
}

/** The Contacts databases on this Mac (none when the folder cannot be read). */
export function defaultAddressBookPaths(home: string = homedir()): string[] {
  const root = join(home, 'Library', 'Application Support', 'AddressBook');
  const out: string[] = [join(root, 'AddressBook-v22.abcddb')];
  try {
    for (const entry of readdirSync(join(root, 'Sources'))) {
      out.push(join(root, 'Sources', entry, 'AddressBook-v22.abcddb'));
    }
  } catch {
    // No Sources folder, or no Full Disk Access to list it: the top one only.
  }
  return out;
}

/** One row per phone or email, with the record's name parts. */
export const ADDRESS_BOOK_SQL = (
  "SELECT r.Z_PK AS id, COALESCE(r.ZFIRSTNAME, '') AS first, COALESCE(r.ZLASTNAME, '') AS last, " +
  "COALESCE(r.ZORGANIZATION, '') AS org, p.ZFULLNUMBER AS handle " +
  'FROM ZABCDRECORD r JOIN ZABCDPHONENUMBER p ON p.ZOWNER = r.Z_PK ' +
  'UNION ALL ' +
  "SELECT r.Z_PK AS id, COALESCE(r.ZFIRSTNAME, '') AS first, COALESCE(r.ZLASTNAME, '') AS last, " +
  "COALESCE(r.ZORGANIZATION, '') AS org, e.ZADDRESS AS handle " +
  'FROM ZABCDRECORD r JOIN ZABCDEMAILADDRESS e ON e.ZOWNER = r.Z_PK;'
).replace(/\s+/g, ' ');

interface AbRow {
  readonly id?: number;
  readonly first?: string;
  readonly last?: string;
  readonly org?: string;
  readonly handle?: string | null;
}

/** Fold sqlite rows (from one or more databases) into people. Pure. */
export function peopleFromRows(rowsPerDb: readonly (readonly AbRow[])[]): Person[] {
  const byKey = new Map<string, { name: string; handles: string[] }>();
  rowsPerDb.forEach((rows, db) => {
    for (const r of rows) {
      const handle = typeof r.handle === 'string' ? r.handle.trim() : '';
      if (handle === '') continue;
      const name = [r.first ?? '', r.last ?? ''].join(' ').trim() || (r.org ?? '').trim();
      if (name === '') continue;
      const key = `${db}:${r.id ?? name}`;
      const person = byKey.get(key) ?? { name, handles: [] };
      if (!person.handles.includes(handle)) person.handles.push(handle);
      byKey.set(key, person);
    }
  });
  // The same person in two accounts' databases is one person.
  const merged = new Map<string, { name: string; handles: string[] }>();
  for (const p of byKey.values()) {
    const existing = merged.get(p.name.toLowerCase());
    if (existing === undefined) merged.set(p.name.toLowerCase(), { ...p });
    else {
      for (const h of p.handles) {
        if (!existing.handles.some((x) => handleKey(x) === handleKey(h))) existing.handles.push(h);
      }
    }
  }
  return [...merged.values()];
}

export interface AddressBookOptions {
  readonly sqlite: SqliteRunner;
  readonly osascript: OsascriptRunner;
  /** Where the Contacts databases are (test seam). */
  readonly dbPaths?: () => readonly string[];
  /** How long the in-memory table is trusted, ms. */
  readonly ttlMs?: number;
  readonly now?: () => number;
  readonly osaOptions?: RunOsascriptOptions;
}

/**
 * The session's view of Contacts. `nameFor` labels a chat.db handle;
 * `lookup` turns what the model typed ("Sam", "Sam Rivera") into people.
 */
export class AddressBook {
  private people: Person[] | null = null;
  private byKey = new Map<string, string>();
  private loadedAt = 0;
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(private readonly opts: AddressBookOptions) {
    this.ttlMs = opts.ttlMs ?? 5 * 60_000;
    this.now = opts.now ?? Date.now;
  }

  /** Read the Contacts databases (with FDA). False when none could be read. */
  private async load(signal?: AbortSignal): Promise<boolean> {
    if (this.people !== null && this.now() - this.loadedAt < this.ttlMs) return true;
    const paths = (this.opts.dbPaths ?? defaultAddressBookPaths)();
    const rowsPerDb: AbRow[][] = [];
    for (const p of paths) {
      try {
        const r = await this.opts.sqlite.query(p, ADDRESS_BOOK_SQL, {
          timeoutMs: 8_000,
          maxOutputBytes: 8_000_000,
          ...(signal !== undefined ? { signal } : {}),
        });
        if (r.exitCode !== 0 || r.stdout.trim() === '') continue;
        const rows = JSON.parse(r.stdout) as unknown;
        if (Array.isArray(rows)) rowsPerDb.push(rows as AbRow[]);
      } catch {
        // One unreadable database does not stop the others.
      }
    }
    if (rowsPerDb.length === 0) return false;
    this.people = peopleFromRows(rowsPerDb);
    this.byKey = new Map();
    for (const person of this.people) {
      for (const h of person.handles) {
        const key = handleKey(h);
        if (!this.byKey.has(key)) this.byKey.set(key, person.name);
      }
    }
    this.loadedAt = this.now();
    return true;
  }

  /** The contact name for a chat.db handle, when Contacts has one. */
  async nameFor(handle: string, signal?: AbortSignal): Promise<string | undefined> {
    if (!(await this.load(signal))) return undefined;
    return this.byKey.get(handleKey(handle));
  }

  /** Names for many handles at once (one load). */
  async namesFor(
    handles: readonly string[],
    signal?: AbortSignal,
  ): Promise<ReadonlyMap<string, string>> {
    const out = new Map<string, string>();
    if (!(await this.load(signal))) return out;
    for (const h of handles) {
      const name = this.byKey.get(handleKey(h));
      if (name !== undefined) out.set(h, name);
    }
    return out;
  }

  /**
   * The people a typed name could mean. Every word must appear in the name
   * ("sam" finds "Sam Rivera"; "sam r" finds her and not "Sam Ortiz"). An exact
   * full-name match wins outright over partial ones.
   */
  async lookup(query: string, signal?: AbortSignal): Promise<Person[]> {
    const q = query.trim().toLowerCase();
    if (q === '') return [];
    let pool: Person[];
    if (await this.load(signal)) {
      pool = this.people ?? [];
    } else {
      const found = await runContactsSearch(
        this.opts.osascript,
        { query: query.trim(), limit: 25 },
        { ...this.opts.osaOptions, ...(signal !== undefined ? { signal } : {}) },
      );
      if (found.error !== undefined) throw new Error(found.error);
      pool = found.contacts.map((c) => ({ name: c.name, handles: [...c.phones, ...c.emails] }));
    }
    const exact = pool.filter((p) => p.name.toLowerCase() === q);
    if (exact.length > 0) return exact;
    const words = q.split(/\s+/);
    return pool.filter((p) => {
      const name = p.name.toLowerCase();
      return words.every((w) => name.split(/\s+/).some((part) => part.startsWith(w)));
    });
  }
}
