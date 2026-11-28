/**
 * THE DOT FIELD — the image-generation loader (D46, 2026-11-27).
 *
 * The user: "rework image generation animation to be more simple, more dots,
 * doing things with the sizing them than just the cascade, maybe have a few
 * focus points moving around sometimes, radiating larger sizes depending on
 * distance from them, gravity like effect, maybe opposite that, mix in cascade,
 * different directions, drawing some things from sizing, quick animations, other
 * procedural stuff, just random stuff with the fine grid of dots … be creative!"
 *
 * So the card is a FINE GRID of small dots (one every DOT_PITCH px — a chat
 * card holds about a thousand, a workspace frame two) and everything that
 * happens is done by SIZE, plus a little position for the gravity moves. A
 * seeded sequence of MOVES plays one after another, each SLOT_MS long and
 * cross-faded into the next so there is never a cut:
 *
 *   cascade   a swell travelling across, from one of eight directions
 *   ripple    rings spreading from a point
 *   gravity   dots drawn toward a drifting point, swelling as they gather
 *   repel     the opposite: a hole that pushes a ring of dots out ahead of it
 *   focus     two or three points wandering, the dots near each one larger
 *   shape     a picture, a sparkle, a ring or a diamond drawn by sizing,
 *             blooming outward from its middle and then letting go
 *   twinkle   quick pops scattered across the field
 *   flow      a slow organic noise rolling through
 *   spiral    arms turning about the centre
 *
 * Under all of it the field breathes, and one faint focus point wanders, so a
 * quiet stretch is never dead.
 *
 * Everything here is PURE: a time and a grid in, radii and offsets out, in units
 * of the grid's pitch. BobbleLoader draws it. The exit (`dotExitAt`) uncovers the
 * finished picture along the SAME diagonal and with the same number the card's
 * mask uses (`--pd-pending-sweep`, see global.css `.pd-pending-reveal`), so the
 * dots and the picture cannot disagree about where the edge is.
 */

import { clamp01, smooth } from './bobble-anim';

/** CSS px between dot centres. */
export const DOT_PITCH = 11;
/** One move, before it fades into the next. */
export const SLOT_MS = 2600;
/** The cross-fade between two moves. */
export const FADE_MS = 750;
/** The resting radius, as a fraction of the pitch. */
export const R_REST = 0.15;
/** No dot grows past this (a fraction of the pitch): neighbours never touch. */
export const R_MAX = 0.47;
/** Nor shrinks below this while the field is alive. */
export const R_MIN = 0.03;
/** The farthest a gravity move carries a dot, in pitches. */
export const PULL_MAX = 0.55;

export interface DotGrid {
  readonly width: number;
  readonly height: number;
  readonly pitch: number;
  readonly count: number;
  /** Centres, CSS px. */
  readonly xs: Float32Array;
  readonly ys: Float32Array;
  /** Centres in pitches from the middle of the box. */
  readonly us: Float32Array;
  readonly vs: Float32Array;
  /** Half the box, in pitches. */
  readonly halfU: number;
  readonly halfV: number;
  /** A stable random number per dot, 0..1. */
  readonly hash: Float32Array;
  /** Where the reveal's line reaches this dot, 0 (top-right) … 1 (bottom-left). */
  readonly sweep: Float32Array;
}

/** A grid of dots covering a box, centred, one pitch past every edge so the edge
 * fade always has dots in it. */
