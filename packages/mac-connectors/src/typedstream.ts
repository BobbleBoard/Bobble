/**
 * THE TEXT OF A MESSAGE WHOSE `text` COLUMN IS EMPTY.
 *
 * On macOS 13 and later many rows in chat.db keep their words only in
 * `message.attributedBody` — an NSAttributedString archived as an Apple
 * "typedstream" — and leave `text` NULL. Before this file every such row came
 * back as "[no text content]", which on a recent Mac is most of a conversation.
 *
 * WHY NOT THE USUAL HEURISTIC. The common decoder (copied between several
 * iMessage tools) skips "+ and one length byte" and then reads until it meets
 * 0x84, 0x86 or 0x00. Those bytes occur INSIDE UTF-8 characters — the emoji
 * U+1F604 is F0 9F 98 84 — so text with emoji or accented letters is cut short;
 * and a text of 128 bytes or more has a multi-byte length (0x81 + two bytes),
 * so a stray byte leads the result. This decoder reads the length the stream
 * declares and then exactly that many bytes:
 *
 *   … "NSString" <class version> … 0x84 0x01 '+' <length> <UTF-8 bytes> …
 *
 *   length:  0x00–0x7F  one byte
 *            0x81       int16, little-endian, follows
 *            0x82       int32, little-endian, follows
 *
 * A binary-plist (NSKeyedArchiver) blob falls back to its `NS.string`.
 * Anything else — a truncated stream, a length past the end, bytes that are not
 * UTF-8 — is `null`, never a guess: the caller then says the text could not be
 * read rather than inventing it.
 *
 * Pure, no I/O. The blob arrives hex-encoded (`hex(attributedBody)` in the SQL),
 * because `sqlite3 -json` has no faithful way to carry raw bytes.
 */

const NSSTRING = Buffer.from('NSString', 'latin1');
/** How far past the class name the `+` marker may sit (class version, flags). */
const MARKER_WINDOW = 24;

