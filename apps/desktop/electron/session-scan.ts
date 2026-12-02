/**
 * THE SIDEBAR'S READ OF A CHAT FILE: ONLY WHAT IS NEW, IN SLICES.
 *
 * The sidebar lists every chat on mount, on every switch, and on every turn's start
 * and end. Each listing summarised a changed file by reading and parsing ALL of it
 * synchronously in main: the chat you are talking in changes every turn, so a long
 * one (the largest measured: 55 MB, screenshots as base64) was re-read and re-parsed
 * twice a turn, and at launch 419 files (173 MB) were parsed one whole file per tick
 * (the d57 freeze report, items 4 and 6).
 *
 * Two changes, both here:
 *
 * - INCREMENTAL. pi appends to a session file; it never edits a line it wrote. So a
 *   scan keeps where it stopped (the end of the last complete line) and the counts it
 *   had, and the next scan reads only the bytes after it. A file that does not look
 *   like an append of what was read (shorter, or its first or last bytes before the
 *   old end differ) is read again from the start.
 * - IN SLICES. The bytes are read asynchronously, a chunk at a time, and only whole
 *   lines are decoded and parsed; after every SLICE_MS of parsing the scan yields to
 *   the event loop, so no IPC, stream or timer waits behind a big chat.
 *
 * No Electron here (fs-handlers.ts wires it in), so it is tested and measured
 * directly.
 */
import * as fs from 'node:fs';

/**
 * How much of a conversation is searchable.
 *
 * A long corp run can be megabytes, and holding all of it for every session
 * would trade a disk read for a memory leak. 256 KB is far past any hand-typed
 * conversation and bounds the cache at a few tens of MB across a large history.
 */
export const SEARCH_TEXT_CAP = 256 * 1024;

/** Bytes read per chunk. */
const CHUNK_BYTES = 4 * 1024 * 1024;
/** Parsing this long without yielding is a slice. */
const SLICE_MS = 8;
/** Bytes compared at each end of what was read, to tell an append from a rewrite. */
const EDGE_BYTES = 64;

/** What a scan has gathered from a session file so far. */
export interface SessionScan {
  /** Bytes consumed: the end of the last complete line read. */
  readonly offset: number;
  /** The first EDGE_BYTES of the file and the EDGE_BYTES before `offset`. */
  readonly head: Buffer;
  readonly tail: Buffer;
  readonly id: string;
  readonly cwd: string;
  readonly startedAt: string;
  readonly parentSession: string | null;
  readonly messageCount: number;
  readonly firstUserText: string | null;
  /** Message text for search, in order, up to SEARCH_TEXT_CAP. */
  readonly searchable: readonly string[];
  readonly searchableLength: number;
}

/** The working copy a scan mutates (the kept one is never half-updated). */
type Working = { -readonly [K in keyof SessionScan]: SessionScan[K] } & { searchable: string[] };

export function emptyScan(): SessionScan {
  return {
    offset: 0,
    head: Buffer.alloc(0),
    tail: Buffer.alloc(0),
    id: '',
    cwd: '',
    startedAt: '',
    parentSession: null,
    messageCount: 0,
    firstUserText: null,
    searchable: [],
    searchableLength: 0,
  };
}

/** The text of a message's content, for search and the title. */
function textOf(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const first = content.find((x) => (x as { type?: string })?.type === 'text') as
      | { text?: string }
      | undefined;
    if (typeof first?.text === 'string') return first.text;
  }
  return null;
}

