import { describe, expect, it } from 'vitest';
import {
  DOT_PITCH,
  dotExitAt,
  dotFieldAt,
  dotGrid,
  dotShape,
  EXIT_BAND,
  exitEdge,
  FADE_MS,
  frameFor,
  MOVE_KINDS,
  type MoveKind,
  moveAt,
  moveWeight,
  OPENERS,
  PULL_MAX,
  R_MAX,
  R_MIN,
  R_REST,
  SLOT_MS,
  THEME_MOVES,
} from './dot-field';

/*
 * D46 (the user, 2026-11-27): a fine grid of dots animated by size — focus points,
 * gravity and its opposite, cascades from different directions, shapes drawn by
 * sizing, quick moves. These are the invariants the eye cannot check frame by
 * frame: nothing snaps, nothing overlaps, every move shows, and the handover
 * clears exactly where the picture's mask is.
 */
const grid = dotGrid(480, 360);

describe('the grid', () => {
  it('covers the box, a pitch past every edge, finely', () => {
    expect(grid.count).toBeGreaterThan(1200);
    let minX = Infinity;
    let maxX = -Infinity;
    for (const x of grid.xs) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
    expect(minX).toBeLessThanOrEqual(0);
    expect(minX).toBeGreaterThan(-DOT_PITCH);
    expect(maxX).toBeGreaterThanOrEqual(480);
  });

  it("each dot knows where the reveal's line reaches it: top-right first, bottom-left last", () => {
    let tr = 0;
    let bl = 0;
    for (let i = 0; i < grid.count; i++) {
      if ((grid.xs[i] as number) > 470 && (grid.ys[i] as number) < 10) tr = grid.sweep[i] as number;
      if ((grid.xs[i] as number) < 10 && (grid.ys[i] as number) > 350) bl = grid.sweep[i] as number;
    }
    expect(tr).toBeLessThan(0.03);
    expect(bl).toBeGreaterThan(0.97);
  });
});

describe('the moves', () => {
  it('open on a cascade, never repeat a kind back to back, and use every kind', () => {
    expect(moveAt(0, 5).kind).toBe('cascade');
    const seen = new Set<MoveKind>();
    for (let i = 0; i < 60; i++) {
      seen.add(moveAt(i, 5).kind);
      if (i > 0) expect(moveAt(i, 5).kind).not.toBe(moveAt(i - 1, 5).kind);
    }
    expect([...seen].sort()).toEqual([...MOVE_KINDS].sort());
  });

  it('are the same for the same seed, and differ between seeds', () => {
    expect(moveAt(9, 3)).toEqual(moveAt(9, 3));
    const a = Array.from({ length: 12 }, (_, i) => moveAt(i, 3).kind).join();
    const b = Array.from({ length: 12 }, (_, i) => moveAt(i, 4).kind).join();
    expect(a).not.toBe(b);
  });

  it('cross-fade: one move at full strength mid-slot, two sharing the hand-over', () => {
    const mid = 3 * SLOT_MS + SLOT_MS / 2;
    expect(moveWeight(3, mid)).toBeCloseTo(1, 5);
    expect(moveWeight(2, mid)).toBe(0);
    const join = 4 * SLOT_MS + FADE_MS / 2;
    expect(moveWeight(3, join)).toBeGreaterThan(0.2);
    expect(moveWeight(4, join)).toBeGreaterThan(0.2);
  });
});

