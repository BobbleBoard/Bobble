/**
 * Notes.app — `apple notes search | read | create`, over the same argv-safe
 * AppleScript seam as every other app (osascript.ts): user text is never part
 * of the script, only of `argv`.
 *
 * From Notes' scripting dictionary: a note has `name`, `body` (HTML),
 * `plaintext`, `container` (its folder), `modification date` and `password
 * protected`. A locked note is LISTED (its title is not secret) but never
 * read — its body cannot be had without the user's password, and asking for
 * it would be the wrong thing to do anyway.
 *
 * A new note's text goes in as HTML: Notes takes the first line of the body as
 * the title, so the title is the first block and the text follows, escaped,
 * one paragraph per line.
 */
import {
  AS_FIELD_SEP,
  AS_RECORD_SEP,
  boundLimit,
  type OsascriptRunner,
  parseRecords,
  type RunOsascriptOptions,
  runOsascript,
} from './osascript.js';

export const NOTES_DEFAULT_LIMIT = 20;
export const NOTES_MAX_LIMIT = 100;
export const NOTES_TIMEOUT_MS = 30_000;
export const NOTES_BODY_MAX_CHARS = 20_000;

export interface NoteSummary {
  /** Notes' own id (`x-coredata://…`), what `apple notes read` takes. */
  readonly id: string;
  readonly title: string;
  readonly folder: string;
  readonly modified: string;
  readonly locked: boolean;
}

export interface NotesSearchParams {
  readonly query?: string;
  readonly folder?: string;
  readonly limit?: number;
}

/** argv: [query, folder, limit]. */
export function notesSearchBody(): string[] {
  return [
    `set fs to ${AS_FIELD_SEP}`,
    `set rs to ${AS_RECORD_SEP}`,
    'set q to item 1 of argv',
    'set folderName to item 2 of argv',
    'set lim to (item 3 of argv) as integer',
    'tell application "Notes"',
    'if folderName is "" then',
    'set scope to it',
    'else',
    'set scope to first folder whose name is folderName',
    'end if',
    'if q is "" then',
    'set theNotes to notes of scope',
    'else',
    'set theNotes to (notes of scope whose name contains q or plaintext contains q)',
    'end if',
    'set output to ""',
    'set total to count of theNotes',
    'repeat with i from 1 to lim',
    'if i > total then exit repeat',
    'set n to item i of theNotes',
    'set locked to "0"',
    'if password protected of n then set locked to "1"',
    'set output to output & (id of n) & fs & my safeText(name of n) & fs & my safeText(name of container of n) & fs & my isoOf(modification date of n) & fs & locked & rs',
    'end repeat',
    'end tell',
    'return output',
  ];
}

export function buildNotesSearchArgs(params: NotesSearchParams): string[] {
  return [
    params.query?.trim() ?? '',
    params.folder?.trim() ?? '',
    String(boundLimit(params.limit, NOTES_DEFAULT_LIMIT, NOTES_MAX_LIMIT)),
  ];
}

export function parseNotes(stdout: string): NoteSummary[] {
  return parseRecords(stdout).map((f) => ({
    id: f[0] ?? '',
    title: f[1] ?? '',
    folder: f[2] ?? '',
    modified: f[3] ?? '',
    locked: (f[4] ?? '').trim() === '1',
  }));
}

export interface NotesSearchOutcome {
  readonly notes: NoteSummary[];
  readonly truncated: boolean;
  readonly error?: string;
}

export async function runNotesSearch(
  runner: OsascriptRunner,
  params: NotesSearchParams,
  opts: RunOsascriptOptions = {},
): Promise<NotesSearchOutcome> {
  const outcome = await runOsascript(
    runner,
    notesSearchBody(),
    buildNotesSearchArgs(params),
    'apple notes search',
    { ...opts, timeoutMs: opts.timeoutMs ?? NOTES_TIMEOUT_MS },
  );
  if (outcome.error !== undefined) {
    return { notes: [], truncated: outcome.truncated, error: outcome.error };
  }
  return { notes: parseNotes(outcome.stdout), truncated: outcome.truncated };
}

// ── read ────────────────────────────────────────────────────────────────────

