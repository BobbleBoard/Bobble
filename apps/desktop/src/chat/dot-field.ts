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

import { clamp01, ICON_ROUND, smooth } from './bobble-anim';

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

/** Which loader a field is: an image card's, a video card's, a 3D card's. */
export type FieldTheme = 'image' | 'video' | '3d';

/** The image card's moves. */
export const IMAGE_MOVES = [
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
/** Kept for callers that mean the image card's set. */
export const MOVE_KINDS = IMAGE_MOVES;
export type MoveKind = (typeof IMAGE_MOVES)[number] | ThemedKind;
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
const kindCache = new Map<string, MoveKind[]>();
function kindsFor(seed: number, upTo: number, theme: FieldTheme): MoveKind[] {
  const key = `${theme}:${seed}`;
  const kinds = THEME_MOVES[theme];
  let list = kindCache.get(key);
  if (list === undefined) {
    /* Each opens on the move that reads at once as its kind of making — an
       image's cascade, a video's film, a 3D card's turning solid. */
    list = [OPENERS[theme]];
    kindCache.set(key, list);
  }
  while (list.length <= upTo) {
    const prev = list[list.length - 1] as MoveKind;
    const r = hash01(seed * 31 + list.length * 977);
    const step = 1 + Math.floor(r * (kinds.length - 1));
    list.push(kinds[(kinds.indexOf(prev as never) + step) % kinds.length] as MoveKind);
  }
  return list;
}

/** Move `index` of the sequence `seed`, in `theme`. Pure. */
export function moveAt(index: number, seed: number, theme: FieldTheme = 'image'): Move {
  const i = Math.max(0, Math.floor(index));
  const kind = kindsFor(seed, i, theme)[i] as MoveKind;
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

/** What a move does to one dot: a change of radius and a nudge, in pitches. */
export type DotFn = (u: number, v: number, h: number, out: Acc) => void;
export interface Acc {
  r: number;
  dx: number;
  dy: number;
}

/**
 * One move at local time `s`, made ready for the frame: anything that depends
 * only on the time (a projected cube, a wandering point) is worked out ONCE
 * here, and the function handed back does the per-dot part.
 */
export function prepareMove(m: Move, s: number, grid: DotGrid): DotFn {
  const own = themedMove(m, s, grid);
  if (own !== null) return own;
  return (u, v, h, out) => imageMove(m, s, u, v, h, grid, out);
}

/** The image theme's moves, per dot (cheap enough not to need preparing). */
function imageMove(
  m: Move,
  s: number,
  u: number,
  v: number,
  h: number,
  grid: DotGrid,
  out: Acc,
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
    default:
      return;
  }
}

// ─── video and 3D (D47) ──────────────────────────────────────────────────────

/** Distance from (px, py) to the segment a–b. */
export function segDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const k = len2 === 0 ? 0 : clamp01(((px - ax) * vx + (py - ay) * vy) / len2);
  return Math.hypot(px - (ax + vx * k), py - (ay + vy * k));
}

/** Inside a convex polygon given in either winding (2D, flat array x0,y0,x1,y1…). */
export function inConvex(px: number, py: number, poly: readonly number[]): boolean {
  let sign = 0;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = poly[i * 2] as number;
    const ay = poly[i * 2 + 1] as number;
    const bx = poly[((i + 1) % n) * 2] as number;
    const by = poly[((i + 1) % n) * 2 + 1] as number;
    const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    if (cross === 0) continue;
    const sg = cross > 0 ? 1 : -1;
    if (sign === 0) sign = sg;
    else if (sg !== sign) return false;
  }
  return true;
}

/**
 * Signed distance from (px, py) to a convex polygon (flat x0,y0,x1,y1…, either
 * winding): negative inside. A coverage made from it gives a shape soft edges,
 * so a dot an edge passes over grows over a few frames instead of popping.
 */
export function sdConvex(px: number, py: number, poly: readonly number[]): number {
  const n = poly.length / 2;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += poly[i * 2] as number;
    cy += poly[i * 2 + 1] as number;
  }
  cx /= n;
  cy /= n;
  let worst = -Infinity;
  for (let i = 0; i < n; i++) {
    const ax = poly[i * 2] as number;
    const ay = poly[i * 2 + 1] as number;
    const bx = poly[((i + 1) % n) * 2] as number;
    const by = poly[((i + 1) % n) * 2 + 1] as number;
    let nx = by - ay;
    let ny = -(bx - ax);
    const len = Math.hypot(nx, ny);
    if (len < 1e-9) continue;
    nx /= len;
    ny /= len;
    // Point the normal outward (away from the centroid).
    if ((cx - ax) * nx + (cy - ay) * ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    worst = Math.max(worst, (px - ax) * nx + (py - ay) * ny);
  }
  return worst;
}

/** How much of a dot a shape covers, from its signed distance: soft over ~0.7 pitch. */
const cover = (sd: number): number => smooth(0.5 - sd / 0.7);

/** A point turned by yaw (about the vertical) then pitch (toward the viewer),
 * then seen with a gentle perspective: [x, y, depth] in the same units. */
