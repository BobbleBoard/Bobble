/**
 * THE PLANET — the app icon's mark and its loader, as one pure model.
 *
 * The app icon (L1, 2026-11-28) is a planet's lit limb drawn as rounded
 * squares on a lattice: each square's size and ink follow how lit the surface
 * under it is. This is the same rule, for the whole planet, in the text's own
 * ink and with no tile behind it — so the mark is white on the dark theme and
 * black on the light one, and the loader is that mark with its light going
 * round.
 *
 *   t     = smoothstep(t0, t1, lit)                 how lit, 0..1
 *   size  = floor + (max - floor) * t               of the pitch, linear
 *   night = from the terminator inward the floor and the ink ease down
 *           (to deepFloor / deepInk), so the dark side keeps its depth
 *           without falling to specks — the thing the user asked L1 to fix:
 *           "most of them aren't just dots which read as just black space"
 *   edge  = a cell part-off the planet gets a smaller mark (the limb an arc)
 *
 * OPTICAL SIZES. A small mark gets a bigger floor and stronger night ink (the
 * Dock icon's 128 art got the same), or the dark side turns back to specks.
 *
 * THE LOADER NEVER STOPS (the user, 2026-11-28: "don't have it completely
 * stop, just change speed but always having the rotary motion"). The light
 * makes a turn per period at a speed that swells and ebbs — slowest as it
 * passes the mark's own pose, fastest on the far side — and never reaches
 * zero (`orbitTheta`; planet-model.test.ts checks the speed at every step).
 *
 * The geometry and numbers were worked out in deliverables d55 (the Dock icon,
 * candidate L1) and d58 (the mark and loader, preview.html).
 */

export interface PlanetSpec {
  t0: number;
  t1: number;
  gamma: number;
  /** The lit limb (an atmosphere): the outermost lit ring is the brightest. */
  glow: number;
  glowLam: readonly [number, number];
  /** Smallest mark, as a fraction of the pitch. */
  floor: number;
  max: number;
  /** The floor deep in the night side. */
  deepFloor: number;
  /** How far past the terminator the night eases off (Lambert units). */
  span: number;
  dayInk: number;
  nightInk: number;
  deepInk: number;
  /** A cell exists only if this much of it is on the planet. */
  covMin: number;
  /** A cell at least this much on the planet gets a full-size mark. */
  covFull: number;
  /** The corner of a large mark, as a fraction of its side (the icon's own). */
  corner: number;
  roundBelow: number;
  squareAbove: number;
}

/** L1's numbers, for marks 29 CSS px and up. */
export const PLANET_L1: PlanetSpec = {
  t0: 0.06,
  t1: 0.8,
  gamma: 0.9,
  glow: 1,
  glowLam: [0.3, 0.62],
  floor: 0.45,
  max: 0.88,
  deepFloor: 0.34,
  span: 0.25,
  dayInk: 1,
  // #55 over the icon's near-black plate is ~30% of the way to white
  nightInk: 0.3,
  // #30 on the plate; a little more here, with no plate under it
  deepInk: 0.18,
  covMin: 0.5,
  covFull: 0.5,
  corner: 0.25,
  roundBelow: 0.3,
  squareAbove: 0.72,
};

const BY_SIZE: ReadonlyArray<readonly [number, PlanetSpec]> = [
  [
    16,
    {
      ...PLANET_L1,
      floor: 0.66,
      max: 0.94,
      deepFloor: 0.6,
      nightInk: 0.3,
      deepInk: 0.2,
      span: 0.45,
      covMin: 0.4,
      covFull: 0.4,
    },
  ],
  [
    28,
    {
      ...PLANET_L1,
      floor: 0.58,
      max: 0.92,
      deepFloor: 0.48,
      nightInk: 0.3,
      deepInk: 0.19,
      span: 0.35,
      covMin: 0.45,
      covFull: 0.45,
    },
  ],
  [Number.POSITIVE_INFINITY, PLANET_L1],
];

/** The spec for a mark `css` px across (optical sizes). */
export function planetSpecFor(css: number): PlanetSpec {
  for (const [lim, spec] of BY_SIZE) if (css <= lim) return spec;
  return PLANET_L1;
}

