/**
 * THE VIDEO EDITOR, AS RULES — no React, no IPC, so every decision the Video
 * workspace's Editor layout makes can be pinned by a test.
 *
 * The design (direction A, deliverables/ui-design/video-editor/proto-a): the
 * image editor's anatomy with a clip where the picture was; one new surface,
 * the SHOT BAR of the video's frames under the player; takes in the strip above
 * the composer; one "Video settings" chip; a rail of Select, Trim, Extend |
 * Grab a frame | Presets; History and Shots in one panel, closed by default.
 *
 * WHAT IS REAL. Checked against what the app does (use-studio, the gen
 * backends in electron/gen, the Swift helper in packages/pi-mac):
 *
 *   real         text to video (one take per send) · takes · history · playback
 *                across shots · trim · split · join · leave a shot out · grab a
 *                frame (to the Image Workspace, or saved) · export of a single
 *                take (a copy) and of a cut (AVFoundation, through pi-mac
 *                `--video-export`) · sound off (the clip plays and exports silent)
 *   not yet      a picture as the first frame and Extend — both need picture-to-
 *                video, and the video graphs here start from words only · a
 *                chosen frame rate — each graph renders at its own fixed rate
 *
 * A VIDEO is an ordered list of SHOTS. A shot is a take (one generated or added
 * clip) and the range of it that plays. Before anything is cut or joined the
 * video is just the take on screen, whole (`docOf`).
 */
import type { RailItem } from '../EditorParts';
import type { Preset } from '../editor-model';

// ── the rail ──────────────────────────────────────────────────────────────

export type VideoToolId = 'select' | 'trim' | 'extend' | 'frame' | 'presets';

/** Five tools in three groups; `gap` is the air between groups. */
export const VIDEO_RAIL: readonly (Omit<RailItem<VideoToolId>, 'icon'> | 'gap')[] = [
  { id: 'select', label: 'Select', key: 'V' },
  { id: 'trim', label: 'Trim', key: 'T' },
  { id: 'extend', label: 'Extend', key: 'E' },
  'gap',
  { id: 'frame', label: 'Grab a frame', key: 'F' },
  'gap',
  { id: 'presets', label: 'Presets', key: 'P' },
];

/** The tool a key picks, or null. Case-insensitive. */
export function videoToolForKey(key: string): VideoToolId | null {
  const k = key.toUpperCase();
  for (const t of VIDEO_RAIL) if (t !== 'gap' && t.key === k) return t.id;
  return null;
}

export const NO_CLIP = 'Make a clip first';

/**
 * WHY A TOOL CANNOT RUN NOW, or null — what the rail dims and says on hover.
 * `moving`: the clip on screen is a video file (a HyperFrames animation is a
 * moving picture with no frames to seek, so it cannot be trimmed).
 */
export function videoToolOff(
  id: VideoToolId,
  ctx: { readonly hasClip: boolean; readonly moving: boolean },
): string | null {
  if (id === 'select' || id === 'presets') return null;
  if (!ctx.hasClip) return NO_CLIP;
  if (id === 'extend') return 'Not available yet';
  if (!ctx.moving)
    return id === 'trim' ? 'Only a video clip can be trimmed' : 'Only from a video clip';
  return null;
}

/** What has no engine yet, and why — in the words the control says when pressed. */
export const VIDEO_NOT_YET = {
  extend:
    "Extend isn't available yet: it makes a new clip that starts on this one's last frame, and Bobble's video models only start from words so far. Make a new take and join it on instead.",
  firstFrame:
    "Starting from a picture isn't available yet: Bobble's video models only start from words so far. Describe the first shot instead.",
} as const;

/**
 * PRESETS: kinds of shot, each a prompt that says its camera move first —
 * which is what a clip needs (the enhancer's own rule). A take is made from
 * words, so a preset is the same with a clip up or without one. "From a
 * picture" is shown and says why it cannot run yet.
 */
