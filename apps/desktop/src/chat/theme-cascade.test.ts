import { describe, expect, it } from 'vitest';
import { cellAt } from './theme-cascade';

describe('the theme cascade', () => {
  it('starts as the whole old screen and ends clear', () => {
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      expect(cellAt(u, 0)).toEqual({ scale: 1, radius: 0, alpha: 1 });
      expect(cellAt(u, 1).alpha).toBe(0);
    }
  });

  it('sweeps from the top-left corner: a cell near it goes before one far from it', () => {
    const near = cellAt(0.1, 0.4);
    const far = cellAt(0.9, 0.4);
    expect(near.alpha).toBeLessThan(far.alpha);
    expect(far).toEqual({ scale: 1, radius: 0, alpha: 1 });
  });

  it('rounds a cell into a block as the line arrives, then shrinks it away', () => {
    let roundest = 0;
    let lastAlpha = 1;
    for (let p = 0; p <= 1; p += 0.02) {
      const look = cellAt(0.5, p);
      roundest = Math.max(roundest, look.radius);
      expect(look.alpha).toBeLessThanOrEqual(lastAlpha + 1e-9);
      lastAlpha = look.alpha;
      expect(look.scale).toBeGreaterThan(0);
      expect(look.scale).toBeLessThanOrEqual(1);
    }
    expect(roundest).toBeGreaterThan(0.1);
  });
});
