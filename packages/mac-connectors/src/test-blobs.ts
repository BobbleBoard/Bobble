/**
 * Synthetic `attributedBody` blobs for the tests — never a real message.
 *
 * `typedstreamBlob` writes the byte layout macOS uses for an NSAttributedString
 * archived as a typedstream (header, the NSAttributedString / NSObject / NSString
 * class chain, the `+` type marker, the declared length, the UTF-8 bytes, then
 * the attribute run that follows the string); `keyedArchiverBlob` writes the
 * NSKeyedArchiver binary-plist variant. Both exist so the decoder is tested on
 * the shapes it meets, including the ones the common heuristic gets wrong
 * (emoji whose bytes contain 0x84/0x86, lengths of 128 bytes and more).
 */

/** The typedstream integer encoding of a length. */
function lengthBytes(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  if (n <= 0xffff) {
    const b = Buffer.alloc(3);
    b[0] = 0x81;
    b.writeUInt16LE(n, 1);
    return b;
  }
  const b = Buffer.alloc(5);
  b[0] = 0x82;
  b.writeUInt32LE(n, 1);
  return b;
}

export function typedstreamBlob(text: string, opts: { mutable?: boolean } = {}): Buffer {
  const utf8 = Buffer.from(text, 'utf8');
  const parts: Buffer[] = [
    Buffer.from([0x04, 0x0b]),
    Buffer.from('streamtyped', 'latin1'),
    Buffer.from([0x81, 0xe8, 0x03, 0x84, 0x01, 0x40, 0x84, 0x84, 0x84, 0x12]),
    Buffer.from('NSAttributedString', 'latin1'),
    Buffer.from([0x00, 0x84, 0x84, 0x08]),
    Buffer.from('NSObject', 'latin1'),
    Buffer.from([0x00, 0x85, 0x92, 0x84, 0x84, 0x84]),
  ];
  if (opts.mutable === true) {
    parts.push(Buffer.from([0x0f]), Buffer.from('NSMutableString', 'latin1'));
    parts.push(Buffer.from([0x01, 0x84, 0x84, 0x08]));
  } else {
    parts.push(Buffer.from([0x08]));
  }
  parts.push(
    Buffer.from('NSString', 'latin1'),
    Buffer.from([0x01, 0x94, 0x84, 0x01, 0x2b]),
    lengthBytes(utf8.length),
    utf8,
    // The attribute run after the string: these bytes must never leak into the text.
    Buffer.from([0x86, 0x84, 0x02, 0x69, 0x49, 0x01, 0x0b, 0x92, 0x84, 0x84, 0x84, 0x0c]),
    Buffer.from('NSDictionary', 'latin1'),
    Buffer.from([0x00, 0x94, 0x84, 0x01, 0x69, 0x01, 0x92, 0x84, 0x96, 0x96, 0x1d]),
    Buffer.from('__kIMMessagePartAttributeName', 'latin1'),
    Buffer.from([0x86, 0x92, 0x84, 0x84, 0x84, 0x08]),
    Buffer.from('NSNumber', 'latin1'),
    Buffer.from([0x00, 0x84, 0x84, 0x07]),
    Buffer.from('NSValue', 'latin1'),
    Buffer.from([0x00, 0x94, 0x84, 0x01, 0x2a, 0x84, 0x99, 0x99, 0x00, 0x86, 0x86, 0x86]),
  );
  return Buffer.concat(parts);
}

// ── a tiny bplist00 writer (strings, ints, uids, arrays, dicts) ─────────────

type Obj = string | number | { uid: number } | Obj[] | { [k: string]: Obj };

export function keyedArchiverBlob(text: string): Buffer {
  // $objects: [$null, {NS.string: uid 2, $class: uid 3}, text, {$classname: NSMutableString}]
  const root: Obj = {
    $archiver: 'NSKeyedArchiver',
    $objects: [
      '$null',
      { 'NS.string': { uid: 2 }, $class: { uid: 3 } },
      text,
      { $classname: 'NSMutableString' },
    ],
    $top: { root: { uid: 1 } },
    $version: 100000,
  };
  return writeBplist(root);
}

function writeBplist(root: Obj): Buffer {
  const objects: Buffer[] = [];
  const intern = (o: Obj): number => {
    const index = objects.length;
    objects.push(Buffer.alloc(0));
    objects[index] = encode(o);
    return index;
  };
  const sizeMarker = (kind: number, n: number): Buffer => {
    if (n < 15) return Buffer.from([(kind << 4) | n]);
    if (n < 256) return Buffer.from([(kind << 4) | 0x0f, 0x10, n]);
    const b = Buffer.from([(kind << 4) | 0x0f, 0x11, 0, 0]);
    b.writeUInt16BE(n, 2);
    return b;
  };
  function encode(o: Obj): Buffer {
    if (typeof o === 'string') {
      const ascii = [...o].every((c) => c.charCodeAt(0) < 0x80);
      if (ascii) return Buffer.concat([sizeMarker(0x5, o.length), Buffer.from(o, 'latin1')]);
      const u16 = Buffer.from(o, 'utf16le');
      u16.swap16();
      return Buffer.concat([sizeMarker(0x6, u16.length / 2), u16]);
    }
    if (typeof o === 'number') {
      const b = Buffer.alloc(5);
      b[0] = 0x12;
      b.writeUInt32BE(o, 1);
      return b;
    }
    if (Array.isArray(o)) {
      const refs = o.map((x) => intern(x));
      return Buffer.concat([sizeMarker(0xa, refs.length), Buffer.from(refs)]);
    }
    if ('uid' in o && typeof o.uid === 'number' && Object.keys(o).length === 1) {
      return Buffer.from([0x80, o.uid]);
    }
    const entries = Object.entries(o as Record<string, Obj>);
    const keys = entries.map(([k]) => intern(k));
    const values = entries.map(([, v]) => intern(v));
    return Buffer.concat([sizeMarker(0xd, entries.length), Buffer.from(keys), Buffer.from(values)]);
  }
  intern(root);
  const header = Buffer.from('bplist00', 'latin1');
  const offsets: number[] = [];
  let at = header.length;
  for (const o of objects) {
    offsets.push(at);
    at += o.length;
  }
  const offsetTable = Buffer.alloc(offsets.length * 2);
  offsets.forEach((o, i) => {
    offsetTable.writeUInt16BE(o, i * 2);
  });
  const trailer = Buffer.alloc(32);
  trailer[6] = 2; // offset int size
  trailer[7] = 1; // object ref size
  trailer.writeBigUInt64BE(BigInt(objects.length), 8);
  trailer.writeBigUInt64BE(0n, 16);
  trailer.writeBigUInt64BE(BigInt(at), 24);
  return Buffer.concat([header, ...objects, offsetTable, trailer]);
}