export const VIDEO_PRESETS: readonly Preset[] = [
  {
    id: 'push',
    title: 'Slow push in',
    hint: 'The camera eases closer',
    prompt: 'A slow push in toward a lighthouse on a cliff at dusk, waves breaking below',
  },
  {
    id: 'orbit',
    title: 'Orbit',
    hint: 'Circle the subject',
    prompt: 'The camera slowly orbits a ceramic vase on a turning stand, soft studio light',
  },
  {
    id: 'timelapse',
    title: 'Time-lapse',
    hint: 'Hours in seconds',
    prompt: 'A time-lapse of clouds racing over a mountain ridge, the light changing fast',
  },
  {
    id: 'aerial',
    title: 'Aerial',
    hint: 'Gliding over a place',
    prompt: 'An aerial shot gliding low over a winding river through an autumn forest',
  },
  {
    id: 'handheld',
    title: 'Handheld',
    hint: 'A walk, documentary feel',
    prompt: 'A handheld shot walking through a busy night market, warm lights, natural sway',
  },
  {
    id: 'macro',
    title: 'Macro',
    hint: 'Very close, shallow focus',
    prompt: 'An extreme close-up of dew drops sliding down a leaf, shallow depth of field',
  },
  {
    id: 'turntable',
    title: 'Product turn',
    hint: 'A slow turn on a plinth',
    prompt: 'A wristwatch slowly turning on a pale stone plinth, clean studio light',
  },
  {
    id: 'dusk',
    title: 'Golden dusk',
    hint: 'Warm, low light',
    prompt: 'A red paper boat drifting across calm water at dusk, warm low light, slow push in',
  },
  {
    id: 'firstFrame',
    title: 'From a picture',
    hint: 'A picture as the first frame',
    prompt: '',
    notYet: VIDEO_NOT_YET.firstFrame,
  },
];

// ── the composer ──────────────────────────────────────────────────────────

export interface VideoComposerContext {
  readonly hasClip: boolean;
  readonly tool: VideoToolId;
  /** Shots in the video (more than one: a new take is for the selected shot). */
  readonly shots: number;
  /** The shot the tools act on, 0-based. */
  readonly selected: number;
}

/** What send does now: make a take, or nothing (a tool's strip owns the moment). */
export function videoSendKind(ctx: VideoComposerContext, typed: string): 'generate' | null {
  if (typed.trim() === '') return null;
  if (ctx.tool === 'trim' || ctx.tool === 'frame' || ctx.tool === 'extend') return null;
  return 'generate';
}

/** The composer's placeholder names what send will do. */
export function videoPlaceholder(ctx: VideoComposerContext): string {
  if (ctx.tool === 'trim') return 'Trimming needs no words. Drag the ends, then Done.';
  if (ctx.tool === 'frame') return 'Grabbing a frame needs no words. Pick where it goes.';
  if (ctx.tool === 'extend') return 'Extend is not available yet';
  if (!ctx.hasClip) return 'Describe a shot…';
  if (ctx.shots > 1) return `Describe a new take of shot ${ctx.selected + 1}…`;
  return 'Describe a new take…';
}

// ── models and what a take costs ──────────────────────────────────────────

/** A catalog entry, reduced to what the editor reads. */
export interface VideoModelLike {
  readonly id: string;
  readonly label: string;
  readonly reserved?: boolean;
  readonly recommended?: boolean;
}

/**
 * "Recommended", resolved the way main resolves it (gen-service
 * `defaultVideoModel`): a runnable recommended model, else the first runnable,
 * else whatever is first — so the top bar names the model that will run.
 */
export function recommendedVideoModel<T extends VideoModelLike>(models: readonly T[]): T | null {
  const usable = models.filter((m) => m.reserved !== true);
  return (
    usable.find((m) => m.recommended === true) ??
    usable[0] ??
    models.find((m) => m.recommended === true) ??
    models[0] ??
    null
  );
}

/** "LTX-2.5 22B distilled (video + audio)" → "LTX-2.5": the name the top bar has room for. */
export function shortModelName(label: string): string {
  const bare = label.replace(/\s*\(.*\)\s*$/, '').trim();
  const cut = bare.replace(/\s+\d+(\.\d+)?B\b.*$/i, '').replace(/\s+distilled\b.*$/i, '');
  return cut.trim() === '' ? bare : cut.trim();
}

