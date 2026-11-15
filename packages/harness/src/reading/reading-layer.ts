/**
 * The reading layer's glue: which tool results it takes, the files it reads, and
 * the copies of pages it keeps. The shaping itself is pure (sparse-read.ts).
 *
 * Taken: an unbounded `read` of a long document (not code or config, not a file
 * this chat wrote), a `web_fetch` page, a `browser_read` page, and the same two
 * typed as commands in CLI mode (`web fetch …`, `browser read`). A bounded read
 * (offset or limit) is the model asking for a part, and passes through as it is.
 *
 * Off with BOBBLE_READING_LAYER=0, for an A/B measurement.
 */
import {
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import {
  isDocumentPath,
  isTablePath,
  overBudget,
  pageOf,
  type Reading,
  type ReadingSource,
  readingBudget,
  shapeReading,
  shapeTable,
} from './sparse-read.js';

/** The most of one file the layer reads: past this a document is a dataset. */
const MAX_READ_BYTES = 8 * 1024 * 1024;
/** Saved pages kept, and for how long. */
const KEEP_PAGES = 200;
const KEEP_MS = 14 * 24 * 3600 * 1000;

export function readingLayerOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.BOBBLE_READING_LAYER !== '0';
}

export interface ReadingTurn {
  /** What the person asked this request, plus the search that led to a page. */
  query: string;
  windowTokens: number;
  usedTokens: number;
  /** Absolute paths this chat wrote or edited: its own work is read as it is. */
  readonly ownFiles: ReadonlySet<string>;
  /** Unbounded reads already shaped in this request: a second one gets the text. */
  readonly shaped: Set<string>;
}

export interface ReadingOutcome extends Reading {
  readonly kind: 'shaped' | 'page' | 'table';
  readonly label: string;
}

export function readingDir(home: string): string {
  return join(home, '.bobble', 'reading');
}

/**
 * The next saved page's file: `page-<n>.md`, one more than the highest there.
 *
 * SHORT ON PURPOSE. MEASURED (the A/B, Spark-X2.6 4B Q8): the copy was named
 * `20261115-105520-corp-harness-runs-2026-10-25.md`, and the model wrote it back
 * three ways — "corp-harris", "corp-haleness", "corp-harnness" — so every read
 * and grep of the right file missed. A 4B copies `~/.bobble/reading/page-7.md`.
 */
export function nextPagePath(dir: string): string {
  let top = 0;
  try {
    for (const f of readdirSync(dir)) {
      const m = /^page-(\d+)\.md$/.exec(f);
      if (m) top = Math.max(top, Number(m[1]));
    }
  } catch {
    /* no folder yet */
  }
  return join(dir, `page-${top + 1}.md`);
}

