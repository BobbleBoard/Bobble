import { describe, expect, it } from 'vitest';
import {
  INITIAL_PACE,
  LOW_POWER_MIN_TPS,
  MIN_DUTY,
  nextPace,
  sliceFor,
  speedFloor,
} from './thermal-pace.js';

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

/* The user (2026-10-22): "get spark / nanbeige to at least 30tps low power".
   MEASURED: Spark-X2.6 4B Q8_0 runs 53 tok/s unpaced, 16 at a 0.3 share. */
describe('low power keeps 30 tok/s', () => {
  it('the floor is the share that keeps 30 tok/s for this model', () => {
    expect(LOW_POWER_MIN_TPS).toBe(30);
    expect(speedFloor(53)).toBeCloseTo(0.57, 2);
    expect(speedFloor(120)).toBe(MIN_DUTY); // a fast model keeps the old floor
    expect(speedFloor(20)).toBe(1); // a slow one is never paused
    expect(speedFloor(undefined)).toBe(MIN_DUTY);
  });

  it('fans can push the share down to the speed floor, never under it', () => {
    const fans = { fanRpm: 2500, thermalState: 0, fanMin: 2317 };
    let s = { ...INITIAL_PACE, floor: speedFloor(53) };
    for (let i = 0; i < 40; i++) s = { ...nextPace(s, fans), floor: s.floor };
    expect(s.duty).toBeGreaterThanOrEqual(0.57);
  });

  it('a floor that rises lifts the share at once', () => {
    const quiet = { fanRpm: 0, thermalState: 0 };
    const s = nextPace({ duty: 0.3, ceiling: 1, calm: 0, cooldown: 0, floor: 0.6 }, quiet);
    expect(s.duty).toBeGreaterThanOrEqual(0.6);
  });

  it('serious heat still wins: the machine first', () => {
    const s = nextPace(
      { duty: 0.8, ceiling: 1, calm: 0, cooldown: 0, floor: 0.6 },
      { fanRpm: 5000, thermalState: 2 },
    );
    expect(s.duty).toBe(MIN_DUTY);
  });
});
