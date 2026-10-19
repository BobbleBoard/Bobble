/**
 * SOUND AS NUMBERS — the Audio editor's trim, fades, split, join, pauses and
 * splices, with no Web Audio and no IPC, so every one of them can be pinned by
 * a test.
 *
 * None of these needs a model. The window decodes a take into PCM (Web Audio's
 * `decodeAudioData`, in audio-ops.ts), these functions cut and join the
 * samples, and `encodeWav` hands main a file to keep (`editor:save-sound`), so
 * an edit is a real version with a real path, like a generated take.
 *
 * Every sound here is at one rate: audio-ops decodes everything at EDIT_RATE,
 * so a cloned voice at 24 kHz and a music bed at 44.1 kHz can be joined
 * without a resampler of our own. Channels are matched by `matchChannels`
 * (mono copied out to stereo, or stereo averaged down).
 *
 * Joins never click: every cut gets a few milliseconds of fade on each side
 * (`MICRO_FADE`), short enough to be inaudible on speech and music alike, and
 * applied in place so a join adds no length and every time the editor knows
 * (a sentence's span, a clip's edges) stays exact.
 */

/** A decoded sound: one Float32Array per channel, all the same length. */
export interface Sound {
  readonly rate: number;
  readonly channels: readonly Float32Array[];
}

/** The rate everything is decoded at, so any two sounds can be joined. */
export const EDIT_RATE = 44_100;

/** The fade on each side of a cut, in seconds: no click, no audible dip. */
export const MICRO_FADE = 0.006;

export function framesOf(s: Sound): number {
  return s.channels[0]?.length ?? 0;
}

export function durationOf(s: Sound): number {
  return s.rate > 0 ? framesOf(s) / s.rate : 0;
}

/** A time in seconds → a frame index inside the sound. */
export function frameAt(s: Sound, t: number): number {
  const f = Math.round((Number.isFinite(t) ? t : 0) * s.rate);
  return Math.max(0, Math.min(framesOf(s), f));
}

export function silence(rate: number, seconds: number, channelCount = 1): Sound {
  const n = Math.max(0, Math.round(seconds * rate));
  return {
    rate,
    channels: Array.from({ length: Math.max(1, channelCount) }, () => new Float32Array(n)),
  };
}

/** The part from `t0` to `t1` seconds, copied. */
export function slice(s: Sound, t0: number, t1: number): Sound {
  const a = frameAt(s, Math.min(t0, t1));
  const b = frameAt(s, Math.max(t0, t1));
  return { rate: s.rate, channels: s.channels.map((c) => c.slice(a, b)) };
}

/** The same sound with `n` channels: mono copied out, or several averaged to one. */
export function matchChannels(s: Sound, n: number): Sound {
  const have = s.channels.length;
  if (have === n || have === 0) return s;
  const len = framesOf(s);
  if (n === 1) {
    const mono = new Float32Array(len);
    for (const c of s.channels)
      for (let i = 0; i < len; i++) mono[i] = (mono[i] ?? 0) + (c[i] ?? 0) / have;
    return { rate: s.rate, channels: [mono] };
  }
  const out: Float32Array[] = [];
  for (let k = 0; k < n; k++) out.push((s.channels[k % have] ?? new Float32Array(len)).slice());
  return { rate: s.rate, channels: out };
}

/** Fade the first and last few milliseconds of a part, in place. */
function microFade(
  channels: readonly Float32Array[],
  rate: number,
  start: boolean,
  end: boolean,
): void {
  const n = Math.round(MICRO_FADE * rate);
  for (const c of channels) {
    const m = Math.min(n, Math.floor(c.length / 2));
    for (let i = 0; i < m; i++) {
      const g = i / m;
      if (start) c[i] = (c[i] ?? 0) * g;
      if (end) c[c.length - 1 - i] = (c[c.length - 1 - i] ?? 0) * g;
    }
  }
}

/**
 * Parts end to end, optionally with `gap` seconds of silence between each two.
 * All at one rate; the widest channel count wins. Each join is micro-faded.
 */
