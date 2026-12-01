import { describe, expect, it } from 'vitest';
import { isDriven, watchDriver } from './driver-watch';

/** A fake clock: `tick()` runs every interval once, `fire()` runs the grace timer. */
function harness(opts: { env?: Record<string, string>; debugPort?: string | null; ppid: number }) {
  let ppid = opts.ppid;
  const ticks: Array<() => void> = [];
  const timers: Array<() => void> = [];
  const calls: string[] = [];
  const stop = watchDriver({
    env: opts.env ?? { PI_E2E: '1' },
    debugPort: opts.debugPort ?? null,
    ppid: () => ppid,
    quit: () => calls.push('quit'),
    exit: (code) => calls.push(`exit ${code}`),
    log: () => {},
    every: (fn) => {
      ticks.push(fn);
      return () => ticks.splice(ticks.indexOf(fn), 1);
    },
    after: (fn) => void timers.push(fn),
  });
  return {
    calls,
    stop,
    watching: () => ticks.length > 0,
    setParent: (pid: number) => {
      ppid = pid;
    },
    tick: () => {
      for (const fn of [...ticks]) fn();
    },
    fire: () => {
      for (const fn of timers.splice(0)) fn();
    },
  };
}

describe('isDriven', () => {
  it('is a probe (PI_E2E=1) or a Playwright launch (debug port 0)', () => {
    expect(isDriven({ PI_E2E: '1' }, null)).toBe(true);
    expect(isDriven({}, '0')).toBe(true);
  });
  it('is never the app a person runs, even with a debug port of their own', () => {
    expect(isDriven({}, null)).toBe(false);
    expect(isDriven({}, '9222')).toBe(false);
    expect(isDriven({ PI_E2E: '0' }, null)).toBe(false);
  });
});

describe('watchDriver', () => {
  it('quits once the driver is gone, and exits if the quit does not finish', () => {
    const h = harness({ ppid: 70355 });
    h.tick();
    expect(h.calls).toEqual([]);
    h.setParent(1); // the probe was SIGKILLed: launchd adopts the app
    h.tick();
    expect(h.calls).toEqual(['quit']);
    expect(h.watching()).toBe(false);
    h.fire();
    expect(h.calls).toEqual(['quit', 'exit 0']);
  });

  it('quits once, however many ticks follow', () => {
    const h = harness({ ppid: 500 });
    h.setParent(1);
    h.tick();
    h.tick();
    expect(h.calls).toEqual(['quit']);
  });

  it('never watches an app launched by launchd, or one nobody drives', () => {
    expect(harness({ ppid: 1 }).watching()).toBe(false);
    expect(harness({ env: {}, ppid: 4321 }).watching()).toBe(false);
  });

  it('watches a Playwright launch without PI_E2E', () => {
    const h = harness({ env: {}, debugPort: '0', ppid: 4321 });
    h.setParent(1);
    h.tick();
    expect(h.calls).toEqual(['quit']);
  });

  it('does nothing after it is stopped', () => {
    const h = harness({ ppid: 4321 });
    h.stop();
    h.setParent(1);
    h.tick();
    expect(h.calls).toEqual([]);
  });
});
