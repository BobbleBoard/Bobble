/**
 * THE IMAGE EDITOR, AS RULES — no React, no IPC, so every decision the
 * Editor layout makes can be pinned by a test.
 *
 * The agreed design (direction A, deliverables/ui-design/image-editor/
 * proto-native/RATIONALE.md): the chat composer is the input, one Picture
 * settings chip, a six-tool rail in three groups, History and Layers behind
 * one toggle, a pin puts a chip in the composer, hints only on first use.
 *
 * WHAT IS REAL. Every control in the design is here, and each one either runs
 * on what this Mac can do or says plainly why it cannot yet (NOT_YET). The
 * split, decided from what electron/gen and the gen-service catalog actually
 * offer (img2img through `gen:generate`, Apple Vision through pi-mac, pixels
 * in the window):
 *
 *   real         generate · whole-picture edit · pin (region) edit · crop ·
 *                scale · presets · remove background (+ white, colour, blur,
 *                a described scene) · add text · takes · history · Send To ·
 *                Export
 *   not yet      erase (no inpainting model) · markup (no model that reads
 *                drawn notes) · extend (no outpainting model) · upscale (no
 *                upscaling model)
 */
import { jobStage, remainingMs } from '../StudioRun';

// ── the rail ──────────────────────────────────────────────────────────────

export type ToolId = 'select' | 'pin' | 'erase' | 'markup' | 'crop' | 'presets';

export interface RailTool {
  readonly id: ToolId;
  readonly label: string;
  /** The key that picks it, shown with the name on hover. */
  readonly key: string;
}

/** Six tools in three groups; `gap` is the air between groups, not a line. */
export const RAIL: readonly (RailTool | 'gap')[] = [
  { id: 'select', label: 'Select', key: 'V' },
  { id: 'pin', label: 'Pin a change', key: 'C' },
  { id: 'erase', label: 'Erase', key: 'E' },
  { id: 'markup', label: 'Markup', key: 'M' },
  'gap',
  { id: 'crop', label: 'Crop and resize', key: 'R' },
  'gap',
  { id: 'presets', label: 'Presets', key: 'P' },
];

export const RAIL_TOOLS: readonly RailTool[] = RAIL.filter((t): t is RailTool => t !== 'gap');

/** The tool a key picks, or null. Case-insensitive; never with a modifier. */
export function toolForKey(key: string): ToolId | null {
  const k = key.toUpperCase();
  return RAIL_TOOLS.find((t) => t.key === k)?.id ?? null;
}

/** What a tool says on hover when there is no picture to use it on. */
export const NO_PICTURE = 'Make or add a picture first';

/**
 * WHY A TOOL CANNOT RUN NOW, or null when it can — what the rail dims and says.
 *
 * Only a tool that truly cannot run is dimmed (the user, on the first editor:
 * "the whole rail looks disabled"). Select and Presets always can. With no
 * picture, the tools that work on one cannot. With one, Erase and Markup still
 * cannot — no engine here does them yet — and pressing them says why (NOT_YET).
 */
export function imageToolOff(id: ToolId, hasPicture: boolean): string | null {
  if (id === 'select' || id === 'presets') return null;
  if (!hasPicture) return NO_PICTURE;
  if (id === 'erase' || id === 'markup') return 'Not available yet';
  return null;
}

/**
 * THE WAITING CARD'S BOARD STOPS GROWING HERE (BobbleLoader `maxBoard`). An
 * editor's canvas is 600–700 px tall, and a board that grew with it drew the
 * mark as a handful of giant blocks; at this size it is the loader as designed,
 * with the dot field and cascade filling the frame around it.
 */
export const LOADER_MAX_BOARD = 340;

/** How the top bar's engine chip says a running job's pace. */
export type RateUnit = 'per-second' | 'per-step';

/**
 * "0.33 steps/s" for a picture, "75 s a step" for a clip — or null before
 * there is an honest number (two steps in, and some time gone).
 */
export function engineRate(step: number, elapsedSec: number, unit: RateUnit): string | null {
  if (!(step > 1) || !(elapsedSec > 0)) return null;
  if (unit === 'per-second') return `${(step / elapsedSec).toFixed(2)} steps/s`;
  const per = elapsedSec / step;
  return per < 90 ? `${Math.round(per)} s a step` : `${Math.round(per / 60)} min a step`;
}

