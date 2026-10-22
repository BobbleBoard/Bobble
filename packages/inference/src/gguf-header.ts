/**
 * The key/value header of a GGUF file, read without touching the tensors.
 *
 * What it is for: a GGUF carries its chat template under
 * `tokenizer.chat_template`, and a model with no canonical base repo has no
 * other template to patch (see chat-template.ts). The header is read with one
 * open file handle in 1 MiB pages; the token vocabulary (an array of ~150k
 * strings, which precedes the template) makes it a few MB, never more.
 *
 * Format (GGUF v2/v3, little-endian): magic "GGUF", u32 version, u64 tensor
 * count, u64 kv count, then kv pairs of (string key, u32 type, value). Strings
 * are u64 length + bytes; arrays are u32 element type + u64 count + elements.
 */
import { open } from 'node:fs/promises';

const PAGE = 1 << 20;

class Cursor {
  private buf = Buffer.alloc(0);
  private bufStart = 0;
  pos = 0;
  constructor(
    private readonly handle: {
      read: (b: Buffer, o: number, l: number, p: number) => Promise<{ bytesRead: number }>;
    },
  ) {}

  private async ensure(n: number): Promise<void> {
    if (this.pos >= this.bufStart && this.pos + n <= this.bufStart + this.buf.length) return;
    const want = Math.max(PAGE, n);
    const fresh = Buffer.alloc(want);
    const { bytesRead } = await this.handle.read(fresh, 0, want, this.pos);
    if (bytesRead < n) throw new Error('gguf: header ended early');
    this.buf = fresh.subarray(0, bytesRead);
    this.bufStart = this.pos;
  }

  async u8(): Promise<number> {
    await this.ensure(1);
    return this.buf[this.pos++ - this.bufStart] as number;
  }
  async u32(): Promise<number> {
    await this.ensure(4);
    const v = this.buf.readUInt32LE(this.pos - this.bufStart);
    this.pos += 4;
    return v;
  }
  async u64(): Promise<number> {
    await this.ensure(8);
    const v = Number(this.buf.readBigUInt64LE(this.pos - this.bufStart));
    this.pos += 8;
    return v;
  }
  async skip(n: number): Promise<void> {
    this.pos += n;
  }
  async string(): Promise<string> {
    const len = await this.u64();
    await this.ensure(len);
    const s = this.buf.toString('utf8', this.pos - this.bufStart, this.pos - this.bufStart + len);
    this.pos += len;
    return s;
  }
}

/** GGUF value types → their fixed byte sizes (strings/arrays are variable). */
const SCALAR_SIZE: Record<number, number> = {
  0: 1, // uint8
  1: 1, // int8
  2: 2, // uint16
  3: 2, // int16
  4: 4, // uint32
  5: 4, // int32
  6: 4, // float32
  7: 1, // bool
  10: 8, // uint64
  11: 8, // int64
  12: 8, // float64
};
const T_STRING = 8;
const T_ARRAY = 9;

async function skipValue(c: Cursor, type: number): Promise<void> {
  if (type === T_STRING) {
    const len = await c.u64();
    await c.skip(len);
    return;
  }
  if (type === T_ARRAY) {
    const elem = await c.u32();
    const count = await c.u64();
    const size = SCALAR_SIZE[elem];
    if (size !== undefined) {
      await c.skip(size * count);
      return;
    }
    for (let i = 0; i < count; i++) await skipValue(c, elem);
    return;
  }
  const size = SCALAR_SIZE[type];
  if (size === undefined) throw new Error(`gguf: unknown value type ${type}`);
  await c.skip(size);
}

/**
 * The string values of `keys` from a GGUF's header (keys that are absent or not
 * strings are simply missing from the result). Stops as soon as every wanted
 * key has been seen.
 */
export async function readGgufStrings(
  path: string,
  keys: readonly string[],
): Promise<Record<string, string>> {
  const handle = await open(path, 'r');
  try {
    const c = new Cursor(handle);
    const magic = Buffer.alloc(4);
    await handle.read(magic, 0, 4, 0);
    if (magic.toString('latin1') !== 'GGUF') throw new Error('gguf: bad magic');
    c.pos = 4;
    const version = await c.u32();
    if (version < 2 || version > 3) throw new Error(`gguf: unsupported version ${version}`);
    await c.u64(); // tensor count
    const nkv = await c.u64();
    const out: Record<string, string> = {};
    const wanted = new Set(keys);
    for (let i = 0; i < nkv && wanted.size > 0; i++) {
      const key = await c.string();
      const type = await c.u32();
      if (wanted.has(key) && type === T_STRING) {
        out[key] = await c.string();
        wanted.delete(key);
      } else {
        await skipValue(c, type);
      }
    }
    return out;
  } finally {
    await handle.close();
  }
}

