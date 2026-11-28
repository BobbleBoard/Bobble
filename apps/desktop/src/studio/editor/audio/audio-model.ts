/**
 * THE AUDIO EDITOR, AS RULES — no React, no IPC, so every decision the Audio
 * workspace's Editor layout makes can be pinned by a test.
 *
 * The agreed design is direction A (deliverables/ui-design/audio-editor/
 * proto-a/RATIONALE.md): the image editor's room, for one sound at a time. A
 * document is one sound — a line of speech, a music bed or an effect — shown
 * as a large waveform on a raised card, with its takes in a strip above the
 * composer.
 *
 * WHAT IS REAL, decided from what electron/gen can do today:
 *
 *   real      speech (built-in voices on Qwen3-TTS CustomVoice, cloned voices on a clone
 *             model, pace, takes) · music and effects (Stable Audio, length,
 *             takes, the enhancer) · re-reading one sentence (one run for
 *             that sentence, spliced in) · words added at the end (read and
 *             joined) · trim with fades · split · join a clip · a pause ·
 *             remove or move a clip · history · Send To · Export
 *   not yet   changing one part of music or an effect (needs a model that
 *             can redo part of a sound) — the Pin tool says so for those
 */
import { jobStage, remainingMs } from '../../StudioRun';
import type { Line, Segment } from './sentences';

export type SoundKind = 'speech' | 'music' | 'sfx';

/** The kind chip: what the words become. */
export const KINDS: readonly { value: SoundKind; label: string; hint: string }[] = [
  { value: 'speech', label: 'Speech', hint: 'Your words, read aloud exactly as typed' },
  { value: 'music', label: 'Music', hint: 'A bed or a loop, from a description' },
  { value: 'sfx', label: 'Effects', hint: 'One sound, said plainly' },
];

export function kindLabel(kind: SoundKind): string {
  return KINDS.find((k) => k.value === kind)?.label ?? 'Speech';
}

/** The one settings chip, named by what it sets. */
export function settingsLabel(kind: SoundKind): string {
  return kind === 'speech'
    ? 'Voice settings'
    : kind === 'music'
      ? 'Music settings'
      : 'Sound settings';
}

// ── the rail ──────────────────────────────────────────────────────────────

export type AudioToolId = 'select' | 'pin' | 'trim' | 'split' | 'isolate' | 'presets';

export interface AudioRailTool {
  readonly id: AudioToolId;
  readonly label: string;
  readonly key: string;
}

/**
 * Six tools: five that work on the take, then the air, then Presets. Isolate
 * voice (the user, 2026-11-27: the voice isolator "needs to be a tool in the
 * audio workspace") keeps the speaking voice and removes everything else, as
 * a new version of the take.
 */
export const AUDIO_RAIL: readonly (AudioRailTool | 'gap')[] = [
  { id: 'select', label: 'Select', key: 'V' },
  { id: 'pin', label: 'Pin a change', key: 'C' },
  { id: 'trim', label: 'Trim', key: 'R' },
  { id: 'split', label: 'Split', key: 'S' },
  { id: 'isolate', label: 'Isolate voice', key: 'I' },
  'gap',
  { id: 'presets', label: 'Presets', key: 'P' },
];

export const AUDIO_TOOLS: readonly AudioRailTool[] = AUDIO_RAIL.filter(
  (t): t is AudioRailTool => t !== 'gap',
);

export function audioToolForKey(key: string): AudioToolId | null {
  const k = key.toUpperCase();
  return AUDIO_TOOLS.find((t) => t.key === k)?.id ?? null;
}

/**
 * Why a tool cannot act yet, in its hover tip — or undefined when it can.
 * Presets always can: they start a sound as readily as they change one.
 */
export function whyToolOff(
  id: AudioToolId,
  room: { readonly hasSound: boolean; readonly waiting: boolean },
): string | undefined {
  if (id === 'presets' || id === 'select') return undefined;
  if (room.waiting) return 'Wait for the take';
  if (!room.hasSound) return 'Make a sound first';
  return undefined;
}

/** What has no engine on this Mac yet, in the words the control says. */
export const AUDIO_NOT_YET = {
  pinMusic:
    "Changing one part of a piece of music needs a model that can redo part of a sound, which Bobble doesn't include yet. Describe a change below and make a new take instead.",
  pinSfx:
    "Changing one part of an effect needs a model that can redo part of a sound, which Bobble doesn't include yet. Describe a change below and make a new take instead.",
  noClone:
    'Your voices need a speech model that can copy a voice from a clip, and none is set up on this Mac yet.',
  noLines:
    'This sound has no words to pin. Pin a change works on speech made here, one sentence at a time.',
} as const;

