import { describe, expect, it } from 'vitest';
import {
  afterFailedLoad,
  probeFromResponse,
  probeShowsFile,
  RETRY_CAP_MS,
  RETRY_EVERY_MS,
  retryDelay,
  retryUrl,
} from './media-load';

describe('reading what pd-file:// answered', () => {
  it('a refusal is the fence: the "9 B" picture was the word "forbidden"', () => {
    expect(probeFromResponse(403, null, '9')).toEqual({ kind: 'refused' });
  });

  it('a picture main cannot convert is refused for good', () => {
    expect(probeFromResponse(415, null, null)).toEqual({ kind: 'refused' });
  });

  it('no file is missing', () => {
    expect(probeFromResponse(404, null, '9')).toEqual({ kind: 'missing' });
  });

  it('a range answer carries the whole size', () => {
    expect(probeFromResponse(206, 'bytes 0-0/21504', '1')).toEqual({ kind: 'file', bytes: 21504 });
  });

  it('an empty file has no range to satisfy and says so in its length', () => {
    expect(probeFromResponse(200, null, '0')).toEqual({ kind: 'file', bytes: 0 });
  });

  it('a server error, or an answer with no size, is nothing learned', () => {
    expect(probeFromResponse(500, null, '10')).toEqual({ kind: 'unknown' });
    expect(probeFromResponse(200, null, null)).toEqual({ kind: 'unknown' });
  });
});

describe('after a failed load', () => {
  const first = { failures: 1, sinceFirstMs: 0 };

  it('a file the app will never serve leaves no card', () => {
    expect(afterFailedLoad({ ...first, probe: { kind: 'refused' } })).toEqual({ next: 'drop' });
  });

  it('a file that is not there leaves no card', () => {
    expect(afterFailedLoad({ ...first, probe: { kind: 'missing' } })).toEqual({ next: 'drop' });
  });

  it('a file that will not decode gets one more look — it may still be being written', () => {
    expect(afterFailedLoad({ ...first, probe: { kind: 'file', bytes: 0 } })).toEqual({
      next: 'retry',
      inMs: 1_000,
    });
    expect(afterFailedLoad({ ...first, probe: { kind: 'file', bytes: 4096 } })).toEqual({
      next: 'retry',
      inMs: 1_000,
    });
  });

  it('…and is dropped once its size stops changing: empty, or not a picture', () => {
    const second = { failures: 2, sinceFirstMs: 1_000 };
    expect(afterFailedLoad({ ...second, probe: { kind: 'file', bytes: 0 }, lastBytes: 0 })).toEqual(
      { next: 'drop' },
    );
    expect(afterFailedLoad({ ...second, probe: { kind: 'file', bytes: 9 }, lastBytes: 9 })).toEqual(
      { next: 'drop' },
    );
  });

  it('a file still growing is still being written: wait for it', () => {
    expect(
      afterFailedLoad({
        failures: 2,
        sinceFirstMs: 1_000,
        probe: { kind: 'file', bytes: 80_000 },
        lastBytes: 12_000,
      }),
    ).toEqual({ next: 'retry', inMs: 2_000 });
  });

  it('when nothing could be learned it keeps trying, on the ladder', () => {
    const unknown = { kind: 'unknown' } as const;
    const waits = [1, 2, 3, 4, 5, 6].map((failures) =>
      afterFailedLoad({ probe: unknown, failures, sinceFirstMs: 0 }),
    );
    expect(waits).toEqual([
      { next: 'retry', inMs: 1_000 },
      { next: 'retry', inMs: 2_000 },
      { next: 'retry', inMs: 5_000 },
      { next: 'retry', inMs: 10_000 },
      { next: 'retry', inMs: RETRY_EVERY_MS },
      { next: 'retry', inMs: RETRY_EVERY_MS },
    ]);
  });

  it('…for about five minutes, then the card is left out', () => {
    const unknown = { kind: 'unknown' } as const;
    expect(
      afterFailedLoad({ probe: unknown, failures: 12, sinceFirstMs: RETRY_CAP_MS - 40_000 }),
    ).toEqual({ next: 'retry', inMs: RETRY_EVERY_MS });
    expect(
      afterFailedLoad({ probe: unknown, failures: 13, sinceFirstMs: RETRY_CAP_MS - 10_000 }),
    ).toEqual({ next: 'drop' });
  });

  it('the whole ladder fits in the cap', () => {
    let at = 0;
    let failures = 0;
    for (;;) {
      failures += 1;
      const v = afterFailedLoad({ probe: { kind: 'unknown' }, failures, sinceFirstMs: at });
      if (v.next === 'drop') break;
      at += v.inMs;
    }
    expect(at).toBeLessThanOrEqual(RETRY_CAP_MS);
    expect(at).toBeGreaterThan(RETRY_CAP_MS - RETRY_EVERY_MS);
  });
});

describe('the pieces', () => {
  it('retry delays start at a second', () => {
    expect(retryDelay(1)).toBe(1_000);
    expect(retryDelay(0)).toBe(1_000);
    expect(retryDelay(40)).toBe(RETRY_EVERY_MS);
  });

  it('a clip, sound or mesh earns a card only with bytes to show', () => {
    expect(probeShowsFile({ kind: 'file', bytes: 2048 })).toBe(true);
    expect(probeShowsFile({ kind: 'file', bytes: 0 })).toBe(false);
    expect(probeShowsFile({ kind: 'missing' })).toBe(false);
    expect(probeShowsFile({ kind: 'unknown' })).toBe(false);
  });

  it('a retry is a new URL for the same file', () => {
    const src = 'pd-file://f/Users/a/x.png';
    expect(retryUrl(src, 0)).toBe(src);
    expect(retryUrl(src, 2)).toBe(`${src}?retry=2`);
    expect(retryUrl(`${src}?v=1`, 1)).toBe(`${src}?v=1&retry=1`);
  });
});