/** Decode a hex string from SQLite's `hex()` into bytes; null when it is not hex. */
export function hexToBytes(hex: string | null | undefined): Buffer | null {
  if (hex === null || hex === undefined) return null;
  const clean = hex.trim();
  if (clean === '' || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return null;
  return Buffer.from(clean, 'hex');
}

/** Strict UTF-8: a malformed sequence is a failure, not a replacement character. */
function strictUtf8(bytes: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** The text a typedstream NSAttributedString archives, or null. */
export function decodeTypedstreamText(blob: Buffer): string | null {
  let from = 0;
  // A stream can name NSString more than once (a nested attribute value); the
  // message text is the first one that is followed by a well-formed string.
  for (;;) {
    const at = blob.indexOf(NSSTRING, from);
    if (at < 0) return null;
    const text = readStringAfter(blob, at + NSSTRING.length);
    if (text !== null) return text;
    from = at + 1;
  }
}

function readStringAfter(blob: Buffer, start: number): string | null {
  const end = Math.min(blob.length, start + MARKER_WINDOW);
  for (let i = start; i < end - 1; i += 1) {
    // `0x01 '+'`: a one-byte type string, "+" — the archived C bytes follow.
    if (blob[i] !== 0x01 || blob[i + 1] !== 0x2b) continue;
    const len = readLength(blob, i + 2);
    if (len === null) return null;
    const body = blob.subarray(len.next, len.next + len.value);
    if (body.length !== len.value) return null;
    return strictUtf8(body);
  }
  return null;
}

function readLength(blob: Buffer, at: number): { value: number; next: number } | null {
  if (at >= blob.length) return null;
  const head = blob[at] as number;
  if (head < 0x80) return { value: head, next: at + 1 };
  if (head === 0x81) {
    if (at + 3 > blob.length) return null;
    return { value: blob.readUInt16LE(at + 1), next: at + 3 };
  }
  if (head === 0x82) {
    if (at + 5 > blob.length) return null;
    return { value: blob.readUInt32LE(at + 1), next: at + 5 };
  }
  return null;
}

// ── binary plist (NSKeyedArchiver) ──────────────────────────────────────────

type PlistValue =
  | null
  | boolean
  | number
  | string
  | Buffer
  | { uid: number }
  | PlistValue[]
  | { [k: string]: PlistValue };

/** A minimal bplist00 reader — enough for an NSKeyedArchiver's object table. */
export function parseBinaryPlist(buf: Buffer): PlistValue | null {
  if (buf.length < 40 || buf.toString('latin1', 0, 8) !== 'bplist00') return null;
  const trailer = buf.subarray(buf.length - 32);
  const offsetSize = trailer[6] as number;
  const refSize = trailer[7] as number;
  const numObjects = Number(trailer.readBigUInt64BE(8));
  const topObject = Number(trailer.readBigUInt64BE(16));
  const tableOffset = Number(trailer.readBigUInt64BE(24));
  if (offsetSize < 1 || offsetSize > 8 || refSize < 1 || refSize > 8) return null;
  if (numObjects > 100_000 || tableOffset + numObjects * offsetSize > buf.length - 32) return null;

  const readUInt = (at: number, size: number): number => {
    let v = 0;
    for (let i = 0; i < size; i += 1) v = v * 256 + (buf[at + i] as number);
    return v;
  };
  const offsets: number[] = [];
  for (let i = 0; i < numObjects; i += 1) {
    offsets.push(readUInt(tableOffset + i * offsetSize, offsetSize));
  }
  const seen = new Set<number>();

  const readObject = (ref: number): PlistValue => {
    if (ref >= offsets.length || seen.has(ref)) throw new Error('bad ref');
    const at = offsets[ref] as number;
    if (at >= buf.length) throw new Error('bad offset');
    const marker = buf[at] as number;
    const kind = marker >> 4;
    const info = marker & 0x0f;
    const count = (): { n: number; next: number } => {
      if (info !== 0x0f) return { n: info, next: at + 1 };
      const intMarker = buf[at + 1] as number;
      const size = 1 << (intMarker & 0x0f);
      return { n: readUInt(at + 2, size), next: at + 2 + size };
    };
    switch (kind) {
      case 0x0:
        return info === 0x08 ? false : info === 0x09 ? true : null;
      case 0x1:
        return readUInt(at + 1, 1 << info);
      case 0x4: {
        const { n, next } = count();
        return buf.subarray(next, next + n);
      }
      case 0x5: {
        const { n, next } = count();
        return buf.toString('latin1', next, next + n);
      }
      case 0x6: {
        const { n, next } = count();
        const units = buf.subarray(next, next + n * 2);
        const swapped = Buffer.from(units);
        swapped.swap16();
        return swapped.toString('utf16le');
      }
      case 0x8:
        return { uid: readUInt(at + 1, info + 1) };
      case 0xa: {
        const { n, next } = count();
        seen.add(ref);
        const out: PlistValue[] = [];
        for (let i = 0; i < n; i += 1) out.push(readObject(readUInt(next + i * refSize, refSize)));
        seen.delete(ref);
        return out;
      }
      case 0xd: {
        const { n, next } = count();
        seen.add(ref);
        const out: Record<string, PlistValue> = {};
        for (let i = 0; i < n; i += 1) {
          const key = readObject(readUInt(next + i * refSize, refSize));
          const value = readObject(readUInt(next + (n + i) * refSize, refSize));
          if (typeof key === 'string') out[key] = value;
        }
        seen.delete(ref);
        return out;
      }
      default:
        return null;
    }
  };

  try {
    return readObject(topObject);
  } catch {
    return null;
  }
}

/** The `NS.string` an NSKeyedArchiver plist holds, or null. */
export function decodeKeyedArchiverText(blob: Buffer): string | null {
  const root = parseBinaryPlist(blob);
  if (root === null || typeof root !== 'object' || Array.isArray(root) || Buffer.isBuffer(root)) {
    return null;
  }
  const objects = (root as Record<string, PlistValue>).$objects;
  if (!Array.isArray(objects)) return null;
  for (const obj of objects) {
    if (obj === null || typeof obj !== 'object' || Array.isArray(obj) || Buffer.isBuffer(obj)) {
      continue;
    }
    const value = (obj as Record<string, PlistValue>)['NS.string'];
    if (typeof value === 'string') return value;
    if (value !== null && typeof value === 'object' && 'uid' in value) {
      const target = objects[(value as { uid: number }).uid];
      if (typeof target === 'string') return target;
    }
  }
  return null;
}

/**
 * The words of an `attributedBody` blob (hex from SQLite), whichever archive
 * format it uses; null when there are none to be read.
 */
export function attributedBodyText(hex: string | null | undefined): string | null {
  const blob = hexToBytes(hex);
  if (blob === null) return null;
  const text =
    blob.toString('latin1', 0, 8) === 'bplist00'
      ? decodeKeyedArchiverText(blob)
      : decodeTypedstreamText(blob);
  if (text === null) return null;
  // U+FFFC is the object-replacement character an attachment leaves in the text.
  const cleaned = text.replace(/￼/g, '').trim();
  return cleaned === '' ? null : cleaned;
}
