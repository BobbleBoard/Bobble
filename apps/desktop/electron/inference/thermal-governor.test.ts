import { describe, expect, it } from 'vitest';
import { startThermalGovernor } from './thermal-governor';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('thermal governor', () => {
  it('paces only while working in low power, and releases when idle', async () => {
    const applied: number[] = [];
    let busy = true;
    const stop = startThermalGovernor({
      enabled: () => true,
      busy: () => busy,
      read: async () => ({ fanRpm: 0, thermalState: 0 }),
      apply: (d) => applied.push(d),
      everyMs: 60_000,
    });
    await flush();
    expect(applied.at(-1)).toBeLessThan(1); // starts below full
    busy = false;
    stop();
    expect(applied.at(-1)).toBe(1);
  });

  it('never touches the server outside low power', async () => {
    const applied: number[] = [];
    const stop = startThermalGovernor({
      enabled: () => false,
      busy: () => true,
      read: async () => ({ fanRpm: 3000, thermalState: 0 }),
      apply: (d) => applied.push(d),
      everyMs: 60_000,
    });
    await flush();
    stop();
    expect(applied).toEqual([]);
  });

  /* The user (2026-10-22): "at least 30tps low power". A reply measured at
     16 tok/s while the server ran 30% of the time means 53 unpaced, so the
     share may not go under 0.57 however the fans read. */
  it('learns the speed floor from the measured tok/s and holds the share above it', async () => {
    const applied: number[] = [];
    let tps: number | null = null;
    const ticker: { run: (() => Promise<void>) | null } = { run: null };
    const realSetInterval = globalThis.setInterval;
    globalThis.setInterval = ((fn: () => void) => {
      ticker.run = async () => {
        fn();
        await flush();
        await flush();
      };
      return { unref() {} } as unknown as ReturnType<typeof setInterval>;
    }) as typeof setInterval;
    try {
      const stop = startThermalGovernor({
        enabled: () => true,
        busy: () => true,
        read: async () => ({ fanRpm: 2600, thermalState: 0, fanMin: 2317 }),
        apply: (d) => applied.push(d),
        tps: () => tps,
      });
      await flush();
      for (let i = 0; i < 12; i++) await ticker.run?.();
      // The fans have driven the share to the old floor.
      expect(applied.at(-1)).toBeLessThan(0.5);
      tps = (applied.at(-1) ?? 0.3) * 53;
      for (let i = 0; i < 3; i++) await ticker.run?.();
      expect(applied.at(-1)).toBeGreaterThanOrEqual(0.57);
      stop();
    } finally {
      globalThis.setInterval = realSetInterval;
    }
  });
});