/** `/Users/x/.bobble/…` as `~/.bobble/…`: what the model is shown, and copies. */
export function tildePath(path: string, home: string): string {
  return home !== '' && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/** `~/…` back to an absolute path. */
export function untildePath(path: string, home: string): string {
  return path === '~' ? home : path.startsWith('~/') ? join(home, path.slice(2)) : path;
}

function readHead(path: string, max: number): string | null {
  let fd: number | null = null;
  try {
    const size = statSync(path).size;
    const n = Math.min(size, max);
    const buf = Buffer.alloc(n);
    fd = openSync(path, 'r');
    readSync(fd, buf, 0, n, 0);
    const text = buf.toString('utf8');
    // A NUL in the first few KB is a binary file: binary-read.ts says so.
    if (text.slice(0, 8192).includes('\u0000')) return null;
    return text;
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

export function resolveReadPath(path: string, root: string, home: string): string {
  const expanded = path.replace(/^~(?=\/|$)/, home);
  return isAbsolute(expanded) ? expanded : resolve(root, expanded);
}

/**
 * A `read` result, shaped — or null to leave it as pi produced it.
 * `input` is the call's arguments; `root` the chat's folder.
 */
export function shapeFileRead(
  input: { path?: unknown; offset?: unknown; limit?: unknown },
  root: string,
  home: string,
  turn: ReadingTurn,
): ReadingOutcome | null {
  if (typeof input.path !== 'string' || input.path.trim() === '') return null;
  const bounded =
    (typeof input.limit === 'number' && Number.isFinite(input.limit)) ||
    (typeof input.offset === 'number' && Number.isFinite(input.offset) && input.offset > 1);
  if (bounded) return null;
  const abs = resolveReadPath(input.path.trim(), root, home);
  if (turn.ownFiles.has(abs)) return null;
  const text = readHead(abs, MAX_READ_BYTES);
  if (text === null) return null;
  if (!isDocumentPath(abs, text)) return null;
  const budget = readingBudget(turn.windowTokens, turn.usedTokens);
  if (!overBudget(text, budget)) return null;
  const source: ReadingSource = { label: input.path.trim(), fullPath: abs, kind: 'file' };
  if (turn.shaped.has(abs)) {
    return { ...pageOf(text, source, budget), kind: 'page', label: source.label };
  }
  turn.shaped.add(abs);
  if (isTablePath(abs)) {
    return { ...shapeTable(text, source, turn.query, budget), kind: 'table', label: source.label };
  }
  return { ...shapeReading(text, source, turn.query, budget), kind: 'shaped', label: source.label };
}

/** Pull the page's address and title out of a web_fetch result's head. */
export function pageHead(text: string): { url?: string; title?: string; savedPath?: string } {
  const url = /^URL: (\S+)/m.exec(text)?.[1];
  const title = /^# (.+)$/m.exec(text.slice(0, 2000))?.[1]?.trim();
  const savedPath = /^The whole page is saved at (\S.*\.md)\.?$/m.exec(text)?.[1];
  return {
    ...(url !== undefined ? { url } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(savedPath !== undefined ? { savedPath } : {}),
  };
}

/** Keep the reading folder small: the newest {@link KEEP_PAGES}, nothing older than two weeks. */
export function prunePages(dir: string, now: number): void {
  try {
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    files.forEach((x, i) => {
      if (i >= KEEP_PAGES || now - x.t > KEEP_MS) {
        try {
          unlinkSync(join(dir, x.f));
        } catch {
          /* gone already */
        }
      }
    });
  } catch {
    /* no folder yet */
  }
}

/**
 * A web page (from `web_fetch` or the browser), shaped — or null when it fits.
 * The whole text is saved first, so the note can point at it; when the fetch
 * already saved a longer copy than it returned, that copy is what is read.
 */
export function shapePage(
  resultText: string,
  home: string,
  turn: ReadingTurn,
  now: Date,
  fallbackUrl?: string,
): ReadingOutcome | null {
  const budget = readingBudget(turn.windowTokens, turn.usedTokens);
  const head = pageHead(resultText);
  let full = resultText;
  const savedAbs = head.savedPath === undefined ? undefined : untildePath(head.savedPath, home);
  if (savedAbs !== undefined) {
    const saved = readHead(savedAbs, MAX_READ_BYTES);
    if (saved !== null && saved.length > full.length) full = saved;
  }
  if (!overBudget(full, budget)) return null;
  let path = savedAbs;
  if (path === undefined || full === resultText) {
    const dir = readingDir(home);
    try {
      mkdirSync(dir, { recursive: true });
      path = nextPagePath(dir);
      writeFileSync(path, full);
      prunePages(dir, now.getTime());
    } catch {
      return null; // nowhere to keep it: the page as fetched is better than a note to nothing
    }
  }
  const url = head.url ?? fallbackUrl;
  const source: ReadingSource = {
    label: head.title ?? url ?? 'This page',
    fullPath: tildePath(path, home),
    kind: 'page',
    ...(url !== undefined ? { url } : {}),
  };
  const key = `page:${url ?? path}`;
  /* The saved copy was just shown as passages: a plain read of it next is the
     model asking for the text itself, so that read gets pages, not the same
     passages again. */
  turn.shaped.add(path);
  if (turn.shaped.has(key)) {
    return { ...pageOf(full, source, budget), kind: 'page', label: source.label };
  }
  turn.shaped.add(key);
  return { ...shapeReading(full, source, turn.query, budget), kind: 'shaped', label: source.label };
}

/** A CLI line that reads a page: `web fetch <url>` or `browser read`. */
export function cliPageCommand(command: string): { url?: string } | null {
  /*
   * BY ITS PATH TOO. MEASURED (the A/B, Spark-X2.6 4B): after `which web` the
   * model ran `/var/folders/…/pi-toolcli-…/web fetch <url>`; the bare-name match
   * missed it, the page took the old head-and-tail cut, and the model said "the
   * output was truncated" and saved it to a file to read. A redirect to a file
   * is the model keeping the page itself, and is left alone.
   */
  if (/(^|[^>])>\s*\S/.test(command.replace(/2>&1|2>\/dev\/null/g, ''))) return null;
  const m = /^\s*(?:command\s+)?(?:\S*\/)?web\s+fetch\b(.*)$/s.exec(command);
  if (m) {
    const url = /(https?:\/\/[^\s'"]+)/.exec(m[1] ?? '')?.[1];
    return url !== undefined ? { url } : {};
  }
  if (/^\s*(?:command\s+)?(?:\S*\/)?browser\s+read\b/.test(command)) return {};
  return null;
}

/** One line for the harness log: what was read and what it cost. */
export function readingLogLine(o: ReadingOutcome): string {
  return `[reading] ${o.kind} ${o.label}: ${o.fullTokens} → ${o.shownTokens} tokens, ${o.passages} passage(s)`;
}