/**
 * WHAT HAS NO ENGINE ON THIS MAC YET, AND WHY — in the words the control says.
 *
 * The control stays (the design is the design), and pressing it explains
 * rather than pretending. Each reason names the missing kind of model, not a
 * product, because that is what would have to be added for it to work.
 */
export const NOT_YET = {
  erase:
    "Erase isn't available yet: filling the space needs an inpainting model, which Bobble doesn't include yet. Pin a change and describe what should be there instead.",
  markup:
    "Markup isn't available yet: turning drawn notes into an edit needs a model that reads them, which Bobble doesn't include yet. Pin a change and describe it instead.",
  extend:
    "Extend isn't available yet: growing past the edges needs an outpainting model, which Bobble doesn't include yet.",
  upscale:
    "Upscale isn't available yet: it needs an upscaling model, which Bobble doesn't include yet. Crop and resize can scale it, without new detail.",
} as const;

export type NotYet = keyof typeof NOT_YET;

// ── what the round send runs ──────────────────────────────────────────────

export type CropMode = 'crop' | 'scale' | 'extend';

/** The room's state, as far as the composer is concerned. */
export interface ComposerContext {
  readonly hasPicture: boolean;
  readonly tool: ToolId;
  /** The pin whose words are being typed, when there is one. */
  readonly pin: number | null;
  readonly cropMode: CropMode;
  /** "16:9", "50%" — what Crop and resize is set to. */
  readonly cropChoice: string;
  /** Remove background is open (its strip is up). */
  readonly removingBackground: boolean;
  /** Add text is open: the words go on the picture, not here. */
  readonly addingText: boolean;
}

export type SendKind = 'generate' | 'edit' | 'region' | 'crop' | 'scale' | 'scene';

/** What pressing send does now, or null when there is nothing it could run. */
export function sendKind(ctx: ComposerContext, typed: string): SendKind | null {
  const words = typed.trim().length > 0;
  if (!ctx.hasPicture) return words ? 'generate' : null;
  if (ctx.addingText) return null;
  if (ctx.removingBackground) return words ? 'scene' : null;
  if (ctx.tool === 'crop') {
    if (ctx.cropMode === 'crop') return 'crop';
    if (ctx.cropMode === 'scale') return 'scale';
    return null;
  }
  if (ctx.tool === 'pin') return ctx.pin !== null && words ? 'region' : null;
  return words ? 'edit' : null;
}

/** The composer's placeholder: it names what the send will do. */
export function placeholderFor(ctx: ComposerContext): string {
  if (!ctx.hasPicture) return 'Describe a picture…';
  if (ctx.addingText) return 'Type on the picture, then press Done';
  if (ctx.removingBackground) return 'Describe a new background, or keep it as it is';
  if (ctx.tool === 'crop') {
    if (ctx.cropMode === 'crop') return `Press send to crop to ${ctx.cropChoice}`;
    if (ctx.cropMode === 'scale') return `Press send to scale to ${ctx.cropChoice}`;
    return 'Extend is not available yet';
  }
  if (ctx.tool === 'pin') {
    return ctx.pin === null
      ? 'Click the picture to pin a change…'
      : `Describe the change at pin ${ctx.pin}…`;
  }
  return 'Describe a change to the whole picture…';
}

// ── geometry ──────────────────────────────────────────────────────────────

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Insets {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * THE PICTURE'S BOX: as large as fits between the rail, the right edge (or
 * the open panel), the top and the composer, centred in what is left.
 */
export function fitPicture(
  room: { readonly w: number; readonly h: number },
  aspect: number,
  insets: Insets,
): Rect {
  const fw = Math.max(1, room.w - insets.left - insets.right);
  const fh = Math.max(1, room.h - insets.top - insets.bottom);
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  const w = Math.min(fw, fh * a);
  const h = w / a;
  return {
    x: Math.round(insets.left + (fw - w) / 2),
    y: Math.round(insets.top + (fh - h) / 2),
    w: Math.round(w),
    h: Math.round(h),
  };
}