/** Fold one line of a session file into the scan. */
function scanLine(scan: Working, line: string): void {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  if (obj.type === 'session') {
    scan.id = typeof obj.id === 'string' ? obj.id : '';
    scan.cwd = typeof obj.cwd === 'string' ? obj.cwd : '';
    scan.startedAt = typeof obj.timestamp === 'string' ? obj.timestamp : '';
    scan.parentSession = typeof obj.parentSession === 'string' ? obj.parentSession : null;
    return;
  }
  // Newer sessions wrap messages: { type: 'message', message: { role, content } }.
  const msg = (obj.type === 'message' && obj.message !== undefined ? obj.message : obj) as Record<
    string,
    unknown
  >;
  const role = (msg.role ?? obj.role) as string | undefined;
  if (role !== 'user' && role !== 'assistant') return;
  scan.messageCount++;
  const content = msg.content ?? obj.content;
  const collect = (value: unknown): void => {
    if (typeof value !== 'string' || value === '' || scan.searchableLength >= SEARCH_TEXT_CAP) {
      return;
    }
    scan.searchable.push(value);
    scan.searchableLength += value.length + 1;
  };
  // Both sides are searchable — half the value is finding a chat by something
  // the ASSISTANT said, which no title could ever carry.
  if (typeof content === 'string') collect(content);
  else if (Array.isArray(content)) {
    for (const part of content) {
      if ((part as { type?: string })?.type === 'text') collect((part as { text?: string }).text);
    }
  }
  if (role === 'user' && scan.firstUserText === null) scan.firstUserText = textOf(content);
}

async function readAt(fh: fs.promises.FileHandle, at: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fh.read(buf, 0, length, at);
  return buf.subarray(0, bytesRead);
}

export interface ScanOptions {
  readonly sliceMs?: number;
  readonly chunkBytes?: number;
  /** How a slice gives way (tests count them). */
  readonly yieldNow?: () => Promise<void>;
}

const giveWay = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * Bring a scan of `file` up to its current end, reading only what was appended
 * since `prior` (or all of it, when there is no prior or the file was rewritten).
 * Throws when the file cannot be read; `prior` is never changed.
 */
export async function scanSessionFile(
  file: string,
  prior: SessionScan | null,
  opts: ScanOptions = {},
): Promise<SessionScan> {
  const sliceMs = opts.sliceMs ?? SLICE_MS;
  const chunkBytes = opts.chunkBytes ?? CHUNK_BYTES;
  const yieldNow = opts.yieldNow ?? giveWay;
  const fh = await fs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    let base = prior;
    if (base !== null && base.offset > 0) {
      const appended =
        size >= base.offset &&
        (await readAt(fh, 0, base.head.length)).equals(base.head) &&
        (await readAt(fh, base.offset - base.tail.length, base.tail.length)).equals(base.tail);
      if (!appended) base = null;
    }
    const scan: Working = { ...(base ?? emptyScan()), searchable: [...(base?.searchable ?? [])] };

    let pos = scan.offset;
    let carry: Buffer = Buffer.alloc(0);
    let sliceStart = performance.now();
    const lines = async (text: string): Promise<void> => {
      let start = 0;
      while (start < text.length) {
        let end = text.indexOf('\n', start);
        if (end === -1) end = text.length;
        if (end > start) scanLine(scan, text.slice(start, end));
        start = end + 1;
        if (performance.now() - sliceStart >= sliceMs) {
          await yieldNow();
          sliceStart = performance.now();
        }
      }
    };
    while (pos < size) {
      const chunk = await readAt(fh, pos, Math.min(chunkBytes, size - pos));
      if (chunk.length === 0) break;
      pos += chunk.length;
      const data = carry.length > 0 ? Buffer.concat([carry, chunk]) : chunk;
      const lastNewline = data.lastIndexOf(10);
      if (lastNewline === -1) {
        carry = data;
        continue;
      }
      // Whole lines only: a newline byte never falls inside a UTF-8 character.
      const text = data.toString('utf8', 0, lastNewline);
      carry = data.subarray(lastNewline + 1);
      await lines(text);
      scan.offset = pos - carry.length;
    }
    /*
     * A LAST LINE WITH NO NEWLINE: still being written, or a writer that does not
     * end its last line. Complete JSON is a complete line (a cut-off object never
     * parses), so it is read and consumed; anything else waits for the next scan.
     */
    if (carry.length > 0 && pos >= size) {
      const text = carry.toString('utf8');
      let whole = true;
      try {
        JSON.parse(text);
      } catch {
        whole = false;
      }
      if (whole) {
        scanLine(scan, text);
        scan.offset = pos;
      }
    }
    if (scan.offset > 0) {
      scan.head = await readAt(fh, 0, Math.min(EDGE_BYTES, scan.offset));
      const edge = Math.min(EDGE_BYTES, scan.offset);
      scan.tail = await readAt(fh, scan.offset - edge, edge);
    }
    return scan;
  } finally {
    await fh.close();
  }
}