/**
 * THE RATE EACH MODEL'S GRAPH RENDERS AT. The graphs fix it in their
 * `CreateVideo` node (Wan at 16, LTX and MiniMax H3 at 24) and only the frame
 * COUNT is bound, so the editor asks for `seconds × this` frames — or a 4 s
 * Wan clip would come back 6 s long. A chosen rate needs each graph to take
 * it, which is why Video settings shows the rate and does not offer a choice.
 */
const GRAPH_FPS: Readonly<Record<string, number>> = { 'wan2.1-t2v-1.3b': 16 };

export function frameRateOf(modelId: string | null | undefined): number {
  return (modelId !== null && modelId !== undefined ? GRAPH_FPS[modelId] : undefined) ?? 24;
}

/** Models that decode a sound track with the picture. */
export function makesSound(modelId: string | null | undefined): boolean {
  return modelId?.startsWith('ltx-2.5') === true;
}

/**
 * MEASURED, on the M5 Pro 24 GB the catalog notes name: LTX-2.5 at Q2_K made
 * 49 frames at 640×352 in 195 s; Wan2.1 1.3B made 33 frames at 416×416 in 178 s.
 */
const MEASURED: Readonly<
  Record<string, { readonly frames: number; readonly pixels: number; readonly seconds: number }>
> = {
  'ltx-2.5-distilled': { frames: 49, pixels: 640 * 352, seconds: 195 },
  'wan2.1-t2v-1.3b': { frames: 33, pixels: 416 * 416, seconds: 178 },
};

/**
 * "96 frames. About 10 min, measured on an M5 Pro." — the Length row names its
 * cost in frames always, and in minutes only for a model with a measured run,
 * scaled by frames × pixels from that run and saying where it was measured.
 */
export function lengthLine(
  seconds: number,
  size: string,
  modelId: string | null | undefined,
): string {
  const fps = frameRateOf(modelId);
  const frames = Math.round(seconds * fps);
  const base = `${frames} frames.`;
  const ref = modelId !== null && modelId !== undefined ? MEASURED[modelId] : undefined;
  const px = pixelsOf(size);
  if (ref === undefined || px === null) return base;
  const secs = ref.seconds * ((frames * px) / (ref.frames * ref.pixels));
  return `${base} About ${roughMinutes(secs)}, measured on an M5 Pro.`;
}

function pixelsOf(size: string): number | null {
  const m = /^(\d+)x(\d+)$/.exec(size.trim());
  return m === null ? null : Number(m[1]) * Number(m[2]);
}

function roughMinutes(secs: number): string {
  if (secs < 90) return `${Math.max(10, Math.round(secs / 10) * 10)} s`;
  const min = secs / 60;
  return `${min < 10 ? Math.round(min) : Math.round(min / 5) * 5} min`;
}

/** "768 × 432. The size the model was trained at." */
export function sizeLine(size: string, long: number): string {
  const px = size.replace('x', ' × ');
  if (long <= 512) return `${px}. The fastest, for trying an idea.`;
  if (long >= 1024) return `${px}. Several times the minutes of Standard.`;
  return `${px}. The size the model was trained at.`;
}

// ── takes ─────────────────────────────────────────────────────────────────

/** A clip the workspace has: one generated take, or one added from this Mac. */
export interface Take {
  readonly path: string;
  /** A URL to play it with when the path is outside the served folders. */
  readonly src?: string;
  /** "Take 3" — its place, oldest first. */
  readonly label: string;
  /** What made it (the prompt), or the file's name. */
  readonly prompt: string;
  readonly at: number;
  /** `video`: a file the player can seek. `image`: an animated picture (HyperFrames). */
  readonly kind: 'video' | 'image';
  readonly model?: string;
}

/** A run as the studio stores it (use-studio StudioRun), reduced to what takes need. */
export interface VideoRunLike {
  readonly prompt: string;
  readonly at: number;
  readonly model?: string;
  readonly items: readonly { readonly path: string; readonly kind: string }[];
}