export function dotGrid(width: number, height: number, pitch = DOT_PITCH): DotGrid {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const cols = Math.ceil(w / pitch) + 1;
  const rows = Math.ceil(h / pitch) + 1;
  const count = cols * rows;
  const xs = new Float32Array(count);
  const ys = new Float32Array(count);
  const us = new Float32Array(count);
  const vs = new Float32Array(count);
  const hash = new Float32Array(count);
  const sweep = new Float32Array(count);
  const x0 = (w - (cols - 1) * pitch) / 2;
  const y0 = (h - (rows - 1) * pitch) / 2;
  /* The card's mask is a 225deg linear-gradient: its line runs from the
     top-right corner to the bottom-left, and its length is (W + H)·√½. */
  const len = (w + h) * Math.SQRT1_2;
  let i = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = x0 + c * pitch;
      const y = y0 + r * pitch;
      xs[i] = x;
      ys[i] = y;
      us[i] = (x - w / 2) / pitch;
      vs[i] = (y - h / 2) / pitch;
      hash[i] = hash01(c * 73856093 + r * 19349663);
      sweep[i] = ((x - w / 2) * -Math.SQRT1_2 + (y - h / 2) * Math.SQRT1_2) / len + 0.5;
      i++;
    }
  }
  return {
    width: w,
    height: h,
    pitch,
    count,
    xs,
    ys,
    us,
    vs,
    halfU: w / 2 / pitch,
    halfV: h / 2 / pitch,
    hash,
    sweep,
  };
}

// ─── randomness, seeded ──────────────────────────────────────────────────────

/** An integer to a number in 0..1, the same every time. */
export function hash01(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** A small generator for one move's choices. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── the moves ───────────────────────────────────────────────────────────────

export const MOVE_KINDS = [
  'cascade',
  'ripple',
  'gravity',
  'repel',
  'focus',
  'shape',
  'twinkle',
  'flow',
  'spiral',
] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];
export const SHAPES = ['picture', 'sparkle', 'ring', 'diamond'] as const;
export type ShapeName = (typeof SHAPES)[number];

export interface Move {
  readonly index: number;
  readonly kind: MoveKind;
  /** The move's own random numbers, fixed for it. */
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly shape: ShapeName;
}

/* The kinds are chosen in order, each one different from the one before, so the
   sequence is a walk and never two of a kind running into each other. Cached:
   move N needs move N-1's kind, and an hour of loader is ~1400 moves. */
const kindCache = new Map<number, MoveKind[]>();
function kindsFor(seed: number, upTo: number): MoveKind[] {
  let list = kindCache.get(seed);
  if (list === undefined) {
    /* It opens on something that reads at once as "making a picture": the
       cascade the old loader was known for, from a fresh direction. */
    list = ['cascade'];
    kindCache.set(seed, list);
  }
  while (list.length <= upTo) {
    const prev = list[list.length - 1] as MoveKind;
    const r = hash01(seed * 31 + list.length * 977);
    const step = 1 + Math.floor(r * (MOVE_KINDS.length - 1));
    list.push(MOVE_KINDS[(MOVE_KINDS.indexOf(prev) + step) % MOVE_KINDS.length] as MoveKind);
  }
  return list;
}

/** Move `index` of the sequence `seed`. Pure. */
export function moveAt(index: number, seed: number): Move {
  const i = Math.max(0, Math.floor(index));
  const kind = kindsFor(seed, i)[i] as MoveKind;
  const r = rng(seed * 7919 + i * 104729 + 17);
  const a = r();
  const b = r();
  const c = r();
  const d = r();
  return {
    index: i,
    kind,
    a,
    b,
    c,
    d,
    shape: SHAPES[Math.floor(r() * SHAPES.length)] as ShapeName,
  };
}

/** How much of move `index` is on screen at time `t` (ms): it fades in over
 * FADE_MS at the start of its slot and out over FADE_MS after it. */
export function moveWeight(index: number, t: number): number {
  const s = t - index * SLOT_MS;
  return smooth(s / FADE_MS) * (1 - smooth((s - SLOT_MS) / FADE_MS));
}