/**
 * Lattice cells across for a mark `css` px wide: a pitch of roughly 2.5–11 px.
 * With `dpr`, never under 3 device px a cell — on a 1x screen a 12 px mark
 * would otherwise be 1 px specks (it gets 4 across instead of 5).
 */
export function planetCellsFor(css: number, dpr = 2): number {
  const n = css <= 14 ? 5 : css <= 28 ? 7 : css <= 64 ? 9 : css <= 128 ? 11 : 13;
  return Math.max(3, Math.min(n, Math.floor((css * dpr) / 3)));
}

/** The light: polar angle `phi` (0 = from the viewer, 180 = from behind) and
 * direction `theta` around the view axis (0 = right, -90 = up; y is DOWN). */
export interface PlanetLight {
  phi: number;
  theta: number;
}

/** The mark's pose: lit from behind, up and to the left, a little to the side
 * of L1's own light (phi 112.5) so the crescent holds at 16 px. */
export const PLANET_HOME: PlanetLight = { phi: 100, theta: -135 };

/** The whole planet, centred in its box. */
export const PLANET_DISC = { cx: 0.5, cy: 0.5, r: 0.5 } as const;

export interface PlanetMarkCell {
  /** Centre, in the unit square. */
  x: number;
  y: number;
  /** Side and corner radius, in pitches. */
  side: number;
  radius: number;
  /** Ink, 0..1 (an alpha over the ink colour). */
  ink: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

function lightVector(l: PlanetLight): readonly [number, number, number] {
  const p = (l.phi * Math.PI) / 180;
  const q = (l.theta * Math.PI) / 180;
  return [Math.sin(p) * Math.cos(q), Math.sin(p) * Math.sin(q), Math.cos(p)];
}

/** How much of the square cell (centre x, y; half-side `half`) is on the disc. */
function cover(x: number, y: number, half: number, cx: number, cy: number, r: number): number {
  const K = 6;
  let n = 0;
  for (let j = 0; j < K; j++) {
    const yy = y - half + ((j + 0.5) * 2 * half) / K;
    for (let i = 0; i < K; i++) {
      const xx = x - half + ((i + 0.5) * 2 * half) / K;
      if ((xx - cx) ** 2 + (yy - cy) ** 2 < r * r) n++;
    }
  }
  return n / (K * K);
}

/** Where each cell sits on the planet — the part of a frame that does not
 * move with the light, so a loader works it out once. */
export interface PlanetLattice {
  n: number;
  cells: ReadonlyArray<{ x: number; y: number; a: number; b: number; nz: number; cov: number }>;
}

export function planetLattice(n: number, spec: PlanetSpec, disc = PLANET_DISC): PlanetLattice {
  const cells: Array<PlanetLattice['cells'][number]> = [];
  const pitch = 1 / n;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * pitch;
      const y = (j + 0.5) * pitch;
      const cov = cover(x, y, pitch / 2, disc.cx, disc.cy, disc.r);
      if (cov < spec.covMin) continue;
      let a = (x - disc.cx) / disc.r;
      let b = (y - disc.cy) / disc.r;
      let d = Math.hypot(a, b);
      if (d >= 1) {
        a = (a / d) * 0.995;
        b = (b / d) * 0.995;
        d = 0.995;
      }
      cells.push({ x, y, a, b, nz: Math.sqrt(Math.max(0, 1 - d * d)), cov });
    }
  }
  return { n, cells };
}