// ── what the round send does ──────────────────────────────────────────────

export interface AudioComposerContext {
  readonly hasSound: boolean;
  readonly kind: SoundKind;
  readonly tool: AudioToolId;
  /** The pinned sentence (its index in the take), when one is. */
  readonly pinned: number | null;
}

export type AudioSendKind = 'generate' | 'reread' | 'append' | 'change';

export function audioSendKind(ctx: AudioComposerContext, typed: string): AudioSendKind | null {
  const words = typed.trim().length > 0;
  if (!ctx.hasSound) return words ? 'generate' : null;
  if (ctx.tool === 'pin')
    return ctx.kind === 'speech' && ctx.pinned !== null && words ? 'reread' : null;
  if (!words) return null;
  return ctx.kind === 'speech' ? 'append' : 'change';
}

export function audioPlaceholder(ctx: AudioComposerContext): string {
  if (!ctx.hasSound) {
    return ctx.kind === 'speech'
      ? 'Type the words to read aloud…'
      : ctx.kind === 'music'
        ? 'Describe the music…'
        : 'Describe one sound…';
  }
  if (ctx.tool === 'pin' && ctx.kind === 'speech') {
    return ctx.pinned === null
      ? 'Click a sentence to read it again…'
      : `Change the words of sentence ${ctx.pinned + 1}, then send…`;
  }
  return ctx.kind === 'speech'
    ? 'Type words to add at the end…'
    : 'Describe a change for the next take…';
}

// ── voices ────────────────────────────────────────────────────────────────

export interface Voice {
  /** The engine's preset id, or `clone:<path>` for one of Your voices. */
  readonly id: string;
  readonly name: string;
  readonly note: string;
  /** Set for a voice cloned from a clip. */
  readonly clip?: string;
}

/**
 * The built-in voices: Qwen3-TTS CustomVoice's named speakers, with what each
 * sounds like (the model card's words) and the language each speaks natively.
 * Every one can read any of the model's ten languages; English listeners will
 * hear Ryan and Aiden as native.
 */
export const BUILT_IN_VOICES: readonly Voice[] = [
  { id: 'aiden', name: 'Aiden', note: 'Sunny, American' },
  { id: 'ryan', name: 'Ryan', note: 'Dynamic, rhythmic' },
  { id: 'serena', name: 'Serena', note: 'Warm, gentle' },
  { id: 'vivian', name: 'Vivian', note: 'Bright, a little edgy' },
  { id: 'sohee', name: 'Sohee', note: 'Warm, Korean' },
  { id: 'ono_anna', name: 'Ono Anna', note: 'Playful, Japanese' },
  { id: 'uncle_fu', name: 'Uncle Fu', note: 'Low, mellow' },
  { id: 'dylan', name: 'Dylan', note: 'Clear, Beijing' },
  { id: 'eric', name: 'Eric', note: 'Husky, Chengdu' },
];

export const PACES = [
  { value: 0.85, label: 'Slower' },
  { value: 1, label: 'Normal' },
  { value: 1.15, label: 'Faster' },
] as const;

export function paceLabel(speed: number): string {
  return `${PACES.find((p) => p.value === speed)?.label ?? 'Normal'} pace`;
}

/** Speech models that copy a voice from a clip, best first (audio-dispatch's order). */
export const CLONE_MODELS = ['qwen3-tts-1.7b', 'qwen3-tts-0.6b', 'moss-ttsd-8b'] as const;

/** The model the built-in voices belong to (Qwen3-TTS CustomVoice). */
export const PRESET_VOICE_MODEL = 'qwen3-tts-voices';

interface CatalogLike {
  readonly id: string;
  readonly backend: string;
  readonly reserved?: boolean;
}

/** Cleans a recording rather than reading text: never a speech model. */
export const VOICE_ISOLATOR_MODEL = 'voice-isolator';

function speechModels(catalog: readonly CatalogLike[]): CatalogLike[] {
  return catalog.filter(
    (m) => m.backend === 'mlx-audio' && m.reserved !== true && m.id !== VOICE_ISOLATOR_MODEL,
  );
}