export interface AddedClip {
  readonly path: string;
  readonly src?: string;
  readonly name: string;
  readonly at: number;
}

/** Every take, oldest first, numbered in that order. */
export function takesOf(runs: readonly VideoRunLike[], added: readonly AddedClip[]): Take[] {
  const all: Omit<Take, 'label'>[] = [];
  for (const r of runs) {
    for (const item of r.items) {
      if (item.kind !== 'video' && item.kind !== 'image') continue;
      all.push({
        path: item.path,
        prompt: r.prompt,
        at: r.at,
        kind: item.kind,
        ...(r.model !== undefined ? { model: r.model } : {}),
      });
    }
  }
  for (const a of added) {
    all.push({
      path: a.path,
      prompt: a.name,
      at: a.at,
      kind: 'video',
      ...(a.src !== undefined ? { src: a.src } : {}),
    });
  }
  all.sort((p, q) => p.at - q.at);
  return all.map((t, i) => ({ ...t, label: `Take ${i + 1}` }));
}

// ── shots and the timeline ────────────────────────────────────────────────

export interface Shot {
  readonly id: string;
  /** The take's file. */
  readonly path: string;
  readonly src?: string;
  /** The whole clip, in seconds. */
  readonly duration: number;
  /** The range that plays, in the clip's own seconds. */
  readonly in: number;
  readonly out: number;
  /** Left out: listed, but skipped by playback and export. */
  readonly off?: boolean;
}

/** A shot is never cut shorter than this. */
export const MIN_SHOT = 0.2;

const EPS = 1e-3;

export function shotLength(s: Shot): number {
  return Math.max(0, s.out - s.in);
}

function plays(s: Shot): boolean {
  return s.off !== true && shotLength(s) > EPS;
}

/** The whole take, as one shot. */
export function wholeShot(
  take: { readonly path: string; readonly src?: string },
  duration: number,
  id: string,
): Shot {
  return {
    id,
    path: take.path,
    ...(take.src !== undefined ? { src: take.src } : {}),
    duration,
    in: 0,
    out: duration,
  };
}

/** How long the video plays, shots left out not counted. */
export function totalLength(shots: readonly Shot[]): number {
  return shots.reduce((sum, s) => (plays(s) ? sum + shotLength(s) : sum), 0);
}

/** Where shot `index` starts on the video's clock (where it would, if left out). */
export function startOf(shots: readonly Shot[], index: number): number {
  let t = 0;
  for (let i = 0; i < index && i < shots.length; i++) {
    const s = shots[i] as Shot;
    if (plays(s)) t += shotLength(s);
  }
  return t;
}

/**
 * The shot playing at `t` on the video's clock and the moment of its clip —
 * past the end, the last frame of the last shot; null with nothing to play.
 */
export function locate(
  shots: readonly Shot[],
  t: number,
): { readonly index: number; readonly local: number } | null {
  let acc = 0;
  let last: number | null = null;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i] as Shot;
    if (!plays(s)) continue;
    const len = shotLength(s);
    if (t < acc + len - EPS) return { index: i, local: s.in + Math.max(0, t - acc) };
    acc += len;
    last = i;
  }
  if (last === null) return null;
  const s = shots[last] as Shot;
  return { index: last, local: s.out };
}

/** The next shot that plays after `index`, or null. */
export function nextPlaying(shots: readonly Shot[], index: number): number | null {
  for (let i = index + 1; i < shots.length; i++) if (plays(shots[i] as Shot)) return i;
  return null;
}

/** A shot's range, kept inside its clip and never shorter than MIN_SHOT. */
export function trimShot(s: Shot, nextIn: number, nextOut: number): Shot {
  const min = Math.min(MIN_SHOT, s.duration);
  const out = Math.min(s.duration, Math.max(nextOut, min));
  const inn = Math.max(0, Math.min(nextIn, out - min));
  return { ...s, in: inn, out: Math.max(out, inn + min) };
}

/**
 * Cut the shot under `t` in two at that moment. Null when `t` is within
 * MIN_SHOT of either end of its shot: a sliver is not a shot.
 */
