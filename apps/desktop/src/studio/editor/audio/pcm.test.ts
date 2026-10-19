import { describe, expect, it } from 'vitest';
import {
  audibleSpan,
  concat,
  decodeWav,
  durationOf,
  encodeWav,
  envelope,
  fade,
  framesOf,
  insertAt,
  isWavBytes,
  MICRO_FADE,
  matchChannels,
  peaks,
  poolPeaks,
  removeRange,
  type Sound,
  silence,
  slice,
  splice,
} from './pcm';

const RATE = 1000;

/** A constant level for `seconds`, so where a part came from is readable. */
function level(value: number, seconds: number, channels = 1): Sound {
  const n = Math.round(seconds * RATE);
  return {
    rate: RATE,
    channels: Array.from({ length: channels }, () => new Float32Array(n).fill(value)),
  };
}

function at(s: Sound, t: number, ch = 0): number {
  return s.channels[ch]?.[Math.round(t * s.rate)] ?? Number.NaN;
}

describe('WAV', () => {
  it('writes a 16-bit PCM file that reads back the same', () => {
    const s: Sound = {
      rate: 24_000,
      channels: [Float32Array.from([0, 0.5, -0.5, 1, -1]), Float32Array.from([0.25, 0, 0, 0, 0])],
    };
    const bytes = encodeWav(s);
    expect(isWavBytes(bytes)).toBe(true);
    expect(bytes.length).toBe(44 + 5 * 2 * 2);
    const back = decodeWav(bytes);
    expect(back.rate).toBe(24_000);
    expect(back.channels.length).toBe(2);
    expect(framesOf(back)).toBe(5);
    for (let i = 0; i < 5; i++) {
      expect(back.channels[0]?.[i]).toBeCloseTo(s.channels[0]?.[i] ?? 0, 3);
      expect(back.channels[1]?.[i]).toBeCloseTo(s.channels[1]?.[i] ?? 0, 3);
    }
  });

  it('clips what is over full scale instead of wrapping it', () => {
    const back = decodeWav(encodeWav({ rate: 8000, channels: [Float32Array.from([2, -3])] }));
    expect(back.channels[0]?.[0]).toBeCloseTo(1, 3);
    expect(back.channels[0]?.[1]).toBeCloseTo(-1, 3);
  });

  it('knows a WAV by its header, and refuses anything else', () => {
    expect(isWavBytes(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(() => decodeWav(new TextEncoder().encode('not a sound at all'))).toThrow();
  });
});

describe('slice, trim and fades', () => {
  it('cuts by time and keeps the rate', () => {
    const s = level(0.5, 2);
    const part = slice(s, 0.5, 1.25);
    expect(part.rate).toBe(RATE);
    expect(durationOf(part)).toBeCloseTo(0.75, 3);
  });

  it('fades in from silence and out to silence, smoothly', () => {
    const s = fade(level(1, 2), 0.5, 0.5);
    expect(at(s, 0)).toBeCloseTo(0, 3);
    expect(at(s, 0.25)).toBeCloseTo(0.5, 1);
    expect(at(s, 1)).toBe(1);
    expect(s.channels[0]?.[framesOf(s) - 1]).toBeCloseTo(0, 2);
    // A fade never makes it louder.
    expect(Math.max(...Array.from(s.channels[0] ?? []))).toBeLessThanOrEqual(1);
  });

  it('no fade leaves the sound as it was', () => {
    const s = fade(level(0.3, 1), 0, 0);
    expect(Array.from(s.channels[0] ?? []).every((v) => Math.abs(v - 0.3) < 1e-6)).toBe(true);
  });
});

describe('joins', () => {
  it('puts parts end to end with an exact length, gap included', () => {
    const joined = concat([level(0.2, 1), level(0.8, 0.5)], 0.25);
    expect(durationOf(joined)).toBeCloseTo(1.75, 3);
    expect(at(joined, 0.5)).toBeCloseTo(0.2, 5);
    expect(at(joined, 1.1)).toBe(0);
    expect(at(joined, 1.5)).toBeCloseTo(0.8, 5);
  });

  it('fades each side of a join for a few milliseconds, so it never clicks', () => {
    const joined = concat([level(1, 1), level(1, 1)]);
    const seam = Math.round(1 * RATE);
    expect(joined.channels[0]?.[seam - 1]).toBeLessThan(0.5);
    expect(joined.channels[0]?.[seam]).toBeLessThan(0.5);
    // …but only for a few milliseconds.
    const clear = seam + Math.ceil(MICRO_FADE * RATE) + 1;
    expect(joined.channels[0]?.[clear]).toBe(1);
  });

  it('does not fade the very start of a sound when the part before it is empty', () => {
    const joined = concat([level(1, 0), level(1, 1)]);
    expect(joined.channels[0]?.[0]).toBe(1);
  });

  it('joins mono to stereo by copying the mono out', () => {
    const joined = concat([level(0.5, 0.2), level(0.25, 0.2, 2)]);
    expect(joined.channels.length).toBe(2);
    expect(at(joined, 0.1, 1)).toBeCloseTo(0.5, 5);
  });

  it('refuses parts at different rates rather than playing one at the wrong speed', () => {
    expect(() => concat([level(1, 1), { rate: 2000, channels: [new Float32Array(10)] }])).toThrow();
  });

  it('averages stereo down to mono', () => {
    const mono = matchChannels(
      { rate: RATE, channels: [new Float32Array([1, 1]), new Float32Array([0, 0])] },
      1,
    );
    expect(Array.from(mono.channels[0] ?? [])).toEqual([0.5, 0.5]);
  });
});

describe('splice, insert, remove', () => {
  it('replaces a span and moves the rest by the difference', () => {
    const s = concat([level(0.1, 1), level(0.2, 1), level(0.3, 1)]);
    const out = splice(s, 1, 2, level(0.9, 1.5));
    expect(durationOf(out)).toBeCloseTo(3.5, 3);
    expect(at(out, 0.5)).toBeCloseTo(0.1, 5);
    expect(at(out, 1.75)).toBeCloseTo(0.9, 5);
    expect(at(out, 3)).toBeCloseTo(0.3, 5);
  });

  it('puts a pause in at a time', () => {
    const out = insertAt(level(0.5, 2), 1, silence(RATE, 0.5));
    expect(durationOf(out)).toBeCloseTo(2.5, 3);
    expect(at(out, 1.25)).toBe(0);
    expect(at(out, 2)).toBeCloseTo(0.5, 5);
  });

  it('takes a span out', () => {
    const out = removeRange(concat([level(0.1, 1), level(0.2, 1), level(0.3, 1)]), 1, 2);
    expect(durationOf(out)).toBeCloseTo(2, 3);
    expect(at(out, 1.5)).toBeCloseTo(0.3, 5);
  });
});

describe('the shape of a sound', () => {
  it('finds where a reading is not silence, with a little air each side', () => {
    const s = concat([silence(RATE, 0.5), level(0.6, 1), silence(RATE, 0.7)]);
    const span = audibleSpan(s, 0.02, 0.03);
    expect(span.start).toBeCloseTo(0.47, 2);
    expect(span.end).toBeCloseTo(1.53, 2);
  });

  it('peaks are normalised to the loudest part and show the quiet', () => {
    const s = concat([level(0.1, 1), silence(RATE, 1), level(0.4, 1)]);
    const p = peaks(s, 30);
    expect(p.length).toBe(30);
    expect(Math.max(...p)).toBe(1);
    expect(p[15]).toBe(0);
    expect(p[5]).toBeCloseTo(0.25, 2);
  });

  it('pools peaks down to bars, over a window of the sound', () => {
    const src = [0, 0.2, 1, 0.1, 0, 0, 0.5, 0.5];
    expect(poolPeaks(src, 4)).toEqual([0.2, 1, 0, 0.5]);
    expect(poolPeaks(src, 2, 0.5, 1)).toEqual([0, 0.5]);
  });

  it('measures loudness every frame', () => {
    const env = envelope(concat([level(0.5, 0.1), silence(RATE, 0.1)]), 0.01);
    expect(env.length).toBe(20);
    expect(env[2]).toBeCloseTo(0.5, 3);
    expect(env[15]).toBe(0);
  });
});
