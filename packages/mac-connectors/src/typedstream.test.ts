import { describe, expect, it } from 'vitest';
import { keyedArchiverBlob, typedstreamBlob } from './test-blobs.js';
import {
  attributedBodyText,
  decodeKeyedArchiverText,
  decodeTypedstreamText,
  hexToBytes,
} from './typedstream.js';

const hex = (b: Buffer) => b.toString('hex').toUpperCase();

describe('decodeTypedstreamText', () => {
  it('reads plain ASCII', () => {
    expect(decodeTypedstreamText(typedstreamBlob('See you at six'))).toBe('See you at six');
  });

  it('keeps emoji whose UTF-8 bytes contain 0x84 / 0x86 (the heuristic cut them)', () => {
    // U+1F604 is F0 9F 98 84; U+1F606 is F0 9F 98 86.
    const text = 'Done \u{1F604} and \u{1F606} too';
    expect(Buffer.from(text, 'utf8').includes(0x84)).toBe(true);
    expect(decodeTypedstreamText(typedstreamBlob(text))).toBe(text);
  });

  it('keeps accented text', () => {
    const text = 'Café crème, señor — à bientôt, Zoë';
    expect(decodeTypedstreamText(typedstreamBlob(text))).toBe(text);
  });

  it('reads the declared length exactly at 127, 128 and 300 bytes', () => {
    for (const n of [127, 128, 300]) {
      const text = 'a'.repeat(n);
      expect(decodeTypedstreamText(typedstreamBlob(text))).toBe(text);
    }
  });

  it('reads a length over 64 KB (int32)', () => {
    const text = 'xyz '.repeat(20_000);
    expect(Buffer.byteLength(text)).toBeGreaterThan(65_535);
    expect(decodeTypedstreamText(typedstreamBlob(text))).toBe(text);
  });

  it('reads an NSMutableString chain', () => {
    expect(decodeTypedstreamText(typedstreamBlob('mutable one', { mutable: true }))).toBe(
      'mutable one',
    );
  });

  it('returns null for garbage, a truncated stream, or bytes that are not UTF-8', () => {
    expect(decodeTypedstreamText(Buffer.from('not a stream at all'))).toBeNull();
    const whole = typedstreamBlob('this will be cut');
    expect(decodeTypedstreamText(whole.subarray(0, whole.indexOf('cut')))).toBeNull();
    const bad = typedstreamBlob('ab');
    const at = bad.indexOf(Buffer.from('ab'));
    bad[at] = 0xff; // a lone 0xFF is never UTF-8
    expect(decodeTypedstreamText(bad)).toBeNull();
  });
});

describe('decodeKeyedArchiverText (the bplist variant)', () => {
  it('reads NS.string through its uid', () => {
    expect(decodeKeyedArchiverText(keyedArchiverBlob('From a keyed archive'))).toBe(
      'From a keyed archive',
    );
  });
  it('reads non-ASCII strings (UTF-16 in the plist)', () => {
    expect(decodeKeyedArchiverText(keyedArchiverBlob('Grüße \u{1F604}'))).toBe('Grüße \u{1F604}');
  });
  it('is null for a plist with no NS.string', () => {
    expect(
      decodeKeyedArchiverText(Buffer.from('bplist00 nonsense that is long enough to parse')),
    ).toBeNull();
  });
});

describe('attributedBodyText', () => {
  it('takes the hex SQLite gives and picks the format', () => {
    expect(attributedBodyText(hex(typedstreamBlob('hello')))).toBe('hello');
    expect(attributedBodyText(hex(keyedArchiverBlob('hi there')))).toBe('hi there');
  });
  it('drops the attachment placeholder character and is null when nothing is left', () => {
    expect(attributedBodyText(hex(typedstreamBlob('￼ look ￼')))).toBe('look');
    expect(attributedBodyText(hex(typedstreamBlob('￼')))).toBeNull();
  });
  it('is null for empty, odd-length or non-hex input', () => {
    expect(attributedBodyText(null)).toBeNull();
    expect(attributedBodyText('')).toBeNull();
    expect(attributedBodyText('ABC')).toBeNull();
    expect(hexToBytes('zz')).toBeNull();
  });
});