const gauss = (x: number, w: number): number => Math.exp(-(x * x) / (w * w));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A point that wanders smoothly inside the box (in pitches), on its own path. */
function wander(t: number, halfU: number, halfV: number, k: number): [number, number] {
  const s = t / 1000;
  return [
    halfU * 0.62 * Math.sin(s * (0.37 + 0.11 * k) + k * 2.1) * Math.cos(s * 0.13 + k),
    halfV * 0.62 * Math.sin(s * (0.29 + 0.07 * k) + k * 4.3),
  ];
}

/** A shape's signed distance in a unit frame (negative inside). */
function shapeSdf(shape: ShapeName, x: number, y: number): number {
  switch (shape) {
    case 'ring':
      return Math.abs(Math.hypot(x, y) - 0.72) - 0.16;
    case 'diamond':
      return (Math.abs(x) + Math.abs(y) - 0.85) * Math.SQRT1_2;
    case 'sparkle': {
      // A four-point star: an astroid, its points out on the axes.
      const q = Math.sqrt(Math.abs(x)) + Math.sqrt(Math.abs(y));
      return (q - 0.95) * 0.9;
    }
    default: {
      // A PICTURE: a frame, a sun in its top-right, a hill along the bottom.
      const fx = Math.abs(x) - 0.9;
      const fy = Math.abs(y) - 0.72;
      const box = Math.hypot(Math.max(fx, 0), Math.max(fy, 0)) + Math.min(Math.max(fx, fy), 0);
      const frame = Math.abs(box) - 0.07;
      const sun = Math.hypot(x - 0.42, y + 0.3) - 0.17;
      // Two hills, a tall one and a lower one beside it, as in a picture icon.
      const ridge = Math.min(
        0.66 - 0.5 * gauss(x + 0.38, 0.42),
        0.66 - 0.3 * gauss(x - 0.42, 0.34),
      );
      const hill = Math.max(ridge - y, Math.abs(x) - 0.84, y - 0.66);
      return Math.min(frame, sun, hill);
    }
  }
}