/**
 * THE MODEL FOLLOWS THE VOICE. A built-in voice is CustomVoice's; one of Your
 * voices needs a model that can clone. A model the person chose wins. Empty
 * when nothing here can read that voice.
 */
export function speechModelFor(
  cloned: boolean,
  chosen: string,
  catalog: readonly CatalogLike[],
): string {
  if (chosen !== '') return chosen;
  const runnable = speechModels(catalog);
  if (cloned) {
    for (const id of CLONE_MODELS) if (runnable.some((m) => m.id === id)) return id;
    return '';
  }
  if (runnable.some((m) => m.id === PRESET_VOICE_MODEL)) return PRESET_VOICE_MODEL;
  return runnable[0]?.id ?? '';
}

/**
 * A model that reads the same way every time makes copies when asked for
 * takes. Kokoro did; the Qwen3-TTS readers sample, so a second take differs.
 */
export function readsTheSameEveryTime(model: string): boolean {
  return model === 'kokoro-82m';
}

// ── music ─────────────────────────────────────────────────────────────────

export const GENRES = ['Lo-fi', 'Ambient', 'Cinematic', 'Acoustic', 'Electronic', 'Jazz'] as const;

export const MUSIC_LENGTHS = [10, 20, 40] as const;
export const SFX_LENGTHS = [3, 5, 10] as const;

/** "warm lo-fi piano, vinyl crackle. 84 bpm" → ["Warm lo-fi piano", "Vinyl crackle", "84 BPM"]. */
export function tagsOf(prompt: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of prompt.split(/[,;\n]|\.(?=\s|$)/)) {
    let t = raw.trim().replace(/\s+/g, ' ');
    if (t === '') continue;
    t = t.replace(/\b(\d{2,3})\s*bpm\b/i, '$1 BPM');
    t = t.charAt(0).toUpperCase() + t.slice(1);
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= 8) break;
  }
  return out;
}

export function bpmOf(tags: readonly string[]): number | null {
  for (const t of tags) {
    const m = /\b(\d{2,3})\s*BPM\b/i.exec(t);
    if (m !== null) {
      const n = Number(m[1]);
      if (n >= 30 && n <= 260) return n;
    }
  }
  return null;
}

/** The tags a music run is asked with: the genre, the words, the tempo. */
export function composeMusic(parts: {
  readonly genre?: string;
  readonly words: string;
  readonly bpm?: number;
}): string {
  const tags = tagsOf(parts.words).filter((t) => !/\bBPM\b/.test(t));
  const genre = parts.genre?.trim() ?? '';
  if (genre !== '' && !tags.some((t) => t.toLowerCase() === genre.toLowerCase())) {
    tags.unshift(genre);
  }
  if (parts.bpm !== undefined && parts.bpm > 0) tags.push(`${Math.round(parts.bpm)} BPM`);
  return tags.join(', ');
}

/**
 * "Describe a change for the next take…" with the enhancer off: the change is
 * added to the last take's tags, and a tempo in the change replaces the old one.
 */
export function changedTags(last: readonly string[], change: string): string {
  const added = tagsOf(change);
  const newBpm = bpmOf(added);
  const kept = last.filter((t) => newBpm === null || !/\bBPM\b/.test(t));
  const seen = new Set(kept.map((t) => t.toLowerCase()));
  const tempo = kept.filter((t) => /\bBPM\b/.test(t));
  const words = kept.filter((t) => !/\bBPM\b/.test(t));
  for (const t of added) {
    if (!seen.has(t.toLowerCase())) {
      if (/\bBPM\b/.test(t)) tempo.push(t);
      else words.push(t);
      seen.add(t.toLowerCase());
    }
  }
  return [...words, ...tempo].join(', ');
}

/** Where each bar of 4 beats starts, for the faint lines on a music take. */
export function barTimes(duration: number, bpm: number | null, beatsPerBar = 4): number[] {
  if (bpm === null || !(bpm > 0) || !(duration > 0)) return [];
  const bar = (60 / bpm) * beatsPerBar;
  const out: number[] = [];
  for (let t = bar; t < duration - bar * 0.25; t += bar) out.push(t);
  return out.length > 64 ? [] : out;
}

// ── trim ──────────────────────────────────────────────────────────────────

export type FadeChoice = 'off' | 'short' | 'long';