describe('the field', () => {
  it('stays in range: no dot overlaps a neighbour, none vanishes, no pull runs away', () => {
    const f = frameFor(grid);
    for (let t = 0; t < 30 * SLOT_MS; t += 97) {
      const fr = dotFieldAt(t, grid, 11, f);
      for (let i = 0; i < grid.count; i += 7) {
        expect(fr.r[i]).toBeGreaterThanOrEqual(R_MIN - 1e-6);
        expect(fr.r[i]).toBeLessThanOrEqual(R_MAX + 1e-6);
        expect(Math.hypot(fr.dx[i] as number, fr.dy[i] as number)).toBeLessThanOrEqual(
          PULL_MAX + 1e-6,
        );
      }
    }
  });

  it('never snaps: from one 60fps frame to the next a dot changes by under a tenth of a pitch', () => {
    const a = frameFor(grid);
    const b = frameFor(grid);
    let worst = 0;
    for (let t = 0; t < 24 * SLOT_MS; t += 41) {
      dotFieldAt(t, grid, 2, a);
      dotFieldAt(t + 16.7, grid, 2, b);
      for (let i = 0; i < grid.count; i += 3) {
        worst = Math.max(
          worst,
          Math.abs((a.r[i] as number) - (b.r[i] as number)),
          Math.abs((a.dx[i] as number) - (b.dx[i] as number)),
          Math.abs((a.dy[i] as number) - (b.dy[i] as number)),
        );
      }
    }
    expect(worst).toBeLessThan(0.1);
  });

  it('every kind of move visibly changes the field', () => {
    const f = frameFor(grid);
    for (const kind of MOVE_KINDS) {
      let index = 0;
      while (moveAt(index, 21).kind !== kind) index++;
      let most = 0;
      for (const frac of [0.3, 0.5, 0.7]) {
        const fr = dotFieldAt((index + frac) * SLOT_MS, grid, 21, f);
        // Changed: grown well past rest, or carried a good way from its seat.
        let big = 0;
        for (let i = 0; i < grid.count; i++) {
          const moved = Math.hypot(fr.dx[i] as number, fr.dy[i] as number);
          if ((fr.r[i] as number) > R_REST + 0.14 || moved > 0.2) big++;
        }
        most = Math.max(most, big);
      }
      expect(most, kind).toBeGreaterThan(grid.count * 0.02);
    }
  });

  it('gravity pulls dots toward its well; repel pushes them away', () => {
    const f = frameFor(grid);
    for (const kind of ['gravity', 'repel'] as const) {
      let index = 0;
      while (moveAt(index, 8).kind !== kind) index++;
      const fr = dotFieldAt((index + 0.5) * SLOT_MS, grid, 8, f);
      // Where the dots crowd: the radius-weighted centre of the displacement field.
      let inward = 0;
      let biggest = 0;
      let wu = 0;
      let wv = 0;
      for (let i = 0; i < grid.count; i++) {
        const m = Math.hypot(fr.dx[i] as number, fr.dy[i] as number);
        if (m > biggest) {
          biggest = m;
          wu = grid.us[i] as number;
          wv = grid.vs[i] as number;
        }
      }
      expect(biggest, kind).toBeGreaterThan(0.2);
      // Sum of nudges' radial component about the strongest-pulled dot's well side.
      for (let i = 0; i < grid.count; i++) {
        const du = (grid.us[i] as number) - wu;
        const dv = (grid.vs[i] as number) - wv;
        const d = Math.hypot(du, dv);
        if (d < 1 || d > 6) continue;
        inward += -((fr.dx[i] as number) * du + (fr.dy[i] as number) * dv) / d;
      }
      if (kind === 'gravity') expect(inward).toBeGreaterThan(0);
      else expect(inward).toBeLessThan(0);
    }
  });

  it('Reduce Motion: the same still frame whatever the time', () => {
    const a = Array.from(dotFieldAt(0, grid, 1, frameFor(grid), true).r);
    const b = Array.from(dotFieldAt(91_234, grid, 1, frameFor(grid), true).r);
    expect(a).toEqual(b);
  });
});

describe('the handover', () => {
  it('clears exactly behind the mask line, swells ahead of it, and is empty at the end', () => {
    const f = frameFor(grid);
    const before = Array.from(dotFieldAt(5000, grid, 4, f).r);
    const fr = dotExitAt(0.5, grid, dotFieldAt(5000, grid, 4, f));
    const edge = exitEdge(0.5);
    for (let i = 0; i < grid.count; i++) {
      const g = grid.sweep[i] as number;
      if (g <= edge) expect(fr.r[i]).toBe(0);
      if (g > edge + 0.04 && g < edge + EXIT_BAND * 0.5)
        expect(fr.r[i] as number).toBeGreaterThan(before[i] as number);
      if (g > edge + EXIT_BAND) expect(fr.r[i]).toBeCloseTo(before[i] as number, 6);
    }
    const end = dotExitAt(1, grid, dotFieldAt(5000, grid, 4, f));
    expect(Math.max(...Array.from(end.r))).toBe(0);
    const start = dotExitAt(0, grid, dotFieldAt(5000, grid, 4, f));
    expect(Math.min(...Array.from(start.r))).toBeGreaterThan(0);
  });

  it('a dot the line has passed stays gone', () => {
    const f = frameFor(grid);
    let prevGone = new Set<number>();
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const fr = dotExitAt(p, grid, dotFieldAt(7000 + p * 1000, grid, 4, f));
      const gone = new Set<number>();
      for (let i = 0; i < grid.count; i++) if (fr.r[i] === 0) gone.add(i);
      for (const i of prevGone) expect(gone.has(i)).toBe(true);
      prevGone = gone;
    }
  });
});

/*
 * D47 (the user, 2026-11-27): video and 3D get "their own things, themed … none
 * of these should be generic at all". The same invariants, per theme, on each
 * card's own size (a 16:9 clip; the 3D card's fixed 330×240).
 */