/** What one move does to one dot: a change of radius and a nudge, in pitches. */
function applyMove(
  m: Move,
  s: number,
  u: number,
  v: number,
  h: number,
  grid: DotGrid,
  out: { r: number; dx: number; dy: number },
): void {
  const { halfU, halfV } = grid;
  const tau = s / SLOT_MS;
  switch (m.kind) {
    case 'cascade': {
      // One of eight directions; a swell and a smaller echo travel across.
      const ang = Math.floor(m.a * 8) * (Math.PI / 4) + (m.b - 0.5) * 0.3;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const reach = Math.abs(ca) * halfU + Math.abs(sa) * halfV + 4;
      const pos = lerp(-reach, reach, tau);
      const proj = u * ca + v * sa;
      out.r += 0.3 * gauss(proj - pos, 1.7) + 0.12 * gauss(proj - pos + 4.2, 1.5);
      if (m.c > 0.55) {
        // …and sometimes a second one crossing it at right angles.
        const p2 = -u * sa + v * ca;
        out.r += 0.2 * gauss(p2 - lerp(reach, -reach, tau), 1.6);
      }
      return;
    }
    case 'ripple': {
      const cu = (m.a - 0.5) * halfU * 1.1;
      const cv = (m.b - 0.5) * halfV * 1.1;
      const d = Math.hypot(u - cu, v - cv);
      const speed = 0.0105 + m.c * 0.004;
      for (let k = 0; k < 3; k++) {
        const rho = speed * (s - k * 520);
        if (rho <= 0) continue;
        // Each ring is born small: at full strength it popped up in one frame.
        out.r += (0.32 / (1 + rho / 14)) * gauss(d - rho, 1.25) * smooth(rho / 2.2);
      }
      return;
    }
    case 'gravity':
    case 'repel': {
      // The well drifts a little while it pulls.
      const cu = (m.a - 0.5) * halfU * 0.9 + Math.sin(s / 900) * 1.8;
      const cv = (m.b - 0.5) * halfV * 0.9 + Math.cos(s / 1100) * 1.4;
      const du = u - cu;
      const dv = v - cv;
      const d = Math.hypot(du, dv) + 1e-6;
      const grip = smooth(Math.min(1, s / 900));
      /* Peaks three pitches out and eases off toward the well, so the dots
         converge like a lens instead of piling into one knot (SEEN on the first
         frames: a dark square at the centre). */
      const pull = ((2.1 * d) / (d * d + 9)) * grip;
      const sign = m.kind === 'gravity' ? -1 : 1;
      out.dx += (sign * pull * du) / d;
      out.dy += (sign * pull * dv) / d;
      if (m.kind === 'gravity') {
        out.r += 0.15 * gauss(d, 3.4) * grip; // the dots gather, a little larger
      } else {
        // A hole, and the dots it pushed out crowding into a brighter ring.
        out.r += (-0.13 * gauss(d, 2.3) + 0.21 * gauss(d - 4.4, 1.8)) * grip;
      }
      return;
    }
    case 'focus': {
      const n = 2 + Math.floor(m.a * 2);
      for (let k = 0; k < n; k++) {
        const [fu, fv] = wander(s * 1.6 + m.b * 9000 + k * 2400, halfU, halfV, k + m.c * 5);
        const d = Math.hypot(u - fu, v - fv);
        out.r += 0.27 * gauss(d, 3.1 + m.d * 1.2);
      }
      return;
    }
    case 'shape': {
      // Fit the unit shape into the box, a little smaller than its short side.
      const scale = Math.min(halfU, halfV) * 0.78;
      const x = u / scale;
      const y = v / scale;
      const sd = shapeSdf(m.shape, x, y) * scale; // back in pitches
      // It DRAWS itself: the bloom spreads from the middle outward.
      const delay = Math.hypot(x, y) * 520;
      const grow = smooth((s - 120 - delay) / 420);
      const letGo = 1 - smooth((s - SLOT_MS + 380) / 600);
      const inside = smooth((0.9 - sd) / 1.8);
      out.r += (0.27 * inside + 0.08 * gauss(sd, 0.7)) * grow * letGo;
      return;
    }
    case 'twinkle': {
      if (h > 0.42) return;
      const p = Math.sin(2 * Math.PI * (s / 620 + h * 11));
      out.r += 0.27 * (p > 0 ? p ** 10 : 0);
      return;
    }
    case 'flow': {
      const k = s / 1000;
      const n =
        Math.sin(0.42 * u + 1.4 * Math.sin(0.27 * v + k * 0.9) + k * 1.3) *
        Math.cos(0.33 * v - 0.8 * Math.sin(0.21 * u - k * 0.7));
      out.r += 0.2 * clamp01(n * 0.9 + 0.25);
      return;
    }
    case 'spiral': {
      const arms = 2 + Math.floor(m.a * 3);
      const dir = m.b > 0.5 ? 1 : -1;
      const d = Math.hypot(u, v);
      const phi = Math.atan2(v, u);
      const w = Math.sin(arms * phi + dir * (0.55 * d - s / 230));
      out.r += 0.24 * (w > 0 ? w ** 5 : 0) * smooth(d / 2.5);
      return;
    }
  }
}

export interface DotFrame {
  /** Radius per dot, in pitches. */
  readonly r: Float32Array;
  /** Nudge per dot, in pitches. */
  readonly dx: Float32Array;
  readonly dy: Float32Array;
  /** The move most on screen — for probes and the DOM's `data-move`. */
  readonly move: MoveKind;
}

/** A frame's arrays, made once per grid and filled every frame. */
export function frameFor(grid: DotGrid): {
  r: Float32Array;
  dx: Float32Array;
  dy: Float32Array;
} {
  return {
    r: new Float32Array(grid.count),
    dx: new Float32Array(grid.count),
    dy: new Float32Array(grid.count),
  };
}

/**
 * The field at time `t` (ms since it started). `still` is Reduce Motion: the
 * resting field with one soft swell in the middle, the same every time.
 */
