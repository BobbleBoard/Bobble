/**
 * A REQUEST WAITS AS LONG AS THE APP HOLDS THE MODEL PARKED — and says so when
 * the hold outlasts even that. MEASURED 2026-10-09 (the FLIP Fluids test, run
 * 9): the memory guard parked the 27B between two of a live turn's requests;
 * the request gave up after its three minutes and the turn died with "the model
 * engine was not running" while the guard was still holding the model.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENGINE_HELD_MESSAGE, type EngineHold, readEngineHold } from './engine-held.js';
import { createFetchWhenBack } from './stream.js';

const refused = (): Error => {
  const err = new TypeError('fetch failed');
  (err as { cause?: unknown }).cause = Object.assign(new Error('connect ECONNREFUSED'), {
    code: 'ECONNREFUSED',
  });
  return err;
};

/** A server that refuses until `upAt` (ms after the first call), then answers. */
function server(upAfterMs: number) {
  let first: number | null = null;
  const fetchImpl = (async (url: string) => {
    first ??= Date.now();
    if (Date.now() - first < upAfterMs) throw refused();
    return { ok: true, status: 200, url: String(url) } as unknown as Response;
  }) as unknown as typeof fetch;
  return fetchImpl;
}

const opts = (held: () => EngineHold, waitMs: number, heldMaxMs: number) => ({
  waitMs,
  pollMs: 5,
  healthFor: (u: string) => `${u}/health`,
  held,
  heldMaxMs,
});

describe('a request waits for a model the app holds parked', () => {
  it('waits past the plain wait while the app says the model is parked', async () => {
    const f = createFetchWhenBack(
      server(150),
      opts(() => ({ parked: true, reason: 'memory' }), 30, 2000),
    );
    const res = await f('http://127.0.0.1:1/v1/chat/completions');
    expect(res.ok).toBe(true);
  });

  it('without a hold, gives up after the plain wait with the original error', async () => {
    const f = createFetchWhenBack(
      server(10_000),
      opts(() => ({ parked: false }), 30, 2000),
    );
    await expect(f('http://127.0.0.1:1/v1/chat/completions')).rejects.toThrow('fetch failed');
  });

  it('a hold that outlasts the longest wait ends in words, not "fetch failed"', async () => {
    const f = createFetchWhenBack(
      server(10_000),
      opts(() => ({ parked: true, reason: 'memory' }), 20, 60),
    );
    await expect(f('http://127.0.0.1:1/v1/chat/completions')).rejects.toThrow(ENGINE_HELD_MESSAGE);
  });
});

describe('readEngineHold', () => {
  it('reads the app’s file, and anything missing or broken is "not held"', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'engine-held-'));
    const file = path.join(dir, 'engine-state.json');
    expect(readEngineHold(file)).toEqual({ parked: false });
    writeFileSync(file, JSON.stringify({ parked: true, reason: 'memory' }));
    expect(readEngineHold(file)).toEqual({ parked: true, reason: 'memory' });
    writeFileSync(file, '{}');
    expect(readEngineHold(file)).toEqual({ parked: false });
    writeFileSync(file, 'not json');
    expect(readEngineHold(file)).toEqual({ parked: false });
    expect(readEngineHold('')).toEqual({ parked: false });
  });
});
