import { describe, expect, it } from 'vitest';
import {
  ORBIT_PERIOD_MS,
  ORBIT_SWING,
  orbitLight,
  orbitTheta,
  PLANET_HOME,
  PLANET_L1,
  paintPlanet,
  planetCellsFor,
  planetLattice,
  planetMarks,
  planetSpecFor,
} from './planet-model.ts';

describe('the loader never stops', () => {
  it('turns forward at every step of the loop, never below (1 - swing) of the mean speed', () => {
    const mean = 360 / ORBIT_PERIOD_MS;
    let prev = orbitTheta(0);
    for (let ms = 1; ms <= ORBIT_PERIOD_MS * 2; ms++) {
      const now = orbitTheta(ms);
      const speed = now - prev;
      expect(speed).toBeGreaterThan(0);
      expect(speed).toBeGreaterThanOrEqual(mean * (1 - ORBIT_SWING) - 1e-9);
      expect(speed).toBeLessThanOrEqual(mean * (1 + ORBIT_SWING) + 1e-9);
      prev = now;
    }
  });

  it('starts on the mark and comes round to it once a period, with no seam', () => {
    expect(orbitTheta(0)).toBeCloseTo(PLANET_HOME.theta, 9);
    expect(orbitTheta(ORBIT_PERIOD_MS)).toBeCloseTo(PLANET_HOME.theta + 360, 9);
    // the speed at the seam is the same on both sides (the loop is smooth)
    const before = orbitTheta(ORBIT_PERIOD_MS) - orbitTheta(ORBIT_PERIOD_MS - 1);
    const after = orbitTheta(ORBIT_PERIOD_MS + 1) - orbitTheta(ORBIT_PERIOD_MS);
    expect(Math.abs(before - after)).toBeLessThan(1e-3);
    expect(orbitLight(0)).toEqual(PLANET_HOME);
  });

  it('is slowest at the mark and fastest half a turn later', () => {
    const speedAt = (ms: number) => orbitTheta(ms + 0.5) - orbitTheta(ms - 0.5);
    expect(speedAt(ORBIT_PERIOD_MS / 2)).toBeGreaterThan(speedAt(0) * 5);
  });
});

describe('the mark', () => {
  const centroid = (size: number) => {
    const spec = planetSpecFor(size);
    const marks = planetMarks(planetLattice(planetCellsFor(size), spec), PLANET_HOME, spec);
    const lit = marks.filter((m) => m.ink > 0.8);
    return {
      lit: lit.length,
      x: lit.reduce((s, m) => s + m.x, 0) / lit.length,
      y: lit.reduce((s, m) => s + m.y, 0) / lit.length,
      marks,
      spec,
    };
  };

  it('is lit from the upper left at every size', () => {
    for (const size of [12, 16, 20, 24, 32, 44, 96, 200]) {
      const c = centroid(size);
      expect(c.lit, `${size}px`).toBeGreaterThan(0);
      expect(c.x, `${size}px`).toBeLessThan(0.5);
      expect(c.y, `${size}px`).toBeLessThan(0.5);
    }
  });

  it('has no specks: every whole cell keeps at least the deep floor, inks in 0..1', () => {
    for (const size of [12, 24, 44, 96]) {
      const spec = planetSpecFor(size);
      const lattice = planetLattice(planetCellsFor(size), spec);
      for (let ms = 0; ms < ORBIT_PERIOD_MS; ms += 90) {
        const marks = planetMarks(lattice, orbitLight(ms), spec);
        marks.forEach((m, i) => {
          const cell = lattice.cells[i];
          if (cell !== undefined && cell.cov >= spec.covFull) {
            expect(m.side).toBeGreaterThanOrEqual(spec.deepFloor - 1e-9);
          }
          expect(m.ink).toBeGreaterThanOrEqual(0);
          expect(m.ink).toBeLessThanOrEqual(1);
          expect(m.radius).toBeLessThanOrEqual(m.side / 2 + 1e-9);
        });
      }
    }
  });

  it('gets heavier as it gets smaller (optical sizes)', () => {
    expect(planetSpecFor(12).floor).toBeGreaterThan(planetSpecFor(24).floor);
    expect(planetSpecFor(24).floor).toBeGreaterThan(planetSpecFor(96).floor);
    expect(planetSpecFor(96)).toBe(PLANET_L1);
  });

  it('is a round planet of 21 cells at 12 px (5 across, no corners)', () => {
    expect(planetCellsFor(12, 2)).toBe(5);
    expect(planetLattice(5, planetSpecFor(12)).cells).toHaveLength(21);
  });

  it('keeps at least 3 device px a cell on a 1x screen', () => {
    expect(planetCellsFor(12, 1)).toBe(4);
    expect(planetCellsFor(96, 1)).toBe(11);
  });
});

describe('painting', () => {
  it('puts every small mark on whole pixels, centred on its cell', () => {
    const rects: Array<[number, number, number, number]> = [];
    const ctx = {
      fillStyle: '',
      globalAlpha: 1,
      beginPath: () => {},
      fill: () => {},
      roundRect: (x: number, y: number, w: number, h: number) => {
        rects.push([x, y, w, h]);
      },
    } as unknown as Parameters<typeof paintPlanet>[0];
    const spec = planetSpecFor(12);
    const lattice = planetLattice(5, spec);
    for (let ms = 0; ms < ORBIT_PERIOD_MS; ms += 120) {
      rects.length = 0;
      paintPlanet(ctx, 24, 5, planetMarks(lattice, orbitLight(ms), spec), '#fff');
      expect(rects.length).toBe(21);
      for (const [x, y, w, h] of rects) {
        expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
        expect(Number.isInteger(w) && w === h).toBe(true);
        expect(w).toBeGreaterThanOrEqual(2);
      }
    }
  });
});