/** `"16:9"` → 16/9, or null. */
export function ratioOf(label: string): number | null {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(label.trim());
  if (m === null) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a > 0 && b > 0 ? a / b : null;
}

/** A box in picture pixels. */
export interface PixelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The largest box of `ratio`, centred in a w×h picture, in whole pixels. */
export function centredCrop(w: number, h: number, ratio: number): PixelBox {
  const r = ratio > 0 ? ratio : 1;
  let cw = w;
  let ch = Math.round(w / r);
  if (ch > h) {
    ch = h;
    cw = Math.round(h * r);
  }
  cw = Math.max(1, Math.min(w, cw));
  ch = Math.max(1, Math.min(h, ch));
  return { x: Math.floor((w - cw) / 2), y: Math.floor((h - ch) / 2), width: cw, height: ch };
}

/** `"50%"` → the scaled size, at least 1×1. */
export function scaledSize(
  w: number,
  h: number,
  percent: number,
): { readonly width: number; readonly height: number } {
  const f = percent > 0 ? percent / 100 : 1;
  return { width: Math.max(1, Math.round(w * f)), height: Math.max(1, Math.round(h * f)) };
}

export const CROP_SHAPES = ['1:1', '4:3', '3:4', '16:9', '9:16'] as const;
export const SCALE_STEPS = ['25%', '50%', '75%', '150%', '200%'] as const;

/** Never scale a picture past this long edge: the editor holds it in memory. */
export const MAX_SCALE_EDGE = 8192;

/**
 * THE REGION A PIN EDITS, in picture pixels.
 *
 * With the object Vision found under the pin, it is that object's box with a
 * margin of context (an edit that cannot see the edge of what it is changing
 * blends badly). Without one, it is a disc around the pin — `discRadius` — and
 * its box. Never smaller than 96 px a side or the engine sees mush, never past
 * the picture.
 */
