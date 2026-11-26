import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createQuitPauser,
  QUIT_PAUSED_MAX_AGE_MS,
  quitPausedPath,
  takeQuitPaused,
  writeQuitPaused,
} from './quit-pause';

describe('the chat a quit paused', () => {
  let home: string;
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'quit-pause-'));
  });
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

  it('is written, then taken once', () => {
    writeQuitPaused({ sessionFile: '/s/a.jsonl', at: 1000 }, home);
    expect(takeQuitPaused(home, 2000)).toEqual({ sessionFile: '/s/a.jsonl', at: 1000 });
    expect(takeQuitPaused(home, 2000)).toBeNull();
    expect(fs.existsSync(quitPausedPath(home))).toBe(false);
  });

  it('an old or torn record is dropped', () => {
    writeQuitPaused({ sessionFile: '/s/a.jsonl', at: 0 }, home);
    expect(takeQuitPaused(home, QUIT_PAUSED_MAX_AGE_MS + 1)).toBeNull();
    fs.writeFileSync(quitPausedPath(home), '{"sessionFile":');
    expect(takeQuitPaused(home, 1)).toBeNull();
  });
});

describe('createQuitPauser', () => {
  it('resolves on the answer', async () => {
    const p = createQuitPauser(10_000);
    let done = false;
    const waiting = p
      .pause(() => true)
      .then(() => {
        done = true;
      });
    await Promise.resolve();
    expect(done).toBe(false);
    p.answer();
    await waiting;
    expect(done).toBe(true);
  });

  it('resolves after the cap when nobody answers, and at once with no window', async () => {
    vi.useFakeTimers();
    try {
      const p = createQuitPauser(1500);
      let done = false;
      void p
        .pause(() => true)
        .then(() => {
          done = true;
        });
      await vi.advanceTimersByTimeAsync(1499);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    await expect(createQuitPauser(1500).pause(() => false)).resolves.toBeUndefined();
  });
});