export function turn(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  camera = 9,
): [number, number, number] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y2 = y * cp - z1 * sp;
  const z2 = y * sp + z1 * cp;
  const k = camera / (camera - z2);
  return [x1 * k, y2 * k, z2];
}

/** The video and 3D cards' own moves — filled in below the image set. */
export const VIDEO_MOVES = ['leader', 'walker', 'ball', 'filmstrip', 'clapper', 'onion'] as const;
export const SOLID_MOVES = ['cube', 'moon', 'voxels', 'torus', 'build'] as const;
export type ThemedKind = (typeof VIDEO_MOVES)[number] | (typeof SOLID_MOVES)[number];

export const THEME_MOVES: Record<FieldTheme, readonly MoveKind[]> = {
  image: IMAGE_MOVES,
  video: VIDEO_MOVES,
  '3d': SOLID_MOVES,
};
/** The move each theme opens on: what says "film" or "solid" in the first second. */
export const OPENERS: Record<FieldTheme, MoveKind> = {
  image: 'cascade',
  video: 'leader',
  '3d': 'cube',
};

/** A point (or vector) turned by yaw, then pitch — no perspective. */
function rotate(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
): [number, number, number] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return [x1, y * cp - z1 * sp, y * sp + z1 * cp];
}

/** Where the light comes from: top-left, toward the viewer (y is DOWN the card). */
const LIGHT: [number, number, number] = (() => {
  const l = Math.hypot(-0.5, -0.75, 0.85);
  return [-0.5 / l, -0.75 / l, 0.85 / l];
})();
const dot3 = (a: readonly number[], b: readonly number[]): number =>
  (a[0] as number) * (b[0] as number) +
  (a[1] as number) * (b[1] as number) +
  (a[2] as number) * (b[2] as number);

/** On, and off, inside a slot: grows in, holds, lets go before the next. */
const presence = (s: number, inMs = 520, outMs = 520): number =>
  smooth((s - 60) / inMs) * (1 - smooth((s - SLOT_MS + outMs * 0.4) / outMs));

/** A video or 3D move, prepared for the frame; null for the image set. */
function themedMove(m: Move, s: number, grid: DotGrid): DotFn | null {
  switch (m.kind) {
    case 'leader':
      return leaderMove(m, s, grid);
    case 'walker':
      return walkerMove(m, s, grid);
    case 'ball':
      return ballMove(m, s, grid);
    case 'filmstrip':
      return filmstripMove(m, s, grid);
    case 'clapper':
      return clapperMove(m, s, grid);
    case 'onion':
      return onionMove(m, s, grid);
    case 'cube':
      return cubeMove(m, s, grid);
    case 'moon':
      return moonMove(m, s, grid);
    case 'voxels':
      return voxelsMove(m, s, grid);
    case 'torus':
      return torusMove(m, s, grid);
    case 'build':
      return buildMove(m, s, grid);
    default:
      return null;
  }
}

// ─── video ───────────────────────────────────────────────────────────────────