export function splitAt(shots: readonly Shot[], t: number, newId: string): Shot[] | null {
  const at = locate(shots, t);
  if (at === null) return null;
  const s = shots[at.index] as Shot;
  if (at.local - s.in < MIN_SHOT - EPS || s.out - at.local < MIN_SHOT - EPS) return null;
  const left: Shot = { ...s, out: at.local };
  const right: Shot = { ...s, id: newId, in: at.local };
  return [...shots.slice(0, at.index), left, right, ...shots.slice(at.index + 1)];
}

/** Shot `i` and the next are two halves of one cut: the same clip, end to start. */
export function canJoin(shots: readonly Shot[], i: number): boolean {
  const a = shots[i];
  const b = shots[i + 1];
  return (
    a !== undefined &&
    b !== undefined &&
    a.path === b.path &&
    a.off !== true &&
    b.off !== true &&
    Math.abs(a.out - b.in) < EPS
  );
}

/** Put a split back together. Unchanged when the two cannot join. */
export function joinWithNext(shots: readonly Shot[], i: number): Shot[] {
  if (!canJoin(shots, i)) return [...shots];
  const a = shots[i] as Shot;
  const b = shots[i + 1] as Shot;
  return [...shots.slice(0, i), { ...a, out: b.out }, ...shots.slice(i + 2)];
}

/** JOIN a take on: a new shot right after `after` (at the end when out of range). */
export function addShot(shots: readonly Shot[], after: number, shot: Shot): Shot[] {
  const at = after < 0 || after >= shots.length ? shots.length : after + 1;
  return [...shots.slice(0, at), shot, ...shots.slice(at)];
}

/** A different take in a shot's place, whole. */
export function replaceShot(shots: readonly Shot[], index: number, shot: Shot): Shot[] {
  if (index < 0 || index >= shots.length) return [...shots];
  return shots.map((s, i) => (i === index ? shot : s));
}

/** Leave a shot out of the video, or put it back. */
export function toggleShot(shots: readonly Shot[], index: number): Shot[] {
  return shots.map((s, i) => {
    if (i !== index) return s;
    if (s.off === true) {
      const { off: _off, ...rest } = s;
      return rest;
    }
    return { ...s, off: true };
  });
}

/** The video's shots, or the take on screen whole when nothing is cut or joined. */
export function docOf(
  shots: readonly Shot[] | null,
  take: { readonly path: string; readonly src?: string } | null,
  durations: Readonly<Record<string, number>>,
): Shot[] {
  if (shots !== null) return [...shots];
  if (take === null) return [];
  const d = durations[take.path] ?? 0;
  return [wholeShot(take, d, `take:${take.path}`)];
}

// ── the shot bar ──────────────────────────────────────────────────────────

export interface Segment {
  /** Index into the shots. */
  readonly index: number;
  readonly x: number;
  readonly w: number;
  /** The clip seconds this segment draws, left edge to right edge. */
  readonly from: number;
  readonly to: number;
}

/**
 * The shot bar's segments: one per playing shot, as wide as its length, with
 * `gap` px between. `expand` draws one shot at its whole clip (Trim shows what
 * is cut away, dimmed, beside what is kept).
 */
export function barLayout(
  shots: readonly Shot[],
  width: number,
  gap: number,
  expand: number | null = null,
): Segment[] {
  const shown = shots
    .map((s, index) => ({ s, index }))
    .filter(({ s, index }) => plays(s) || index === expand);
  if (shown.length === 0 || !(width > 0)) return [];
  const span = (s: Shot, index: number): [number, number] =>
    index === expand ? [0, s.duration] : [s.in, s.out];
  const total = shown.reduce((sum, { s, index }) => {
    const [a, b] = span(s, index);
    return sum + Math.max(0, b - a);
  }, 0);
  const usable = Math.max(0, width - gap * (shown.length - 1));
  let x = 0;
  return shown.map(({ s, index }) => {
    const [from, to] = span(s, index);
    const w = total > 0 ? (usable * Math.max(0, to - from)) / total : usable / shown.length;
    const seg = { index, x, w, from, to };
    x += w + gap;
    return seg;
  });
}

