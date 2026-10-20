import { describe, expect, it } from 'vitest';
import { createServerPacer } from './server-pacer';

/** A manual clock: timers run only when advanced. */
function clock() {
  let now = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    set: (fn: () => void, ms: number) => {
      const id = ++seq;
      timers.set(id, { at: now + ms, fn });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clear: (t: ReturnType<typeof setTimeout>) => {
      timers.delete(t as unknown as number);
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (next === undefined || next[1].at > end) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    },
  };
}

describe('server pacer', () => {
  it('stops and continues the server in slices at the given share', () => {
    const c = clock();
    const signals: string[] = [];
    const pacer = createServerPacer({
      pid: () => 42,
      kill: (_pid, sig) => signals.push(sig),
      setTimer: c.set,
      clearTimer: c.clear,
      periodMs: 250,
    });
    pacer.setDuty(0.6);
    c.advance(990);
    // 250 ms slices → four STOP/CONT pairs in (just under) a second.
    expect(signals.filter((s) => s === 'SIGSTOP')).toHaveLength(4);
    expect(signals.filter((s) => s === 'SIGCONT').length).toBeGreaterThanOrEqual(3);
  });

  it('never leaves the server stopped when released mid-rest', () => {
    const c = clock();
    const signals: string[] = [];
    const pacer = createServerPacer({
      pid: () => 42,
      kill: (_pid, sig) => signals.push(sig),
      setTimer: c.set,
      clearTimer: c.clear,
    });
    pacer.setDuty(0.3);
    c.advance(10); // inside the first rest
    expect(signals.at(-1)).toBe('SIGSTOP');
    pacer.release();
    expect(signals.at(-1)).toBe('SIGCONT');
    c.advance(2000);
    expect(signals.at(-1)).toBe('SIGCONT');
    expect(pacer.duty()).toBe(1);
  });

  it('a share of 1 sends nothing at all', () => {
    const c = clock();
    const signals: string[] = [];
    const pacer = createServerPacer({
      pid: () => 42,
      kill: (_pid, sig) => signals.push(sig),
      setTimer: c.set,
      clearTimer: c.clear,
    });
    pacer.setDuty(1);
    c.advance(5000);
    expect(signals).toEqual([]);
  });
});