describe('themes: video and 3D', () => {
  const cards = { video: dotGrid(480, 270), '3d': dotGrid(330, 240) } as const;

  for (const theme of ['video', '3d'] as const) {
    const g = cards[theme];
    it(`${theme}: opens on its signature move, walks its own set, never repeats back to back`, () => {
      expect(moveAt(0, 9, theme).kind).toBe(OPENERS[theme]);
      const seen = new Set<string>();
      for (let i = 0; i < 60; i++) {
        const k = moveAt(i, 9, theme).kind;
        expect(THEME_MOVES[theme]).toContain(k);
        seen.add(k);
        if (i > 0) expect(k).not.toBe(moveAt(i - 1, 9, theme).kind);
      }
      expect([...seen].sort()).toEqual([...THEME_MOVES[theme]].sort());
    });

    it(`${theme}: stays in range`, () => {
      const f = frameFor(g);
      for (let t = 0; t < 20 * SLOT_MS; t += 113) {
        const fr = dotFieldAt(t, g, 4, f, false, theme);
        for (let i = 0; i < g.count; i += 5) {
          expect(fr.r[i]).toBeGreaterThanOrEqual(R_MIN - 1e-6);
          expect(fr.r[i]).toBeLessThanOrEqual(R_MAX + 1e-6);
          expect(Math.hypot(fr.dx[i] as number, fr.dy[i] as number)).toBeLessThanOrEqual(
            PULL_MAX + 1e-6,
          );
        }
      }
    });

    it(`${theme}: never cuts — between two 60fps frames only a few dots change sharply`, () => {
      // Motion on a dot grid moves a few dots quickly along an edge; a cut flips a
      // whole shape at once. So: the share of dots changing by >0.12 pitch.
      const a = frameFor(g);
      const b = frameFor(g);
      let worst = 0;
      for (let t = 0; t < 24 * SLOT_MS; t += 53) {
        dotFieldAt(t, g, 2, a, false, theme);
        dotFieldAt(t + 16.7, g, 2, b, false, theme);
        let n = 0;
        for (let i = 0; i < g.count; i++) {
          const c = Math.max(
            Math.abs((a.r[i] as number) - (b.r[i] as number)),
            Math.abs((a.dx[i] as number) - (b.dx[i] as number)),
            Math.abs((a.dy[i] as number) - (b.dy[i] as number)),
          );
          if (c > 0.12) n++;
        }
        worst = Math.max(worst, n / g.count);
      }
      expect(worst).toBeLessThan(0.1);
    });

    it(`${theme}: every move draws something you can see`, () => {
      const f = frameFor(g);
      for (const kind of THEME_MOVES[theme]) {
        let index = 0;
        while (moveAt(index, 21, theme).kind !== kind) index++;
        let most = 0;
        for (const frac of [0.3, 0.5, 0.7]) {
          const fr = dotFieldAt((index + frac) * SLOT_MS, g, 21, f, false, theme);
          let big = 0;
          for (let i = 0; i < g.count; i++) {
            const moved = Math.hypot(fr.dx[i] as number, fr.dy[i] as number);
            if ((fr.r[i] as number) > R_REST + 0.14 || moved > 0.2) big++;
          }
          most = Math.max(most, big);
        }
        expect(most, `${theme}:${kind}`).toBeGreaterThan(g.count * 0.02);
      }
    });

    it(`${theme}: Reduce Motion is one still frame`, () => {
      const a = Array.from(dotFieldAt(0, g, 1, frameFor(g), true, theme).r);
      const b = Array.from(dotFieldAt(77_000, g, 1, frameFor(g), true, theme).r);
      expect(a).toEqual(b);
    });
  }

  it('the leader counts 3-2-1 the first time only — a count that repeats promises an end', () => {
    const g = cards.video;
    const f = frameFor(g);
    const glyphDots = (index: number): number => {
      // Mid-slot, once the move has faded fully in (the digit then is "2").
      const fr = dotFieldAt((index + 0.42) * SLOT_MS, g, 9, f, false, 'video');
      let n = 0;
      for (let i = 0; i < g.count; i++) {
        if (Math.abs(g.us[i] as number) < 2.5 && Math.abs(g.vs[i] as number) < 4) {
          if ((fr.r[i] as number) > 0.38) n++;
        }
      }
      return n;
    };
    let later = 1;
    while (moveAt(later, 9, 'video').kind !== 'leader') later++;
    expect(glyphDots(0)).toBeGreaterThan(glyphDots(later) + 4);
  });
});

describe('the shape a dot is drawn as (rounded squares, like the cascade)', () => {
  it('a resting dot is round; a grown one is a rounded square in the icon proportion', () => {
    const rest = dotShape(R_REST);
    expect(rest.corner).toBeCloseTo(rest.half, 6); // corners eat it: a dot
    const big = dotShape(R_MAX);
    expect(big.corner / (2 * big.half)).toBeCloseTo(0.28, 2); // the icon's 3.5 / 12.5
  });

  it('never a corner wider than its square, never two squares touching', () => {
    for (let r = 0; r <= R_MAX; r += 0.01) {
      const { half, corner } = dotShape(r);
      expect(corner).toBeLessThanOrEqual(half + 1e-9);
      expect(2 * half).toBeLessThan(0.9); // a gap to the next dot, one pitch on
    }
  });
});