/** A fade's length, in proportion to what is left after trimming. */
export function fadeSeconds(choice: FadeChoice, duration: number): number {
  if (choice === 'off' || !(duration > 0)) return 0;
  const raw = choice === 'short' ? duration * 0.07 : duration * 0.18;
  const [lo, hi] = choice === 'short' ? [0.12, 1.5] : [0.35, 4];
  return Math.min(duration / 2, Math.max(lo, Math.min(hi, raw)));
}

/** A trim never leaves less than this. */
export const MIN_TRIM = 0.25;

/** Handles kept in order, inside the sound and at least MIN_TRIM apart. */
export function clampTrim(
  start: number,
  end: number,
  duration: number,
  moving: 'start' | 'end',
): { readonly start: number; readonly end: number } {
  const d = Math.max(MIN_TRIM, duration);
  let a = Math.max(0, Math.min(d, start));
  let b = Math.max(0, Math.min(d, end));
  if (b - a < MIN_TRIM) {
    if (moving === 'start') a = Math.max(0, b - MIN_TRIM);
    else b = Math.min(d, a + MIN_TRIM);
  }
  return { start: a, end: b };
}

// ── time ──────────────────────────────────────────────────────────────────

/** "0:03.4" — or "0:03" for the ruler. */
export function clock(t: number, tenths = true): string {
  const safe = Math.max(0, Number.isFinite(t) ? t : 0);
  if (tenths) {
    const whole = Math.floor(safe * 10 + 1e-6) / 10;
    const m = Math.floor(whole / 60);
    const s = whole - m * 60;
    return `${m}:${s.toFixed(1).padStart(4, '0')}`;
  }
  const r = Math.floor(safe + 1e-6);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
}

/** "17.4 s" */
export function seconds(t: number): string {
  return `${(Math.round(Math.max(0, t) * 10) / 10).toFixed(1)} s`;
}

const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300] as const;

/** The ruler's labelled ticks: the smallest step that keeps labels `minGap` px apart. */
export function rulerTicks(
  duration: number,
  width: number,
  minGap = 100,
): { readonly t: number; readonly label: string }[] {
  if (!(duration > 0) || !(width > 0)) return [];
  const step: number = STEPS.find((s) => (s / duration) * width >= minGap) ?? 300;
  const out: { t: number; label: string }[] = [];
  for (let t = 0; t <= duration + 1e-6; t += step) {
    out.push({ t: Math.round(t * 1000) / 1000, label: clock(t, step < 1) });
  }
  return out;
}

// ── what a take is ────────────────────────────────────────────────────────

/** One part of a sound, after a split or a join: its place in the take's file. */
export interface Clip {
  readonly name: string;
  /** Its second line in the Clips list: "Speech · Heart", "Music", "From a file". */
  readonly note: string;
  readonly start: number;
  readonly end: number;
}

/** What the editor knows about a sound beyond its samples. */
export interface SoundMeta {
  readonly kind: SoundKind;
  /** Speech: the words. Music: the tags it was made from. Effects: the description. */
  readonly text: string;
  /** Speech: each sentence and where it is. */
  readonly lines?: readonly Line[];
  /** Speech: the voice's name, and the pace. */
  readonly voice?: string;
  readonly pace?: number;
  /** The parts, once it has been split or joined. */
  readonly clips?: readonly Clip[];
}

/** A run as the studio stores it, reduced to what the editor needs. */
export interface RunLike {
  readonly prompt: string;
  readonly at: number;
  readonly items: readonly { readonly path: string; readonly kind: string }[];
  readonly seed?: number;
  readonly model?: string;
}

/** A version the editor made itself (a trim, a join, a clip added). */
export interface OwnSound {
  readonly path: string;
  readonly label: string;
  readonly at: number;
  readonly kind: 'tool' | 'added';
}

export interface SoundVersion {
  readonly key: string;
  readonly label: string;
  readonly at: number;
  /** One path per take. */
  readonly takes: readonly string[];
  readonly kind: 'generated' | 'tool' | 'added';
  readonly seed?: number;
  readonly model?: string;
}