/** Read one scalar of a numeric GGUF type (bools as 0/1). */
async function readScalar(c: Cursor, type: number): Promise<number | undefined> {
  const size = SCALAR_SIZE[type];
  if (size === undefined) return undefined;
  const b = Buffer.alloc(size);
  for (let i = 0; i < size; i++) b[i] = await c.u8();
  switch (type) {
    case 0:
    case 7:
      return b.readUInt8(0);
    case 1:
      return b.readInt8(0);
    case 2:
      return b.readUInt16LE(0);
    case 3:
      return b.readInt16LE(0);
    case 4:
      return b.readUInt32LE(0);
    case 5:
      return b.readInt32LE(0);
    case 6:
      return b.readFloatLE(0);
    case 10:
      return Number(b.readBigUInt64LE(0));
    case 11:
      return Number(b.readBigInt64LE(0));
    case 12:
      return b.readDoubleLE(0);
    default:
      return undefined;
  }
}

/**
 * The NUMERIC values of `keys` — scalars as numbers, arrays of numbers or bools
 * as number arrays (bools 0/1). What the window sizing reads to know what a
 * token of context really costs (kv-cost.ts): layer count, KV heads (a scalar,
 * or one per layer), head sizes, the sliding window and which layers use it.
 */
export async function readGgufNumbers(
  path: string,
  keys: readonly string[],
): Promise<Record<string, number | number[]>> {
  const handle = await open(path, 'r');
  try {
    const c = new Cursor(handle);
    const magic = Buffer.alloc(4);
    await handle.read(magic, 0, 4, 0);
    if (magic.toString('latin1') !== 'GGUF') throw new Error('gguf: bad magic');
    c.pos = 4;
    const version = await c.u32();
    if (version < 2 || version > 3) throw new Error(`gguf: unsupported version ${version}`);
    await c.u64(); // tensor count
    const nkv = await c.u64();
    const out: Record<string, number | number[]> = {};
    const wanted = new Set(keys);
    for (let i = 0; i < nkv && wanted.size > 0; i++) {
      const key = await c.string();
      const type = await c.u32();
      if (!wanted.has(key)) {
        await skipValue(c, type);
        continue;
      }
      wanted.delete(key);
      if (type === T_ARRAY) {
        const elem = await c.u32();
        const count = await c.u64();
        if (SCALAR_SIZE[elem] === undefined || count > 4096) {
          for (let j = 0; j < count; j++) await skipValue(c, elem);
          continue;
        }
        const values: number[] = [];
        for (let j = 0; j < count; j++) values.push((await readScalar(c, elem)) ?? 0);
        out[key] = values;
      } else {
        const v = await readScalar(c, type);
        if (v === undefined) await skipValue(c, type);
        else out[key] = v;
      }
    }
    return out;
  } finally {
    await handle.close();
  }
}

/**
 * Every metadata KEY a GGUF's header declares, in order, without their values.
 *
 * What it is for: some builds are needed because of what a file SAYS rather than
 * what architecture it is. Ternary Bonsai declares `general.architecture =
 * qwen35`, which every llama.cpp knows, and carries `prism.hadamard.*` beside
 * it: the rotation only Prism ML's build applies. Upstream loads the F16 file of
 * the same model without complaint and generates nonsense, so the routing key
 * has to be the keys themselves (see llamacpp-variants.ts).
 */
export async function readGgufKeys(path: string): Promise<string[]> {
  const handle = await open(path, 'r');
  try {
    const c = new Cursor(handle);
    const magic = Buffer.alloc(4);
    await handle.read(magic, 0, 4, 0);
    if (magic.toString('latin1') !== 'GGUF') throw new Error('gguf: bad magic');
    c.pos = 4;
    const version = await c.u32();
    if (version < 2 || version > 3) throw new Error(`gguf: unsupported version ${version}`);
    await c.u64(); // tensor count
    const nkv = await c.u64();
    const keys: string[] = [];
    for (let i = 0; i < nkv; i++) {
      keys.push(await c.string());
      await skipValue(c, await c.u32());
    }
    return keys;
  } finally {
    await handle.close();
  }
}

/** The chat template a GGUF carries, or undefined when it has none. */
export async function ggufChatTemplate(path: string): Promise<string | undefined> {
  const kv = await readGgufStrings(path, ['tokenizer.chat_template']);
  const t = kv['tokenizer.chat_template'];
  return t !== undefined && t.length > 0 ? t : undefined;
}