export function regionBox(
  picture: { readonly width: number; readonly height: number },
  at: { readonly x: number; readonly y: number },
  object?: PixelBox,
): PixelBox {
  const W = picture.width;
  const H = picture.height;
  let x0: number;
  let y0: number;
  let x1: number;
  let y1: number;
  if (object !== undefined && object.width > 0 && object.height > 0) {
    const pad = Math.max(16, Math.round(Math.max(object.width, object.height) * 0.12));
    x0 = object.x - pad;
    y0 = object.y - pad;
    x1 = object.x + object.width + pad;
    y1 = object.y + object.height + pad;
  } else {
    const r = discRadius(picture);
    x0 = at.x - r;
    y0 = at.y - r;
    x1 = at.x + r;
    y1 = at.y + r;
  }
  const MIN = Math.min(96, W, H);
  if (x1 - x0 < MIN) {
    const c = (x0 + x1) / 2;
    x0 = c - MIN / 2;
    x1 = c + MIN / 2;
  }
  if (y1 - y0 < MIN) {
    const c = (y0 + y1) / 2;
    y0 = c - MIN / 2;
    y1 = c + MIN / 2;
  }
  // Slide back inside rather than shrink, so the region keeps its size at an edge.
  if (x0 < 0) {
    x1 -= x0;
    x0 = 0;
  }
  if (y0 < 0) {
    y1 -= y0;
    y0 = 0;
  }
  if (x1 > W) {
    x0 -= x1 - W;
    x1 = W;
  }
  if (y1 > H) {
    y0 -= y1 - H;
    y1 = H;
  }
  x0 = Math.max(0, Math.floor(x0));
  y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(W, Math.ceil(x1));
  y1 = Math.min(H, Math.ceil(y1));
  return { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
}

/** A pin with no object under it edits a disc this big: a sixth of the short side. */
export function discRadius(picture: { readonly width: number; readonly height: number }): number {
  return Math.max(24, Math.round(Math.min(picture.width, picture.height) / 6));
}

// ── versions and history ──────────────────────────────────────────────────

/** A run as the studio stores it (use-studio.ts StudioRun), reduced to what History needs. */
export interface RunLike {
  readonly prompt: string;
  readonly at: number;
  readonly items: readonly { readonly path: string; readonly kind: string }[];
}

/** A version the editor made itself (a crop, a cutout, a picture you added). */
export interface OwnVersion {
  readonly path: string;
  readonly label: string;
  readonly at: number;
  readonly kind: 'added' | 'tool';
  /** A URL to draw it with when its path is outside the served folders (a dropped file). */
  readonly src?: string;
}

export interface Version {
  readonly key: string;
  readonly label: string;
  readonly at: number;
  /** One path per take; most versions have one. */
  readonly takes: readonly string[];
  readonly kind: 'generated' | 'added' | 'tool';
  readonly src?: string;
}

/** Every version, oldest first — History reads top to bottom as it happened. */
export function versionsOf(runs: readonly RunLike[], own: readonly OwnVersion[]): Version[] {
  const out: Version[] = [];
  for (const r of runs) {
    const takes = r.items.filter((i) => i.kind === 'image').map((i) => i.path);
    if (takes.length === 0) continue;
    out.push({
      key: `run:${r.at}:${takes[0]}`,
      label: r.prompt,
      at: r.at,
      takes,
      kind: 'generated',
    });
  }
  for (const o of own) {
    out.push({
      key: `own:${o.at}:${o.path}`,
      label: o.label,
      at: o.at,
      takes: [o.path],
      kind: o.kind,
      ...(o.src !== undefined ? { src: o.src } : {}),
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

export interface Current {
  readonly version: Version;
  /** The take on the canvas. */
  readonly path: string;
}

/**
 * THE PICTURE ON THE CANVAS: the one chosen (by History or a take), else the
 * newest — but nothing from before `startedFresh` ("New picture" was pressed,
 * so the room shows the start until something new is made).
 */
export function currentOf(
  versions: readonly Version[],
  chosen: string | null,
  startedFresh: number | null,
): Current | null {
  if (chosen !== null) {
    for (const v of versions) if (v.takes.includes(chosen)) return { version: v, path: chosen };
  }
  const pool = startedFresh === null ? versions : versions.filter((v) => v.at > startedFresh);
  const newest = pool[pool.length - 1];
  const first = newest?.takes[0];
  return newest === undefined || first === undefined ? null : { version: newest, path: first };
}

/** "2:41" — when a version was made, as History shows it. */
export function clockOf(at: number): string {
  const d = new Date(at);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ── the waiting line ──────────────────────────────────────────────────────

/**
 * "Step 14 of 30 · about 50 s left · 4 takes" — honest numbers or none.
 * `extra` ends the line with what is being made ("4 s at 768 × 432").
 */
export function waitingLine(
  job: { readonly step?: number; readonly total?: number; readonly note?: string },
  elapsedMs: number,
  takes: number,
  extra?: string,
): string {
  const parts: string[] = [];
  const stage = jobStage(job);
  if (stage === 'preparing')
    parts.push(job.note !== undefined && job.note !== '' ? job.note : 'Getting ready…');
  else if (stage === 'finishing') parts.push('Finishing…');
  else {
    parts.push(`Step ${job.step} of ${job.total}`);
    const left = remainingMs(job, elapsedMs);
    if (left !== undefined) parts.push(`about ${secondsLabel(left)} left`);
  }
  if (takes > 1) parts.push(`${takes} takes`);
  if (extra !== undefined && extra !== '') parts.push(extra);
  return parts.join(' · ');
}

function secondsLabel(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 90) return `${s} s`;
  return `${Math.round(s / 60)} min`;
}

// ── presets ───────────────────────────────────────────────────────────────

export interface Preset {
  readonly id: string;
  readonly title: string;
  readonly hint: string;
  /** The words it puts in the composer. */
  readonly prompt: string;
  /** For an edit: how far it may travel from the picture (EDIT_STRENGTHS). */
  readonly strength?: number;
  /** Set when it cannot run yet, with why. */
  readonly notYet?: string;
}

/** With nothing on the canvas: starting points that make a picture. */
export const START_PRESETS: readonly Preset[] = [
  {
    id: 'character',
    title: 'Character sheet',
    hint: 'Front, side and back views',
    prompt:
      'A character turnaround sheet of a young explorer in a green coat: front, side and back views, full body, plain light background',
  },
  {
    id: 'product',
    title: 'Product shot',
    hint: 'Clean studio scene',
    prompt:
      'A product photo of a ceramic coffee mug on a pale stone plinth, soft studio light, clean background',
  },
  {
    id: 'ui',
    title: 'UI screen',
    hint: 'A clean app screen',
    prompt:
      'A clean mobile app screen for a weather app, large temperature, hourly forecast row, soft gradients, flat design',
  },
  {
    id: 'device',
    title: 'Device mockup',
    hint: 'A screen on a device',
    prompt:
      'A laptop on a wooden desk by a window, its screen showing a photo editor, morning light',
  },
  {
    id: 'poster',
    title: 'Poster',
    hint: 'Bold shapes and a title',
    prompt:
      'A bold travel poster of a lighthouse at dusk, flat colour shapes, large title text "NORTH COAST"',
  },
  {
    id: 'sticker',
    title: 'Sticker',
    hint: 'Die-cut, white edge',
    prompt: 'A die-cut sticker of a cheerful cactus in a pot, thick white border, flat colours',
  },
  {
    id: 'logo',
    title: 'Logo or icon',
    hint: 'A simple mark',
    prompt: 'A simple flat app icon of a paper boat, two colours, centred on a plain background',
  },
  {
    id: 'landscape',
    title: 'Landscape',
    hint: 'A wide outdoor scene',
    prompt: 'A wide mountain valley at sunrise, mist over a river, warm low light',
  },
  {
    id: 'portrait',
    title: 'Portrait',
    hint: 'A face in soft light',
    prompt:
      'A portrait of an elderly fisherman by a harbour, soft window light, shallow depth of field',
  },
];

/**
 * With a picture on the canvas: edits of THAT picture.
 *
 * Only edits the engines here can honestly make: an edit starts from the
 * picture's own pixels (img2img), so it can restyle, relight and mend, but it
 * cannot redraw the subject from new angles — so the design's "Character
 * sheet, then to 3D" is a starting point above, not an edit here.
 */
export const EDIT_PRESETS: readonly Preset[] = [
  {
    id: 'restore',
    title: 'Restore',
    hint: 'Mend and sharpen',
    prompt: 'the same photo, restored: sharp detail, clean colour, no scratches, dust or noise',
    strength: 0.3,
  },
  {
    id: 'golden',
    title: 'Golden hour',
    hint: 'Warm low sun',
    prompt: 'the same scene at golden hour, warm low sunlight, long soft shadows',
    strength: 0.6,
  },
  {
    id: 'night',
    title: 'Night',
    hint: 'The same scene after dark',
    prompt: 'the same scene at night, cool moonlight, warm lit windows',
    strength: 0.6,
  },
  {
    id: 'watercolour',
    title: 'Watercolour',
    hint: 'Loose paint, same scene',
    prompt:
      'the same scene as a loose watercolour painting on cold-press paper, soft bleeding edges',
    strength: 0.85,
  },
  {
    id: 'ink',
    title: 'Ink drawing',
    hint: 'Cross-hatched lines',
    prompt: 'the same scene as a black ink drawing, cross-hatched shading, white paper',
    strength: 0.85,
  },
  {
    id: 'illustration',
    title: 'Illustration',
    hint: 'Flat shapes, clean lines',
    prompt:
      'the same scene as a digital illustration, clean linework, flat shapes, limited palette',
    strength: 0.85,
  },
  {
    id: 'cinematic',
    title: 'Cinematic',
    hint: 'A film still',
    prompt: 'the same scene as a cinematic film still, anamorphic lens, dramatic lighting',
    strength: 0.6,
  },
  {
    id: 'render',
    title: '3D render',
    hint: 'Soft studio render',
    prompt: 'the same scene as a physically based 3D render, soft studio lighting',
    strength: 0.85,
  },
  {
    id: 'expand',
    title: 'Expand to size',
    hint: 'Grow to a new shape',
    prompt: '',
    notYet: NOT_YET.extend,
  },
];

export function presetsFor(hasPicture: boolean): readonly Preset[] {
  return hasPicture ? EDIT_PRESETS : START_PRESETS;
}
