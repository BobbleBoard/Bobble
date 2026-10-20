import { describe, expect, it } from 'vitest';
import { INITIAL_PACE, MIN_DUTY, nextPace, sliceFor } from './thermal-pace.js';

const quiet = { fanRpm: 0, thermalState: 0 };
const fans = { fanRpm: 2320, thermalState: 0 };
const run = (state = INITIAL_PACE, readings: { fanRpm: number; thermalState: number }[]) =>
  readings.reduce(nextPace, state);

describe('nextPace — steer by the fans', () => {
  it('backs off hard when the fans come on, and remembers the share that did it', () => {
    const s = nextPace({ duty: 0.9, ceiling: 1, calm: 3, cooldown: 0 }, fans);
    expect(s.duty).toBeCloseTo(0.65);
    expect(s.ceiling).toBeCloseTo(0.85);
  });

  it('waits for the fans to spin down before backing off again', () => {
    const once = nextPace({ duty: 0.9, ceiling: 1, calm: 0, cooldown: 0 }, fans);
    const again = run(once, [fans, fans, fans]);
    expect(again.duty).toBe(once.duty);
  });

  it('creeps back up while quiet, but never past the learned ceiling', () => {
    const s = run({ duty: 0.5, ceiling: 0.7, calm: 0, cooldown: 0 }, Array(40).fill(quiet));
    expect(s.duty).toBeCloseTo(0.7);
  });

  it('tries the ceiling higher after a long quiet stretch (a cooler room)', () => {
    const s = run({ duty: 0.7, ceiling: 0.7, calm: 0, cooldown: 0 }, Array(40).fill(quiet));
    expect(s.ceiling).toBeCloseTo(0.75);
  });

  it('goes to the floor at once when the OS says serious, and never below it', () => {
    const s = nextPace(
      { duty: 1, ceiling: 1, calm: 0, cooldown: 3 },
      { fanRpm: 5000, thermalState: 2 },
    );
    expect(s.duty).toBe(MIN_DUTY);
    expect(run(s, Array(10).fill(fans)).duty).toBeGreaterThanOrEqual(MIN_DUTY);
  });

  it('starts below full, so a cold start is not the first thing that spins them', () => {
    expect(INITIAL_PACE.duty).toBeLessThan(1);
  });
});

describe('sliceFor', () => {
  it('splits a slice by the share', () => {
    expect(sliceFor(0.6, 250)).toEqual({ runMs: 150, restMs: 100 });
    expect(sliceFor(1)).toEqual({ runMs: 250, restMs: 0 });
  });
});

describe('nextPace — fans that are on for someone else', () => {
  const atMin = { fanRpm: 2320, thermalState: 0, fanMin: 2317 };
  const ramping = { fanRpm: 3200, thermalState: 0, fanMin: 2317 };

  it('after two minutes at the floor with the fans at minimum, climbs back toward 0.6', () => {
    const s = run({ duty: MIN_DUTY, ceiling: 0.35, calm: 0, cooldown: 0 }, Array(120).fill(atMin));
    expect(s.external).toBe(true);
    expect(s.duty).toBeCloseTo(0.6);
  });

  it('still backs off when the fans speed up past their minimum', () => {
    const external = { duty: 0.6, ceiling: 0.35, calm: 0, cooldown: 0, external: true };
    expect(nextPace(external, ramping).duty).toBeCloseTo(0.45);
  });

  it('ends the moment the fans go off', () => {
    const external = { duty: 0.6, ceiling: 0.35, calm: 0, cooldown: 0, external: true };
    expect(nextPace(external, { fanRpm: 0, thermalState: 0, fanMin: 2317 }).external).toBe(false);
  });
});