/** The marks for one frame: the lattice lit by `light`. */
export function planetMarks(
  lattice: PlanetLattice,
  light: PlanetLight,
  spec: PlanetSpec,
): PlanetMarkCell[] {
  const L = lightVector(light);
  const out: PlanetMarkCell[] = [];
  for (const c of lattice.cells) {
    const raw = c.a * L[0] + c.b * L[1] + c.nz * L[2];
    const lam = clamp01(raw);
    let val = lam ** spec.gamma;
    if (spec.glow > 0) {
      const d = Math.sqrt(Math.max(0, 1 - c.nz * c.nz));
      val = Math.max(
        val,
        spec.glow * smoothstep(0.78, 0.96, d) * smoothstep(spec.glowLam[0], spec.glowLam[1], lam),
      );
    }
    const t = smoothstep(spec.t0, spec.t1, val);
    const dk = smoothstep(0, spec.span, Math.max(0, -raw)) * (1 - t);
    let side = spec.floor + (spec.max - spec.floor) * t - (spec.floor - spec.deepFloor) * dk;
    side *= Math.sqrt(clamp01(c.cov / spec.covFull));
    const ink = mix(mix(spec.nightInk, spec.dayInk, t), spec.deepInk, dk);
    const k = smoothstep(spec.roundBelow, spec.squareAbove, side);
    out.push({ x: c.x, y: c.y, side, radius: side * mix(0.5, spec.corner, k), ink });
  }
  return out;
}

// ─── the loader's clock ──────────────────────────────────────────────────────

/** One turn of the light, in ms. */
export const ORBIT_PERIOD_MS = 1800;
/**
 * How much the speed swells and ebbs: it runs from (1 - swing) to (1 + swing)
 * times the mean — slowest at the mark's pose, never zero.
 */
export const ORBIT_SWING = 0.75;

/** The light's direction at `ms` into the loop: a turn per period, its speed
 * 1 - swing·cos(2πu) times the mean, so the loop starts (and comes round) on
 * the mark's own pose, lingers there, and sweeps the far side fast. */
export function orbitTheta(ms: number, period = ORBIT_PERIOD_MS, swing = ORBIT_SWING): number {
  const u = ms / period;
  return PLANET_HOME.theta + 360 * (u - (swing * Math.sin(2 * Math.PI * u)) / (2 * Math.PI));
}

/** The loader's light at `ms` (the still mark is `PLANET_HOME`). */
export function orbitLight(ms: number): PlanetLight {
  return { phi: PLANET_HOME.phi, theta: orbitTheta(ms) };
}

// ─── drawing ─────────────────────────────────────────────────────────────────

type Ctx = Pick<
  CanvasRenderingContext2D,
  'beginPath' | 'roundRect' | 'fill' | 'globalAlpha' | 'fillStyle'
>;

/**
 * Paint `marks` into a `px`-square region at (ox, oy) of `ctx`, in `ink`.
 *
 * Under 10 device px a cell the lattice takes a whole-pixel pitch (centred)
 * and every mark a whole number of pixels on whole-pixel edges, so it sits
 * crisp — at 12 px the marks are 2–3 px and a half-pixel edge would turn each
 * one grey. A mark that cannot centre in its cell (3 px in a 4 px pitch) sits
 * the same half pixel off in every cell, so the lattice stays even.
 */
export function paintPlanet(
  ctx: Ctx,
  px: number,
  n: number,
  marks: readonly PlanetMarkCell[],
  ink: string,
  ox = 0,
  oy = 0,
  alpha = 1,
): void {
  const crisp = px / n < 10;
  const pitch = crisp ? Math.floor(px / n) : px / n;
  const off = crisp ? Math.floor((px - pitch * n) / 2) : 0;
  ctx.fillStyle = ink;
  for (const m of marks) {
    let side = m.side * pitch;
    let x0: number;
    let y0: number;
    if (crisp) {
      side = Math.min(pitch - 1, Math.max(1, Math.round(side)));
      // the centre from the cell's index, exact rather than 9.999… from floats
      const cx = off + (Math.round(m.x * n - 0.5) + 0.5) * pitch;
      const cy = off + (Math.round(m.y * n - 0.5) + 0.5) * pitch;
      x0 = ox + Math.floor(cx - side / 2 + 0.499);
      y0 = oy + Math.floor(cy - side / 2 + 0.499);
    } else {
      if (side < 0.6) continue;
      x0 = ox + Math.round(m.x * px * 2) / 2 - side / 2;
      y0 = oy + Math.round(m.y * px * 2) / 2 - side / 2;
    }
    const r = Math.min(side / 2, m.radius * pitch, crisp && side <= 3 ? (side - 1) / 2 : side);
    ctx.globalAlpha = m.ink * alpha;
    ctx.beginPath();
    ctx.roundRect(x0, y0, side, side, Math.max(0, r));
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