/** Every version, oldest first — History reads top to bottom as it happened. */
export function soundVersionsOf(
  runs: readonly RunLike[],
  own: readonly OwnSound[],
): SoundVersion[] {
  const out: SoundVersion[] = [];
  for (const r of runs) {
    const takes = r.items.filter((i) => i.kind === 'audio').map((i) => i.path);
    if (takes.length === 0) continue;
    out.push({
      key: `run:${r.at}:${takes[0]}`,
      label: r.prompt,
      at: r.at,
      takes,
      kind: 'generated',
      ...(r.seed !== undefined ? { seed: r.seed } : {}),
      ...(r.model !== undefined ? { model: r.model } : {}),
    });
  }
  for (const o of own) {
    out.push({
      key: `own:${o.at}:${o.path}`,
      label: o.label,
      at: o.at,
      takes: [o.path],
      kind: o.kind,
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

export interface CurrentSound {
  readonly version: SoundVersion;
  readonly path: string;
  /** Which take it is, from 0. */
  readonly take: number;
}

/**
 * THE SOUND ON THE CARD: the one chosen (by History or a take), else the
 * newest — but nothing from before "New sound" was pressed.
 */
export function currentSoundOf(
  versions: readonly SoundVersion[],
  chosen: string | null,
  startedFresh: number | null,
): CurrentSound | null {
  if (chosen !== null) {
    for (let i = versions.length - 1; i >= 0; i--) {
      const v = versions[i] as SoundVersion;
      const take = v.takes.indexOf(chosen);
      if (take >= 0) return { version: v, path: chosen, take };
    }
  }
  const pool = startedFresh === null ? versions : versions.filter((v) => v.at > startedFresh);
  const newest = pool[pool.length - 1];
  const first = newest?.takes[0];
  return newest === undefined || first === undefined
    ? null
    : { version: newest, path: first, take: 0 };
}

/** A take made in the Simple layout carries no meta: its model says its kind. */
export function kindOfModel(model: string | undefined): SoundKind | null {
  if (model === undefined || model === '') return null;
  if (/sfx|sound-effects|open-small/.test(model)) return 'sfx';
  if (/music|ace-step|stable-audio/.test(model)) return 'music';
  return 'speech';
}

/** What the editor knows about a take: what it stored, else what the run says. */
export function metaFor(
  path: string,
  version: SoundVersion,
  stored: Readonly<Record<string, SoundMeta>>,
  fallback: SoundKind,
): SoundMeta {
  const known = stored[path];
  if (known !== undefined) return known;
  const kind = kindOfModel(version.model) ?? fallback;
  return { kind, text: version.label };
}

/** The model's name for a footer, without the kind the room already says. */
export function shortModelLabel(label: string): string {
  return label.replace(/\s*\((music|sound effects|sfx)\)\s*$/i, '');
}

/** The quiet line at the right of a take's footer. */
export function takeFooter(
  meta: SoundMeta,
  take: { readonly index: number; readonly count: number },
  model: { readonly label: string; readonly seed?: number },
): string {
  const clips = meta.clips?.length ?? 0;
  if (clips > 1) return `${countWord(clips)} clips · joined`;
  const parts: string[] = [];
  if (meta.kind === 'speech') {
    if (meta.voice !== undefined) parts.push(meta.voice);
    if (meta.pace !== undefined) parts.push(paceLabel(meta.pace));
  } else {
    if (model.label !== '') parts.push(shortModelLabel(model.label));
    if (model.seed !== undefined) parts.push(`seed ${model.seed + take.index}`);
  }
  if (take.count > 1) parts.push(`take ${take.index + 1} of ${take.count}`);
  return parts.join(' · ');
}

function countWord(n: number): string {
  const words = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  return words[n] ?? String(n);
}

// ── clips ─────────────────────────────────────────────────────────────────

/** A sound's parts: as stored, else the whole take as one. */
export function clipsOf(meta: SoundMeta, duration: number, name: string): Clip[] {
  if (meta.clips !== undefined && meta.clips.length > 0) return [...meta.clips];
  return [{ name, note: noteOf(meta), start: 0, end: duration }];
}

export function noteOf(meta: SoundMeta): string {
  if (meta.kind === 'speech') return meta.voice !== undefined ? `Speech · ${meta.voice}` : 'Speech';
  return kindLabel(meta.kind);
}

/** The clip a split at `t` would cut — not within a tenth of a second of an edge. */
export function splitClips(
  clips: readonly Clip[],
  t: number,
  names: [string, string],
): Clip[] | null {
  const i = clips.findIndex((c) => t > c.start + 0.1 && t < c.end - 0.1);
  if (i < 0) return null;
  const c = clips[i] as Clip;
  return [
    ...clips.slice(0, i),
    { name: names[0], note: c.note, start: c.start, end: t },
    { name: names[1], note: c.note, start: t, end: c.end },
    ...clips.slice(i + 1),
  ];
}

/**
 * Clips laid end to end in a new order (a removed clip is simply not in it):
 * the segments to copy from the old sound, and the clips as they sit in the
 * new one.
 */
export function arrangeClips(
  clips: readonly Clip[],
  order: readonly number[],
): { readonly segments: Segment[]; readonly clips: Clip[] } {
  const segments: Segment[] = [];
  const out: Clip[] = [];
  let at = 0;
  for (const i of order) {
    const c = clips[i];
    if (c === undefined) continue;
    const len = Math.max(0, c.end - c.start);
    segments.push({ from: c.start, to: c.end, at });
    out.push({ ...c, start: at, end: at + len });
    at += len;
  }
  return { segments, clips: out };
}

/**
 * Clips after `delta` seconds went in at `t` (a pause, or a sentence read
 * again at a new length): the clip running through `t` grows, the ones after
 * it move.
 */
export function growClipsAt(clips: readonly Clip[], t: number, delta: number): Clip[] {
  return clips.map((c) =>
    c.start >= t
      ? { ...c, start: c.start + delta, end: c.end + delta }
      : c.end >= t
        ? { ...c, end: c.end + delta }
        : c,
  );
}

/** What a take is called in Clips: its first sentence, its tags, or its description. */
export function takeName(meta: SoundMeta, label: string): string {
  if (meta.kind === 'speech') {
    const first = meta.lines?.[0]?.text ?? meta.text;
    return first.trim() !== '' ? first.trim() : label;
  }
  if (meta.kind === 'music') {
    const tags = tagsOf(meta.text).filter((t) => !/\bBPM\b/.test(t));
    return tags.length > 0 ? tags.slice(0, 2).join(' ') : label;
  }
  return meta.text.trim() !== '' ? meta.text.trim() : label;
}

/** The two halves' names after a split: the first sentence in each, else numbered. */
export function partNames(meta: SoundMeta, clip: Clip, t: number): [string, string] {
  const inRange = (a: number, b: number): string | undefined =>
    meta.lines?.find((l) => l.start >= a - 0.05 && l.start < b)?.text;
  return [inRange(clip.start, t) ?? `${clip.name} (1)`, inRange(t, clip.end) ?? `${clip.name} (2)`];
}

/** The model a music or effects run will use: the one chosen, else the kind's best. */
export function soundModelFor(
  kind: 'music' | 'sfx',
  chosen: string,
  catalog: readonly CatalogLike[],
): string {
  if (chosen !== '') return chosen;
  const comfy = catalog.filter((m) => m.backend === 'comfyui' && m.reserved !== true);
  const wanted = kind === 'sfx' ? ['stable-audio-3-sfx'] : ['stable-audio-3-music'];
  for (const id of wanted) if (comfy.some((m) => m.id === id)) return id;
  return comfy[0]?.id ?? '';
}

/** Clips after a cut keeps only `from`..`to` (a trim): clipped, shifted, empties gone. */
export function trimClips(clips: readonly Clip[], from: number, to: number): Clip[] {
  const out: Clip[] = [];
  for (const c of clips) {
    const a = Math.max(c.start, from);
    const b = Math.min(c.end, to);
    if (b - a > 0.02) out.push({ ...c, start: a - from, end: b - from });
  }
  return out;
}

// ── waiting ───────────────────────────────────────────────────────────────

/** "Reading 3 sentences · 3 takes" / "Step 14 of 30 · about 20 s left" — honest or nothing. */
export function audioWaitingLine(
  job: { readonly step?: number; readonly total?: number; readonly note?: string },
  elapsedMs: number,
  what: {
    readonly kind: SoundKind;
    readonly takes: number;
    readonly sentences?: number;
    readonly reread?: number;
  },
): string {
  const parts: string[] = [];
  const stage = jobStage(job);
  const stepped = (job.total ?? 0) > 1;
  if (stage === 'preparing' && job.note !== undefined && job.note !== '') parts.push(job.note);
  else if (stepped && stage === 'stepping') {
    parts.push(`Step ${job.step} of ${job.total}`);
    const left = remainingMs(job, elapsedMs);
    if (left !== undefined) parts.push(`about ${secondsWord(left)} left`);
  } else if (stage === 'finishing' && stepped) parts.push('Finishing…');
  else if (what.reread !== undefined) parts.push(`Reading sentence ${what.reread + 1} again`);
  else if (what.kind === 'speech') {
    const n = what.sentences ?? 0;
    parts.push(n > 1 ? `Reading ${n} sentences` : 'Reading the words');
  } else parts.push(what.kind === 'music' ? 'Composing' : 'Making the sound');
  if (what.takes > 1) parts.push(`${what.takes} takes`);
  return parts.join(' · ');
}

/** 0..1 when the engine counts steps, else undefined (the bar sweeps). */
export function progressOf(job: {
  readonly step?: number;
  readonly total?: number;
}): number | undefined {
  if (job.total === undefined || job.total <= 1 || job.step === undefined) return undefined;
  return Math.max(0, Math.min(1, job.step / job.total));
}

function secondsWord(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`;
}

// ── presets ───────────────────────────────────────────────────────────────

export interface AudioPreset {
  readonly id: string;
  readonly title: string;
  readonly hint: string;
  readonly kind: SoundKind;
  /** The words it puts in the composer. */
  readonly prompt: string;
  readonly genre?: string;
  readonly bpm?: number;
}

/** The four cards of the empty room — the room's three kinds, and cloning said out loud. */
export const AUDIO_STARTERS: readonly AudioPreset[] = [
  {
    id: 'aloud',
    title: 'Read it aloud',
    hint: 'Paste a line, pick a voice',
    kind: 'speech',
    prompt: 'Welcome back to Small Rooms. Today, why the simplest tools are the hardest to make.',
  },
  {
    id: 'clone',
    title: 'Clone a voice',
    hint: 'A few seconds of speech',
    kind: 'speech',
    prompt: 'Thanks for listening. See you next week.',
  },
  {
    id: 'compose',
    title: 'Compose music',
    hint: 'Genre, tempo and length',
    kind: 'music',
    prompt: 'warm piano over vinyl crackle, slow and hazy',
    genre: 'Lo-fi',
    bpm: 84,
  },
  {
    id: 'sound',
    title: 'Make a sound',
    hint: 'One sound, said plainly',
    kind: 'sfx',
    prompt: 'A heavy wooden door slamming shut in a stone hallway',
  },
];

export const AUDIO_PRESETS: readonly AudioPreset[] = [
  {
    id: 'podcast',
    title: 'Podcast intro',
    hint: 'A warm opening line',
    kind: 'speech',
    prompt: 'Welcome back to Small Rooms. Today, why the simplest tools are the hardest to make.',
  },
  {
    id: 'narration',
    title: 'Narration',
    hint: 'A calm story voice',
    kind: 'speech',
    prompt: 'Once upon a time, in a village at the edge of the woods, there lived a clockmaker.',
  },
  {
    id: 'announce',
    title: 'Announcement',
    hint: 'Short and clear',
    kind: 'speech',
    prompt: 'Your table is ready. Please follow me.',
  },
  {
    id: 'lofi',
    title: 'Lo-fi bed',
    hint: 'Piano and crackle',
    kind: 'music',
    prompt: 'warm piano, vinyl crackle, slow, hazy',
    genre: 'Lo-fi',
    bpm: 84,
  },
  {
    id: 'ambient',
    title: 'Ambient pad',
    hint: 'Soft and wide',
    kind: 'music',
    prompt: 'soft synth pads, slow evolving, airy',
    genre: 'Ambient',
    bpm: 70,
  },
  {
    id: 'swell',
    title: 'Cinematic swell',
    hint: 'Strings that rise',
    kind: 'music',
    prompt: 'strings rising, low brass, building tension',
    genre: 'Cinematic',
    bpm: 90,
  },
  {
    id: 'door',
    title: 'Door slam',
    hint: 'Wood in a stone hall',
    kind: 'sfx',
    prompt: 'A heavy wooden door slamming shut in a stone hallway',
  },
  {
    id: 'footsteps',
    title: 'Footsteps',
    hint: 'Slow, on gravel',
    kind: 'sfx',
    prompt: 'Footsteps on gravel, slow and deliberate',
  },
  {
    id: 'rain',
    title: 'Rain',
    hint: 'On a window',
    kind: 'sfx',
    prompt: 'Steady rain on a window pane, close',
  },
];