/** argv: [id]. A locked note answers with the marker and no body. */
export function notesReadBody(): string[] {
  return [
    `set fs to ${AS_FIELD_SEP}`,
    'tell application "Notes"',
    'set n to note id (item 1 of argv)',
    'if password protected of n then',
    'return my safeText(name of n) & fs & my safeText(name of container of n) & fs & my isoOf(modification date of n) & fs & "LOCKED" & fs & ""',
    'end if',
    'return my safeText(name of n) & fs & my safeText(name of container of n) & fs & my isoOf(modification date of n) & fs & "OPEN" & fs & my safeText(plaintext of n)',
    'end tell',
  ];
}

export interface NoteBody {
  readonly title: string;
  readonly folder: string;
  readonly modified: string;
  readonly text: string;
  readonly truncated: boolean;
}

export interface NotesReadOutcome {
  readonly note?: NoteBody;
  readonly locked?: boolean;
  readonly error?: string;
}

export async function runNotesRead(
  runner: OsascriptRunner,
  params: { readonly id: string },
  opts: RunOsascriptOptions = {},
): Promise<NotesReadOutcome> {
  const id = params.id.trim();
  if (id === '') {
    return { error: 'apple notes read: give the note id from an `apple notes search` result.' };
  }
  const outcome = await runOsascript(runner, notesReadBody(), [id], 'apple notes read', {
    ...opts,
    timeoutMs: opts.timeoutMs ?? NOTES_TIMEOUT_MS,
  });
  if (outcome.error !== undefined) return { error: outcome.error };
  const f = outcome.stdout.replace(/\n$/, '').split(AS_FIELD_SEP_CHAR);
  if (f.length < 4) return { error: 'apple notes read: that note was not found.' };
  if (f[3] === 'LOCKED') {
    return {
      locked: true,
      error: `"${f[0] ?? 'That note'}" is locked. Bobble does not open locked notes; the user can unlock it in Notes and read it there.`,
    };
  }
  const raw = f.slice(4).join(AS_FIELD_SEP_CHAR);
  const truncated = raw.length > NOTES_BODY_MAX_CHARS;
  return {
    note: {
      title: f[0] ?? '',
      folder: f[1] ?? '',
      modified: f[2] ?? '',
      text: truncated ? raw.slice(0, NOTES_BODY_MAX_CHARS) : raw,
      truncated,
    },
  };
}

const AS_FIELD_SEP_CHAR = '\u001f';

// ── create ──────────────────────────────────────────────────────────────────

/** HTML-escape one line of text for a note body. */
export function escapeNoteHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** A note's HTML: the title as the first block, then one block per line. Pure. */
export function noteHtml(title: string, body: string): string {
  const lines = body.split(/\r?\n/);
  const paras = lines.map((l) => `<div>${l.trim() === '' ? '<br>' : escapeNoteHtml(l)}</div>`);
  return `<div><h1>${escapeNoteHtml(title.trim())}</h1></div>${paras.join('')}`;
}

/** argv: [html, folder]. Returns the new note's id. */
export function notesCreateBody(): string[] {
  return [
    'set html to item 1 of argv',
    'set folderName to item 2 of argv',
    'tell application "Notes"',
    'if folderName is "" then',
    'set n to make new note with properties {body:html}',
    'else',
    'set n to make new note at (first folder whose name is folderName) with properties {body:html}',
    'end if',
    'return id of n',
    'end tell',
  ];
}

export interface NotesCreateParams {
  readonly title: string;
  readonly body?: string;
  readonly folder?: string;
}

export interface NotesCreateOutcome {
  readonly created: boolean;
  readonly id?: string;
  readonly error?: string;
}

export async function runNotesCreate(
  runner: OsascriptRunner,
  params: NotesCreateParams,
  opts: RunOsascriptOptions = {},
): Promise<NotesCreateOutcome> {
  if (params.title.trim() === '') {
    return { created: false, error: 'apple notes create: a note needs a --title.' };
  }
  const outcome = await runOsascript(
    runner,
    notesCreateBody(),
    [noteHtml(params.title, params.body ?? ''), params.folder?.trim() ?? ''],
    'apple notes create',
    { ...opts, timeoutMs: opts.timeoutMs ?? NOTES_TIMEOUT_MS },
  );
  if (outcome.error !== undefined) return { created: false, error: outcome.error };
  const id = outcome.stdout.trim();
  return id === '' ? { created: true } : { created: true, id };
}