export function concat(parts: readonly Sound[], gap = 0): Sound {
  /* An empty part adds nothing — and must not count as a join, or the part
     after it would be faded in at the very start of the sound. */
  const live = parts.filter((p) => framesOf(p) > 0);
  const first = live[0];
  if (first === undefined) {
    const any = parts[0];
    return silence(any?.rate ?? EDIT_RATE, 0, any?.channels.length ?? 1);
  }
  const rate = first.rate;
  for (const p of live) {
    if (p.rate !== rate)
      throw new Error('These sounds are at different rates and cannot be joined.');
  }
  const n = Math.max(...live.map((p) => p.channels.length));
  const gapFrames = Math.max(0, Math.round(gap * rate));
  if (live.length === 1) return matchChannels(first, n);
  const total =
    live.reduce((sum, p) => sum + framesOf(p), 0) + gapFrames * Math.max(0, live.length - 1);
  const out = Array.from({ length: n }, () => new Float32Array(total));
  let at = 0;
  live.forEach((p, idx) => {
    const m = matchChannels(p, n);
    const copy = m.channels.map((c) => c.slice());
    microFade(copy, rate, idx > 0, idx < live.length - 1);
    for (let k = 0; k < n; k++) out[k]?.set(copy[k] ?? new Float32Array(0), at);
    at += framesOf(p);
    if (idx < live.length - 1) at += gapFrames;
  });
  return { rate, channels: out };
}

/**
 * Fade in over `inSec` and out over `outSec` — a raised-cosine curve, which
 * starts and lands without a corner (a straight line audibly "switches on").
 */
export function fade(s: Sound, inSec: number, outSec: number): Sound {
  const len = framesOf(s);
  const a = Math.min(len, Math.max(0, Math.round(inSec * s.rate)));
  const b = Math.min(len, Math.max(0, Math.round(outSec * s.rate)));
  const channels = s.channels.map((c) => {
    const out = c.slice();
    for (let i = 0; i < a; i++) out[i] = (out[i] ?? 0) * curve(i / a);
    for (let i = 0; i < b; i++) out[len - 1 - i] = (out[len - 1 - i] ?? 0) * curve(i / b);
    return out;
  });
  return { rate: s.rate, channels };
}

function curve(x: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
}

/** Replace `t0`..`t1` with `insert`. Lengths follow exactly: the rest moves by the difference. */
export function splice(s: Sound, t0: number, t1: number, insert: Sound): Sound {
  const a = Math.min(t0, t1);
  const b = Math.max(t0, t1);
  return concat([slice(s, 0, a), insert, slice(s, b, durationOf(s) + 1)]);
}

/** `insert` placed at `t`; what was after `t` follows it. */
export function insertAt(s: Sound, t: number, insert: Sound): Sound {
  return concat([slice(s, 0, t), insert, slice(s, t, durationOf(s) + 1)]);
}

/** The sound without `t0`..`t1`. */
export function removeRange(s: Sound, t0: number, t1: number): Sound {
  const a = Math.min(t0, t1);
  const b = Math.max(t0, t1);
  return concat([slice(s, 0, a), slice(s, b, durationOf(s) + 1)]);
}

/**
 * The span of a sound that is not silence: its first and last frames above
 * `level` of its own loudest sample, with `pad` seconds kept each side. A new
 * reading of a sentence is trimmed to this before it is spliced in, so the
 * pauses between sentences stay the original's.
 */
export function audibleSpan(
  s: Sound,
  level = 0.02,
  pad = 0.03,
): { readonly start: number; readonly end: number } {
  const len = framesOf(s);
  let peak = 0;
  for (const c of s.channels)
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(c[i] ?? 0));
  if (peak <= 0 || len === 0) return { start: 0, end: durationOf(s) };
  const floor = peak * level;
  let first = -1;
  let last = -1;
  for (let i = 0; i < len; i++) {
    let v = 0;
    for (const c of s.channels) v = Math.max(v, Math.abs(c[i] ?? 0));
    if (v >= floor) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return { start: 0, end: durationOf(s) };
  return {
    start: Math.max(0, first / s.rate - pad),
    end: Math.min(durationOf(s), (last + 1) / s.rate + pad),
  };
}

/**
 * The loudest sample in each of `buckets` equal parts, 0..1 — normalised to
 * the loudest bucket, because a waveform is read for its SHAPE (a quiet take
 * should still show where its words are). An all-silent sound is all zeros.
 */
export function peaks(s: Sound, buckets: number): number[] {
  const len = framesOf(s);
  const n = Math.max(1, Math.floor(buckets));
  const out = new Array<number>(n).fill(0);
  if (len === 0) return out;
  for (let b = 0; b < n; b++) {
    const a = Math.floor((b * len) / n);
    const z = Math.max(a + 1, Math.floor(((b + 1) * len) / n));
    let p = 0;
    for (const c of s.channels) {
      for (let i = a; i < z && i < len; i++) {
        const v = Math.abs(c[i] ?? 0);
        if (v > p) p = v;
      }
    }
    out[b] = p;
  }
  const max = Math.max(...out);
  return max > 0 ? out.map((p) => p / max) : out;
}