/** 3×5 digits for the leader's count. */
const DIGITS: Record<number, readonly string[]> = {
  3: ['###', '..#', '###', '..#', '###'],
  2: ['###', '..#', '###', '#..', '###'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
};

/*
 * THE LEADER: the countdown at the head of a film reel — two rings and a
 * crosshair, a wedge sweeping round like a clock hand, and (the first time only:
 * a count that keeps repeating promises an end that does not come) a big 3, 2, 1.
 */
function leaderMove(m: Move, s: number, grid: DotGrid): DotFn {
  const g = presence(s, 260, 420);
  const R = Math.min(grid.halfU, grid.halfV) * 0.82;
  const seg = SLOT_MS / 3;
  const k = Math.min(2, Math.floor(s / seg));
  const ph = (s - k * seg) / seg;
  const sweep = ph * Math.PI * 2;
  const wedge = 1 - smooth((ph - 0.84) / 0.16);
  const hx = R * Math.sin(sweep);
  const hy = -R * Math.cos(sweep);
  const glyph = m.index === 0 ? DIGITS[3 - k] : undefined;
  const show = smooth(ph / 0.1) * (1 - smooth((ph - 0.9) / 0.1));
  const cell = (R * 1.05) / 5;
  return (u, v, _h, out) => {
    if (g <= 0.001) return;
    const d = Math.hypot(u, v);
    let r = Math.max(0.26 * gauss(d - R, 0.5), 0.14 * gauss(d - R * 0.6, 0.45));
    if (d < R) {
      r = Math.max(r, 0.15 * gauss(u, 0.42), 0.15 * gauss(v, 0.42));
      let ang = Math.atan2(u, -v);
      if (ang < 0) ang += Math.PI * 2;
      r += 0.11 * smooth((sweep - ang) / 0.3) * wedge;
      r = Math.max(r, 0.24 * gauss(segDist(u, v, 0, 0, hx, hy), 0.45));
    }
    if (glyph !== undefined) {
      const gx = Math.floor((u + 1.5 * cell) / cell);
      const gy = Math.floor((v + 2.5 * cell) / cell);
      if (gx >= 0 && gx < 3 && gy >= 0 && gy < 5 && glyph[gy]?.[gx] === '#') {
        r = Math.max(r, 0.34 * show);
      }
    }
    out.r += r * g;
  };
}

/*
 * THE WALKER: a figure walking in place — head, body, arms and legs drawn as
 * strokes of fuller dots, a bob in its step — while the ground ticks by under it.
 */
function walkerMove(m: Move, s: number, grid: DotGrid): DotFn {
  const H = Math.min(grid.halfV * 1.55, 16);
  const g = presence(s, 380, 420);
  const dir = m.a > 0.5 ? 1 : -1;
  const cx = dir * Math.sin(s / 1700) * 1.2;
  const phase = (s / 1000) * Math.PI * 2 * 1.4;
  const ground = H * 0.5;
  const hipY = ground - H * 0.5 - H * 0.035 * Math.abs(Math.cos(phase));
  const shoulderY = hipY - H * 0.3;
  const headR = Math.max(1, H * 0.075);
  const headY = shoulderY - headR - H * 0.04;
  const limb = H * 0.25;
  const segs: number[] = [];
  const seg = (ax: number, ay: number, bx: number, by: number): void => {
    segs.push(ax, ay, bx, by);
  };
  seg(cx, hipY, cx, shoulderY);
  for (const side of [1, -1]) {
    const a = 0.5 * Math.sin(phase) * side;
    const kneeX = cx + dir * Math.sin(a) * limb;
    const kneeY = hipY + Math.cos(a) * limb;
    const bend = 0.6 * Math.max(0, Math.sin(phase * side + 1.2));
    const footX = kneeX + dir * Math.sin(a - bend) * limb;
    const footY = Math.min(ground, kneeY + Math.cos(a - bend) * limb);
    seg(cx, hipY, kneeX, kneeY);
    seg(kneeX, kneeY, footX, footY);
    const sw = -0.45 * Math.sin(phase) * side;
    const elbowX = cx + dir * Math.sin(sw) * limb * 0.78;
    const elbowY = shoulderY + 0.4 + Math.cos(sw) * limb * 0.78;
    seg(cx, shoulderY + 0.4, elbowX, elbowY);
    seg(
      elbowX,
      elbowY,
      elbowX + dir * Math.sin(sw + 0.5) * limb * 0.66,
      elbowY + Math.cos(sw + 0.5) * limb * 0.66,
    );
  }
  const tick = s * 0.0062 * dir;
  return (u, v, _h, out) => {
    if (g <= 0.001) return;
    let d = Math.max(0, Math.hypot(u - cx, v - headY) - headR);
    for (let e = 0; e < segs.length; e += 4) {
      d = Math.min(
        d,
        segDist(
          u,
          v,
          segs[e] as number,
          segs[e + 1] as number,
          segs[e + 2] as number,
          segs[e + 3] as number,
        ),
      );
    }
    out.r += 0.28 * gauss(d, 0.6) * g;
    if (Math.abs(v - (ground + 1)) < 0.5) {
      const dash = (((u + tick) % 3.2) + 3.2) % 3.2 < 1.6;
      out.r += (dash ? 0.12 : 0.02) * g * smooth(1 - Math.abs(u) / (grid.halfU * 1.05));
    }
  };
}

/*
 * THE BALL: a ball bouncing across — squashing as it lands and stretching as it
 * leaves (the same area either way), a short trail, a ground line that dents
 * under it, and a shadow that tightens as it comes down.
 */
function ballMove(m: Move, s: number, grid: DotGrid): DotFn {
  const g = presence(s, 300, 420);
  const dir = m.a > 0.5 ? 1 : -1;
  const span = grid.halfU * 0.8;
  const ground = grid.halfV * 0.62;
  const rb = Math.min(grid.halfV * 0.26, 3.6);
  const lift = grid.halfV * 1.0;
  const bounces = 3;
  const at = (tau: number): [number, number, number, number, number] => {
    const p = clamp01(tau);
    const x = dir * lerp(-span, span, p);
    const b = (p * bounces) % 1;
    const hgt = 4 * b * (1 - b);
    const impact = gauss(Math.min(b, 1 - b), 0.07);
    const sy = 1 - 0.34 * impact + 0.14 * (1 - impact) * Math.abs(1 - 2 * b);
    return [x, ground - rb * sy - hgt * lift, 1 / sy, sy, impact];
  };
  const tau = s / SLOT_MS;
  const now = at(tau);
  const trail = [0.025, 0.05, 0.075].map((k) => at(tau - k));
  return (u, v, _h, out) => {
    if (g <= 0.001) return;
    const [bx, by, sx, sy, impact] = now;
    const e = Math.hypot((u - bx) / (rb * sx), (v - by) / (rb * sy));
    out.r += 0.29 * smooth((1.05 - e) / 0.25) * g;
    trail.forEach(([tx, ty], i) => {
      out.r += 0.11 * (1 - i / 3) * gauss(Math.hypot(u - tx, v - ty) / rb, 0.55) * g;
    });
    // The ground: a line of fuller dots that dents where the ball lands.
    if (Math.abs(v - ground - 0.5) < 0.6) {
      out.r += 0.08 * g;
      out.dy += 0.3 * impact * gauss(u - bx, 2.2) * g;
    }
    const height = clamp01((ground - rb - by) / lift);
    const sw = rb * (1.2 + 0.8 * height);
    out.r +=
      0.1 * (1 - 0.6 * height) * gauss((u - bx) / sw, 0.7) * gauss(v - ground - 0.5, 0.5) * g;
  };
}

/*
 * THE FILM STRIP: a band of film running sideways — sprocket holes along both
 * edges, frames with gaps between them, and in each frame a ball a little
 * further along than in the last, so the strip itself is a tiny animation.
 */
function filmstripMove(m: Move, s: number, grid: DotGrid): DotFn {
  const half = Math.min(grid.halfV * 0.8, 10);
  const g = presence(s, 420, 480);
  const dir = m.a > 0.5 ? 1 : -1;
  const off = dir * s * 0.0045;
  const rim = 2.1; // the film's edge, where the sprocket holes are
  const inner = half - rim;
  const FRAME = 2 * inner * 1.3; // a frame, a little wider than tall
  const PITCH = FRAME + 1.4;
  const mod = (x: number, n: number): number => ((x % n) + n) % n;
  return (u, v, _h, out) => {
    if (g <= 0.001) return;
    const av = Math.abs(v);
    if (av > half + 0.5) return;
    const x = u + off;
    if (av > inner - 0.35) {
      // The edge: solid film, holes punched in it at an even pace (soft-edged, so
      // a hole sliding past a dot opens over a few frames, not in one).
      const hx = mod(x, 2.4);
      const across = smooth((0.55 - Math.abs(av - (half - rim / 2))) / 0.3 + 0.5);
      const along = smooth((Math.min(hx, 1.1 - hx) + 0.15) / 0.3);
      const hole = across * (hx < 1.25 ? along : 0);
      const film = smooth((av - inner) / 0.5 + 0.5) * smooth((half + 0.5 - av) / 0.6);
      out.r += (0.21 - 0.33 * hole) * film * g;
      if (av > inner) return;
    }
    const k = Math.floor(x / PITCH);
    const fx = x - k * PITCH;
    const bar = smooth((fx - FRAME) / 0.45 + 0.5) + smooth(-fx / 0.45 + 0.5);
    if (bar > 0.02) out.r += 0.21 * Math.min(1, bar) * g; // the bar between two frames
    if (fx > FRAME) return;
    // A frame is a window; in it, a ball one step further on than in the last.
    const step = mod(k, 6) / 5;
    const bx = 1.8 + step * (FRAME - 3.6);
    const by = inner * 0.5 * Math.cos(step * Math.PI);
    const d = Math.hypot(fx - bx, v - by);
    out.r += (-0.05 + 0.3 * smooth((1.9 - d) / 0.8)) * g;
  };
}

/*
 * THE CLAPPERBOARD: a slate whose striped arm lifts, holds, and snaps shut —
 * the one object that only ever means "film" — and the snap sends a ring out.
 */
function clapperMove(_m: Move, s: number, grid: DotGrid): DotFn {
  const g = presence(s, 340, 420);
  const W = Math.min(grid.halfU * 1.2, grid.halfV * 2.1, 14);
  const Hb = W * 0.56;
  const left = -W / 2;
  const top = -Hb * 0.3;
  const bottom = top + Hb;
  const band = Hb * 0.22;
  const lift = -0.42;
  let ang: number;
  if (s < 900) ang = lift * (1 - (1 - s / 900) ** 3);
  else if (s < 1500) ang = lift;
  else ang = lift * (1 - smooth((s - 1500) / 140));
  if (s > 1640) ang += 0.04 * Math.sin((s - 1640) / 45) * Math.exp(-(s - 1640) / 110);
  const clap = s - 1640;
  const ca = Math.cos(-ang);
  const sa = Math.sin(-ang);
  // A stripe pattern with soft edges: a triangle wave through a smoothstep.
  const stripe = (a: number): number => {
    const tri = Math.abs(((((a / 3.4) % 1) + 1) % 1) - 0.5) * 2; // 0..1
    return 0.06 + 0.24 * smooth((tri - 0.5) / 0.25 + 0.5);
  };
  return (u, v, _h, out) => {
    if (g <= 0.001) return;
    let r = 0;
    // The slate: an outline, two written lines, a light fill.
    if (u > left && u < left + W && v > top + band && v < bottom) {
      const edge = Math.min(u - left, left + W - u, v - top - band, bottom - v);
      r = edge < 1.05 ? 0.24 : 0.06;
      for (const line of [0.45, 0.72]) {
        if (Math.abs(v - (top + band + (Hb - band) * line)) < 0.55 && u < left + W * 0.7) {
          r = Math.max(r, 0.16);
        }
      }
    }
    // The lower stick, fixed, its stripes one way.
    if (u > left && u < left + W && v > top && v <= top + band) r = stripe(u + (v - top));
    // The arm, hinged at the top-left, its stripes the other way.
    const dx = u - left;
    const dy = v - top;
    const ua = dx * ca - dy * sa;
    const va = dx * sa + dy * ca;
    const inArm =
      smooth(ua / 0.5 + 0.5) *
      smooth((W - ua) / 0.5 + 0.5) *
      smooth((va + band) / 0.5 + 0.5) *
      smooth(-va / 0.5 + 0.5);
    if (inArm > 0.01) r = Math.max(r, stripe(ua - va) * inArm);
    if (clap > 0 && clap < 520) {
      const d = Math.hypot(u - (left + W * 0.85), v - top);
      r += 0.2 * gauss(d - clap * 0.022, 0.9) * (1 - clap / 520);
    }
    out.r += r * g;
  };
}

/*
 * ONION SKIN: a ball tracing a lazy figure-eight with fainter, smaller copies of
 * itself behind — the animator's way of seeing motion.
 */
function onionMove(m: Move, s: number, grid: DotGrid): DotFn {
  const g = presence(s, 380, 460);
  const A = grid.halfU * 0.6;
  const B = grid.halfV * 0.48;
  const w = (Math.PI * 2) / SLOT_MS;
  const o = m.a * 6;
  const at = (t: number): [number, number] => [
    A * Math.sin(w * t + o),
    B * Math.sin(2 * (w * t + o)),
  ];
  const rb = Math.min(grid.halfV * 0.2, 2.7);
  const ghosts = [0, 1, 2, 3, 4, 5].map((k) => ({ p: at(s - k * 75), k }));
  return (u, v, _h, out) => {
    if (g <= 0.001) return;
    let r = 0;
    for (const { p, k } of ghosts) {
      const rr = rb * 0.86 ** k;
      r = Math.max(r, 0.3 * 0.7 ** k * smooth((rr - Math.hypot(u - p[0], v - p[1])) / 0.8 + 0.5));
    }
    out.r += r * g;
  };
}

// ─── 3D ──────────────────────────────────────────────────────────────────────

/*
 * THE CUBE: a cube tumbling slowly — its edges a line of fuller dots, bolder
 * the nearer they are, the hidden ones behind a faint line, and its faces shaded
 * a little by how much they face the light.
 */
const CUBE_FACES: readonly [number, number, number, readonly number[]][] = [
  [1, 0, 0, [1, 3, 7, 5]],
  [-1, 0, 0, [0, 4, 6, 2]],
  [0, 1, 0, [2, 6, 7, 3]],
  [0, -1, 0, [0, 1, 5, 4]],
  [0, 0, 1, [4, 5, 7, 6]],
  [0, 0, -1, [0, 2, 3, 1]],
];
function cubeMove(m: Move, s: number, grid: DotGrid): DotFn {
  const size = Math.min(grid.halfU, grid.halfV) * 0.5 * presence(s);
  const dir = m.b > 0.5 ? 1 : -1;
  const yaw = m.a * Math.PI * 2 + dir * s * 0.0006;
  const pitch = 0.5 + 0.14 * Math.sin(s / 1400 + m.c * 6);
  const pts: [number, number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const [x, y, z] = turn(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, yaw, pitch, 7);
    pts.push([x * size, y * size, z]);
  }
  const faces: { poly: number[]; light: number }[] = [];
  const front = new Set<string>();
  for (const [nx, ny, nz, idx] of CUBE_FACES) {
    const n = rotate(nx, ny, nz, yaw, pitch);
    if (n[2] <= 0.02) continue;
    faces.push({
      poly: idx.flatMap((k) => {
        const p = pts[k] as [number, number, number];
        return [p[0], p[1]];
      }),
      light: clamp01(dot3(n, LIGHT)),
    });
    for (let e = 0; e < 4; e++) {
      const p = idx[e] as number;
      const q = idx[(e + 1) % 4] as number;
      front.add(p < q ? `${p}-${q}` : `${q}-${p}`);
    }
  }
  const lines: { e: [number, number, number, number]; w: number }[] = [];
  for (let p = 0; p < 8; p++) {
    for (const bit of [1, 2, 4]) {
      const q = p | bit;
      if (q === p) continue;
      const [ax, ay, az] = pts[p] as [number, number, number];
      const [bx, by, bz] = pts[q] as [number, number, number];
      const near = clamp01(((az + bz) / 2 + 1.7) / 3.4);
      lines.push({
        e: [ax, ay, bx, by],
        w: front.has(`${p}-${q}`) ? 0.18 + 0.12 * near : 0.06,
      });
    }
  }
  const on = size > 0.05;
  return (u, v, _h, out) => {
    if (!on) return;
    let face = 0;
    for (const f of faces) {
      face = Math.max(face, cover(sdConvex(u, v, f.poly)) * (0.015 + 0.13 * f.light));
    }
    out.r += face;
    let best = 0;
    for (const { e, w } of lines) {
      best = Math.max(best, w * gauss(segDist(u, v, e[0], e[1], e[2], e[3]), 0.5));
    }
    out.r += best;
  };
}

/*
 * THE MOON: a ball whose light circles it, so the line between lit and dark
 * glides across like the phases of the moon, with a small highlight riding the
 * lit side and faint latitude lines for its roundness.
 */
function moonMove(m: Move, s: number, grid: DotGrid): DotFn {
  const R = Math.min(grid.halfU, grid.halfV) * 0.7 * presence(s, 600);
  const th = m.a * Math.PI * 2 + s * 0.0019 * (m.b > 0.5 ? 1 : -1);
  const L = (() => {
    const x = Math.sin(th);
    const y = -0.35;
    const z = Math.cos(th);
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  })();
  const H = (() => {
    const x = L[0] as number;
    const y = L[1] as number;
    const z = (L[2] as number) + 1;
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  })();
  return (u, v, _h, out) => {
    if (R < 0.2) return;
    const d = Math.hypot(u, v);
    const rim = cover(d - R);
    if (d > R + 0.6) {
      out.r += 0.05 * gauss(d - R, 0.5);
      return;
    }
    const k = Math.min(d, R * 0.999) / Math.max(d, 1e-6);
    const n = [(u * k) / R, (v * k) / R, Math.sqrt(Math.max(0, 1 - ((d * k) / R) ** 2))];
    const lit = clamp01(dot3(n, L));
    const spec = clamp01(dot3(n, H)) ** 14;
    const lat = gauss(Math.sin(Math.asin(n[1] as number) * 3), 0.12);
    out.r +=
      rim * (0.02 + 0.3 * lit ** 0.9 + 0.12 * spec + 0.05 * lat * (0.3 + lit)) +
      (1 - rim) * 0.05 * gauss(d - R, 0.5);
  };
}

/*
 * THE VOXEL STACK: cubes dropping in one at a time with a little bounce,
 * building a stepped block — seen from the classic three-quarter view, the top
 * faces lightest, a seam between every face.
 */
/* A stepped stack: a 2×2 base, two on the back row, one on top — few enough
   that each cube is several dots wide on the small 3D card (SEEN with ten: a
   scatter). Centred on the origin. */
const VOXELS: readonly [number, number, number][] = [
  [-0.5, 0, -0.5],
  [0.5, 0, -0.5],
  [-0.5, 0, 0.5],
  [0.5, 0, 0.5],
  [-0.5, 1, -0.5],
  [0.5, 1, -0.5],
  [-0.5, 2, -0.5],
];
const easeOutBack = (x: number): number => {
  const c = 1.6;
  const t = clamp01(x) - 1;
  return 1 + (c + 1) * t * t * t + c * t * t;
};
function voxelsMove(m: Move, s: number, grid: DotGrid): DotFn {
  // Big enough that a face is several dots across (SEEN at 0.26: two dots, all seam).
  const e = Math.min(grid.halfU, grid.halfV) * 0.42;
  const yaw = Math.PI / 4 + 0.2 * Math.sin(s / 1600 + m.a * 6);
  /* Looked at from ABOVE (a negative tilt): with a positive one the camera sat
     under the stack and every top face pointed away (SEEN: a scatter of dots). */
  const pitch = -0.62;
  const leave = smooth((s - SLOT_MS + 260) / 420);
  type Face = { poly: number[]; light: number; edges: number[] };
  const cubes: { depth: number; faces: Face[] }[] = [];
  VOXELS.forEach(([x, y, z], k) => {
    const drop = easeOutBack((s - 120 - k * 200) / 360);
    if (drop <= 0.001) return;
    const lift = (1 - drop) * 5 + leave * 7;
    const cx = x;
    const cy = -(y + 0.5) - lift; // up is -y on the card
    const cz = z;
    const corner = (i: number): [number, number] => {
      const [px, py] = rotate(
        cx + (i & 1 ? 0.5 : -0.5),
        cy + (i & 2 ? 0.5 : -0.5),
        cz + (i & 4 ? 0.5 : -0.5),
        yaw,
        pitch,
      );
      return [px * e, (py + 1.1) * e];
    };
    const pts = Array.from({ length: 8 }, (_, i) => corner(i));
    const faces: Face[] = [];
    for (const [nx, ny, nz, idx] of CUBE_FACES) {
      const n = rotate(nx, ny, nz, yaw, pitch);
      if (n[2] <= 0.02) continue;
      const poly = idx.flatMap((i) => pts[i] as [number, number]);
      faces.push({ poly, light: clamp01(dot3(n, LIGHT)), edges: poly });
    }
    cubes.push({ depth: rotate(cx, cy, cz, yaw, pitch)[2], faces });
  });
  cubes.sort((a, b) => b.depth - a.depth); // nearest first
  return (u, v, _h, out) => {
    // The nearest cube that covers the dot paints it, in one of three tones —
    // top, lit side, shade side — which is what tells the faces apart.
    for (const c of cubes) {
      for (const f of c.faces) {
        const sd = sdConvex(u, v, f.poly);
        if (sd > 0.35) continue;
        out.r += cover(sd) * (0.07 + 0.27 * f.light);
        return;
      }
    }
  };
}

/*
 * THE TORUS: a ring doughnut tumbling, its hole opening and closing as it turns
 * — the one shape whose silhouette can only mean rotation. Shaded by marching a
 * ray per dot into its distance field.
 */
function torusMove(m: Move, s: number, grid: DotGrid): DotFn {
  const S = Math.min(grid.halfU, grid.halfV) * 0.95 * presence(s, 560);
  const R1 = 0.56 * S;
  const r2 = 0.25 * S;
  const ax = m.a * 6 + s * 0.0011;
  const az = 0.4 * ax + m.b * 2;
  // Object = Rz(az)·Rx(ax); a view ray goes into object space by the inverse.
  const cx = Math.cos(ax);
  const sx = Math.sin(ax);
  const cz = Math.cos(az);
  const sz = Math.sin(az);
  const toObj = (x: number, y: number, z: number): [number, number, number] => {
    // Rz(-az)
    const x1 = x * cz + y * sz;
    const y1 = -x * sz + y * cz;
    // Rx(-ax)
    return [x1, y1 * cx + z * sx, -y1 * sx + z * cx];
  };
  const dir = toObj(0, 0, -1);
  const light = toObj(LIGHT[0], LIGHT[1], LIGHT[2]);
  const sdf = (x: number, y: number, z: number): number =>
    Math.hypot(Math.hypot(x, z) - R1, y) - r2;
  const reach = R1 + r2 + 0.8;
  return (u, v, _h, out) => {
    if (S < 0.3 || Math.abs(u) > reach || Math.abs(v) > reach) return;
    const o = toObj(u, v, S * 2);
    let t = 0;
    let closest = Infinity;
    for (let i = 0; i < 28; i++) {
      const x = o[0] + dir[0] * t;
      const y = o[1] + dir[1] * t;
      const z = o[2] + dir[2] * t;
      const d = sdf(x, y, z);
      if (d < 0.02) {
        const k = 0.05;
        const n = [
          sdf(x + k, y, z) - sdf(x - k, y, z),
          sdf(x, y + k, z) - sdf(x, y - k, z),
          sdf(x, y, z + k) - sdf(x, y, z - k),
        ];
        const nl = Math.hypot(n[0] as number, n[1] as number, n[2] as number) || 1;
        const lit = clamp01(dot3(n, light) / nl);
        out.r += 0.04 + 0.3 * (0.2 + 0.8 * lit) ** 0.9;
        return;
      }
      closest = Math.min(closest, d);
      t += d;
      if (t > S * 4) break;
    }
    // A ray that grazes the ring: a softer dot, so the silhouette has no stair.
    out.r += 0.16 * smooth(1 - closest / 0.6);
  };
}

/*
 * THE BUILD: an octahedron drawn edge by edge by a bright pen as it turns, its
 * faces flooding in with light once the last edge closes — geometry being made.
 */
const OCTA_V: readonly [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const OCTA_E: readonly [number, number][] = [
  [0, 2],
  [2, 1],
  [1, 3],
  [3, 0],
  [0, 4],
  [4, 1],
  [1, 5],
  [5, 0],
  [2, 4],
  [4, 3],
  [3, 5],
  [5, 2],
];
function buildMove(m: Move, s: number, grid: DotGrid): DotFn {
  const S = Math.min(grid.halfU, grid.halfV) * 0.68 * (1 - smooth((s - SLOT_MS + 200) / 500));
  const yaw = m.a * 6 + s * 0.0008;
  const pitch = 0.45;
  const P = OCTA_V.map(([x, y, z]) => {
    const [px, py, pz] = turn(x, y, z, yaw, pitch, 7);
    return [px * S, py * S, pz] as [number, number, number];
  });
  const drawn = OCTA_E.map(([a, b], k) => {
    const p = clamp01((s - 80 - k * 95) / 150);
    const A = P[a] as [number, number, number];
    const B = P[b] as [number, number, number];
    return { ax: A[0], ay: A[1], bx: A[0] + (B[0] - A[0]) * p, by: A[1] + (B[1] - A[1]) * p, p };
  });
  const flood = smooth((s - 1420) / 520);
  const faces: { poly: number[]; light: number }[] = [];
  for (const sx of [1, -1]) {
    for (const sy of [1, -1]) {
      for (const sz of [1, -1]) {
        const n = rotate(sx, sy, sz, yaw, pitch);
        if (n[2] <= 0.02) continue;
        const ids = [sx > 0 ? 0 : 1, sy > 0 ? 2 : 3, sz > 0 ? 4 : 5];
        faces.push({
          poly: ids.flatMap((i) => {
            const q = P[i] as [number, number, number];
            return [q[0], q[1]];
          }),
          light: clamp01(dot3(n, LIGHT) / Math.sqrt(3)),
        });
      }
    }
  }
  return (u, v, _h, out) => {
    if (S < 0.3) return;
    let r = 0;
    for (const e of drawn) {
      if (e.p <= 0) continue;
      r = Math.max(r, 0.25 * gauss(segDist(u, v, e.ax, e.ay, e.bx, e.by), 0.48));
      if (e.p < 1) r = Math.max(r, 0.36 * smooth((1 - Math.hypot(u - e.bx, v - e.by)) / 0.5));
    }
    if (flood > 0) {
      let face = 0;
      for (const f of faces) {
        face = Math.max(face, cover(sdConvex(u, v, f.poly)) * (0.03 + 0.22 * f.light));
      }
      r += face * flood;
    }
    out.r += r;
  };
}

/**
 * What lies under every move.
 *  image  the field breathes; one faint point wanders through it
 *  video  the whole frame weaves a little, as film does in a projector, and a
 *         soft band rolls slowly down it
 *  3d     a floor in perspective below a horizon, its grid turning slowly,
 *         fading into the distance
 * Reduce Motion is one soft swell in the middle, still.
 */
function prepareBase(
  theme: FieldTheme,
  t: number,
  grid: DotGrid,
  seed: number,
  still: boolean,
): DotFn {
  if (still) {
    const w = Math.min(grid.halfU, grid.halfV) * 0.55;
    return (u, v, _h, out) => {
      out.r += 0.16 * gauss(Math.hypot(u, v), w);
    };
  }
  const k = t / 1000;
  if (theme === 'video') {
    const wx = 0.07 * Math.sin(t / 730) * Math.sin(t / 2300 + 1);
    const wy = 0.06 * Math.sin(t / 910 + 1.3);
    const span = grid.halfV * 2 + 8;
    const pos = -grid.halfV - 4 + ((t % 5200) / 5200) * span;
    return (u, v, _h, out) => {
      out.dx += wx;
      out.dy += wy;
      out.r += 0.035 * gauss(v - pos, 1.6) + 0.015 * Math.sin(0.3 * u + k);
    };
  }
  if (theme === '3d') {
    const horizon = -grid.halfV * 0.05;
    const F = grid.halfV * 1.4;
    const spin = (t / 24_000) * Math.PI * 2;
    const cs = Math.cos(spin);
    const sn = Math.sin(spin);
    return (u, v, _h, out) => {
      if (v <= horizon + 0.6) {
        out.r -= 0.025 * smooth((horizon - v) / grid.halfV); // above it: a touch of depth
        return;
      }
      const z = F / (v - horizon);
      const X = (u * z) / F;
      const xr = X * cs - z * sn;
      const zr = X * sn + z * cs;
      const lx = Math.abs(((((xr / 1.5) % 1) + 1.5) % 1) - 0.5) * 1.5;
      const lz = Math.abs(((((zr / 1.5) % 1) + 1.5) % 1) - 0.5) * 1.5;
      const near = Math.min(lx, lz) * (F / z);
      out.r += 0.06 * gauss(near, 0.45) * Math.exp(-z / 7);
    };
  }
  const [lu, lv] = wander(t * 0.7 + seed * 13, grid.halfU, grid.halfV, 7);
  return (u, v, _h, out) => {
    out.r +=
      0.025 * Math.sin(0.31 * u + k * 0.8) * Math.sin(0.27 * v - k * 0.6) +
      0.07 * gauss(Math.hypot(u - lu, v - lv), 4);
  };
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
  theme: FieldTheme = 'image',
): DotFrame {
  const cur = Math.max(0, Math.floor(t / SLOT_MS));
  const moves: { m: Move; w: number; fn: DotFn }[] = [];
  if (!still) {
    for (const i of [cur - 1, cur]) {
      if (i < 0) continue;
      const w = moveWeight(i, t);
      if (w <= 0.001) continue;
      const m = moveAt(i, seed, theme);
      moves.push({ m, w, fn: prepareMove(m, t - i * SLOT_MS, grid) });
    }
  }
  const base = prepareBase(theme, t, grid, seed, still);
  const acc: Acc = { r: 0, dx: 0, dy: 0 };
  for (let i = 0; i < grid.count; i++) {
    const u = grid.us[i] as number;
    const v = grid.vs[i] as number;
    const h = grid.hash[i] as number;
    acc.r = 0;
    acc.dx = 0;
    acc.dy = 0;
    base(u, v, h, acc);
    let r = R_REST + acc.r;
    let dx = acc.dx;
    let dy = acc.dy;
    for (const { w, fn } of moves) {
      acc.r = 0;
      acc.dx = 0;
      acc.dy = 0;
      fn(u, v, h, acc);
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
  let top: MoveKind = OPENERS[theme];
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

/**
 * THE SHAPE A DOT IS DRAWN AS — a rounded square, the old cascade's block (the
 * user, 2026-11-27: "try instead of circles the rounded corner squares like from
 * the cascade animation"). The same rule the cascade used: a small one is a dot
 * (its corners have eaten it, radius = half its side) and a large one takes the
 * app icon's corner (ICON_ROUND), blended as a FRACTION of its own side so a
 * corner can never be wider than the square. 0.92 keeps the largest squares a
 * hair apart, as the cascade's blocks were (its 12.5 on a 14 pitch).
 *
 * `r` in pitches; returns the half-side and the corner radius, in pitches.
 */
export function dotShape(r: number): { half: number; corner: number } {
  const half = Math.max(0, r) * 0.92;
  const heat = clamp01((r - R_REST) / (R_MAX - R_REST));
  return { half, corner: 2 * half * (0.5 + (ICON_ROUND - 0.5) * heat) };
}

/** How bright a dot of radius `r` (pitches) is drawn: the larger, the stronger. */
export function dotAlpha(r: number): number {
  return 0.42 + 0.58 * smooth((r - 0.1) / 0.34);
}