export function dotFieldAt(
  t: number,
  grid: DotGrid,
  seed: number,
  into: { r: Float32Array; dx: Float32Array; dy: Float32Array } = frameFor(grid),
  still = false,
): DotFrame {
  const cur = Math.max(0, Math.floor(t / SLOT_MS));
  const moves: { m: Move; w: number; s: number }[] = [];
  if (!still) {
    for (const i of [cur - 1, cur]) {
      if (i < 0) continue;
      const w = moveWeight(i, t);
      if (w > 0.001) moves.push({ m: moveAt(i, seed), w, s: t - i * SLOT_MS });
    }
  }
  const [lu, lv] = wander(t * 0.7 + seed * 13, grid.halfU, grid.halfV, 7);
  const k = t / 1000;
  const acc = { r: 0, dx: 0, dy: 0 };
  for (let i = 0; i < grid.count; i++) {
    const u = grid.us[i] as number;
    const v = grid.vs[i] as number;
    const h = grid.hash[i] as number;
    // The field breathes, and one faint point wanders through it.
    let r = still
      ? R_REST + 0.16 * gauss(Math.hypot(u, v), Math.min(grid.halfU, grid.halfV) * 0.55)
      : R_REST +
        0.025 * Math.sin(0.31 * u + k * 0.8) * Math.sin(0.27 * v - k * 0.6) +
        0.07 * gauss(Math.hypot(u - lu, v - lv), 4);
    let dx = 0;
    let dy = 0;
    for (const { m, w, s } of moves) {
      acc.r = 0;
      acc.dx = 0;
      acc.dy = 0;
      applyMove(m, s, u, v, h, grid, acc);
      r += acc.r * w;
      dx += acc.dx * w;
      dy += acc.dy * w;
    }
    const nudge = Math.hypot(dx, dy);
    if (nudge > PULL_MAX) {
      dx *= PULL_MAX / nudge;
      dy *= PULL_MAX / nudge;
    }
    into.r[i] = r < R_MIN ? R_MIN : r > R_MAX ? R_MAX : r;
    into.dx[i] = dx;
    into.dy[i] = dy;
  }
  let top: MoveKind = 'cascade';
  let best = -1;
  for (const { m, w } of moves) {
    if (w > best) {
      best = w;
      top = m.kind;
    }
  }
  return { r: into.r, dx: into.dx, dy: into.dy, move: top };
}

/** The reveal's band: the picture fades in across this much of the line. */
export const EXIT_BAND = 0.15;

/** Where the card's mask edge is at reveal `reveal` (0..1) — global.css
 * `--pd-pending-edge: calc(sweep * 132% - 16%)`, as a fraction. */
export function exitEdge(reveal: number): number {
  return clamp01(reveal) * 1.32 - 0.16;
}

/**
 * THE HANDOVER. The line the picture is uncovered along crosses the field from
 * the top-right; ahead of it the dots swell (the band where the picture is fading
 * in), and at the line they are gone. Applied to a live frame, in place, so the
 * field keeps moving while it leaves.
 */
export function dotExitAt(reveal: number, grid: DotGrid, frame: DotFrame): DotFrame {
  const edge = exitEdge(reveal);
  for (let i = 0; i < grid.count; i++) {
    const ahead = (grid.sweep[i] as number) - edge;
    if (ahead <= 0) {
      frame.r[i] = 0;
      continue;
    }
    const near = smooth(1 - ahead / EXIT_BAND);
    const r = frame.r[i] as number;
    frame.r[i] = (r + (R_MAX * 0.96 - r) * near) * smooth(ahead / 0.03);
  }
  return frame;
}

/** How bright a dot of radius `r` (pitches) is drawn: the larger, the stronger. */
export function dotAlpha(r: number): number {
  return 0.42 + 0.58 * smooth((r - 0.1) / 0.34);
}