/** Bucket peaks pooled down to fewer bars (each bar the loudest of its share). */
export function poolPeaks(source: readonly number[], bars: number, from = 0, to = 1): number[] {
  const n = Math.max(1, Math.floor(bars));
  const len = source.length;
  const out = new Array<number>(n).fill(0);
  if (len === 0) return out;
  const lo = Math.max(0, Math.min(1, from)) * len;
  const hi = Math.max(0, Math.min(1, to)) * len;
  for (let b = 0; b < n; b++) {
    const a = Math.floor(lo + ((hi - lo) * b) / n);
    const z = Math.max(a + 1, Math.floor(lo + ((hi - lo) * (b + 1)) / n));
    let p = 0;
    for (let i = a; i < z && i < len; i++) p = Math.max(p, source[i] ?? 0);
    out[b] = p;
  }
  return out;
}

/** Loudness every `frameSec` seconds (RMS of all channels), for finding the pauses. */
export function envelope(s: Sound, frameSec = 0.01): Float32Array {
  const len = framesOf(s);
  const hop = Math.max(1, Math.round(frameSec * s.rate));
  const n = Math.ceil(len / hop);
  const out = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let sum = 0;
    let count = 0;
    for (const c of s.channels) {
      for (let i = f * hop; i < Math.min(len, (f + 1) * hop); i++) {
        const v = c[i] ?? 0;
        sum += v * v;
        count += 1;
      }
    }
    out[f] = count > 0 ? Math.sqrt(sum / count) : 0;
  }
  return out;
}

// ── WAV ────────────────────────────────────────────────────────────────────

/** A 16-bit PCM WAV of the sound — what every edit is kept as. */
export function encodeWav(s: Sound): Uint8Array {
  const channels = Math.max(1, s.channels.length);
  const frames = framesOf(s);
  const bytesPerSample = 2;
  const dataBytes = frames * channels * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const ascii = (at: number, text: string): void => {
    for (let i = 0; i < text.length; i++) v.setUint8(at + i, text.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, channels, true);
  v.setUint32(24, s.rate, true);
  v.setUint32(28, s.rate * channels * bytesPerSample, true);
  v.setUint16(32, channels * bytesPerSample, true);
  v.setUint16(34, 16, true);
  ascii(36, 'data');
  v.setUint32(40, dataBytes, true);
  let at = 44;
  for (let i = 0; i < frames; i++) {
    for (let k = 0; k < channels; k++) {
      const x = Math.max(-1, Math.min(1, s.channels[k]?.[i] ?? 0));
      v.setInt16(at, x < 0 ? Math.round(x * 0x8000) : Math.round(x * 0x7fff), true);
      at += 2;
    }
  }
  return new Uint8Array(buf);
}

/** "RIFF....WAVE" — what a save may write and nothing else. */
export function isWavBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const tag = (at: number): string => String.fromCharCode(...bytes.slice(at, at + 4));
  return tag(0) === 'RIFF' && tag(8) === 'WAVE';
}

/**
 * Read a PCM or float WAV (8/16/24/32-bit integer, 32-bit float). The window
 * decodes with Web Audio; this is for tests and for files the editor wrote.
 */
export function decodeWav(bytes: Uint8Array): Sound {
  if (!isWavBytes(bytes)) throw new Error('Not a WAV file.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 12;
  let format = 0;
  let channels = 0;
  let rate = 0;
  let bits = 0;
  let data: { start: number; size: number } | null = null;
  while (at + 8 <= bytes.length) {
    const id = String.fromCharCode(...bytes.slice(at, at + 4));
    const size = v.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ') {
      format = v.getUint16(body, true);
      channels = v.getUint16(body + 2, true);
      rate = v.getUint32(body + 4, true);
      bits = v.getUint16(body + 14, true);
      if (format === 0xfffe && size >= 26) format = v.getUint16(body + 24, true);
    } else if (id === 'data') {
      data = { start: body, size: Math.min(size, bytes.length - body) };
    }
    at = body + size + (size % 2);
  }
  if (data === null || channels === 0 || rate === 0)
    throw new Error('This WAV has no sound in it.');
  const step = bits / 8;
  const frames = Math.floor(data.size / (step * channels));
  const out = Array.from({ length: channels }, () => new Float32Array(frames));
  let p = data.start;
  for (let i = 0; i < frames; i++) {
    for (let k = 0; k < channels; k++) {
      let x = 0;
      if (format === 3 && bits === 32) x = v.getFloat32(p, true);
      else if (bits === 8) x = (v.getUint8(p) - 128) / 128;
      else if (bits === 16) x = v.getInt16(p, true) / 0x8000;
      else if (bits === 24) {
        const raw = v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16);
        x = raw / 0x800000;
      } else if (bits === 32) x = v.getInt32(p, true) / 0x80000000;
      const ch = out[k];
      if (ch !== undefined) ch[i] = x;
      p += step;
    }
  }
  return { rate, channels: out };
}