/** Where a moment of a shot's clip sits on the bar, in px; null when off the bar. */
export function xOf(layout: readonly Segment[], index: number, local: number): number | null {
  const seg = layout.find((g) => g.index === index);
  if (seg === undefined) return null;
  const span = seg.to - seg.from;
  const f = span > 0 ? (local - seg.from) / span : 0;
  return seg.x + Math.max(0, Math.min(1, f)) * seg.w;
}

/**
 * The shot and clip moment under `x` on the bar — a gap belongs to the shot
 * on its left; past either end, the first or last moment.
 */
export function atX(
  layout: readonly Segment[],
  x: number,
): { readonly index: number; readonly local: number } | null {
  if (layout.length === 0) return null;
  let seg = layout[0] as Segment;
  for (const g of layout) if (x >= g.x) seg = g;
  const f = seg.w > 0 ? (x - seg.x) / seg.w : 0;
  return { index: seg.index, local: seg.from + Math.max(0, Math.min(1, f)) * (seg.to - seg.from) };
}

/** How many frames a segment this wide shows, at the bar's height. */
export function tilesFor(width: number, height: number): number {
  return Math.max(1, Math.round(width / (height * 1.6)));
}

/** The moments a strip of `n` frames shows across `from`–`to`: each tile's middle. */
export function tileTimes(from: number, to: number, n: number): number[] {
  const count = Math.max(1, Math.floor(n));
  const span = Math.max(0, to - from);
  return Array.from({ length: count }, (_, i) => from + ((i + 0.5) / count) * span);
}

// ── export ────────────────────────────────────────────────────────────────

export interface CutSegment {
  readonly path: string;
  readonly start: number;
  readonly end: number;
}

/** The ranges an export encodes, in order — the shots that play. */
export function cutOf(shots: readonly Shot[]): CutSegment[] {
  return shots.filter(plays).map((s) => ({ path: s.path, start: s.in, end: s.out }));
}

/** One take, untouched: exporting it is a copy of its file, not an encode. */
export function isWholeTake(shots: readonly Shot[]): boolean {
  const live = shots.filter(plays);
  if (live.length !== 1) return false;
  const s = live[0] as Shot;
  return s.in < EPS && Math.abs(s.out - s.duration) < 0.05;
}

/**
 * Why this video cannot be saved as one file, or null when it can. Every shot
 * must be a video clip, and all of one size: the encoder draws every shot at
 * the first one's size, and a 9:16 shot in a 16:9 file would be stretched.
 */
export function exportProblem(
  shots: readonly Shot[],
  takes: readonly Take[],
  sizes: Readonly<Record<string, { readonly w: number; readonly h: number }>>,
): string | null {
  const live = shots.filter(plays);
  if (live.length === 0) return 'There is nothing to export yet.';
  for (const s of live) {
    if (takes.find((t) => t.path === s.path)?.kind === 'image') {
      return 'An animation can be exported only as it is, not cut or joined.';
    }
  }
  const known = live.map((s) => sizes[s.path]).filter((z) => z !== undefined);
  const first = known[0];
  if (first !== undefined && known.some((z) => z.w !== first.w || z.h !== first.h)) {
    return "These shots are different sizes, so they can't be joined into one file yet. Leave out the ones of the other shape.";
  }
  return null;
}

// ── words ─────────────────────────────────────────────────────────────────

/** "0:01.6" — the video's clock, to a tenth of a second. */
export function clock(t: number): string {
  const tenths = Math.max(0, Math.round(t * 10));
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenths % 10}`;
}

/** "4 s", "2.8 s" — a length as the takes and readouts say it. */
export function seconds(t: number): string {
  const r = Math.round(t * 10) / 10;
  return Number.isInteger(r) ? `${r} s` : `${r.toFixed(1)} s`;
}

/** "Trimmed shot 2 to 2.8 s" and the like — History's words for an edit. */
export function trimLabel(shotNumber: number, many: boolean, length: number): string {
  return many
    ? `Trimmed shot ${shotNumber} to ${seconds(length)}`
    : `Trimmed to ${seconds(length)}`;
}
