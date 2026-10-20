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
});
