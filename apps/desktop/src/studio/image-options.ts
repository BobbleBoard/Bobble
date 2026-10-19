/**
 * THE IMAGE WORKSPACE'S KNOBS — shape, size and style — as one list both of its
 * layouts read.
 *
 * They lived in ImageStudio.tsx while the room had one layout. The Editor
 * layout offers the same choices in its Picture settings, from the same
 * drafts, so a shape picked in one layout is the shape in the other; one list
 * is what keeps the two from drifting.
 */
/**
 * SHAPE × SIZE — as explicit pairs, not arithmetic.
 *
 * The user asked for res in the rail alongside the ratio, so it is there — but as
 * SIZE crossed with the ratio rather than a pixel menu beside it. The old
 * "1024x1024 / 768x768 / 512x512" was three squares that differ only in
 * quality: a rendering decision wearing the clothes of a composition one. Pick
 * the shape you are composing, then how much of it you want to pay for.
 *
 * Each shape carries a formatter rather than a table of pairs, and the sizes
 * below are chosen so every product is exact: 16:9 of 768 is 432, of 1024 is
 * 576, of 1536 is 864 — all whole, all multiples of 16, which is what these
 * pipelines' latent grids need. Computing a ratio and SNAPPING to a multiple is
 * what this replaced: 16:9 at a 512 long edge snapped to 64 gives 512×320,
 * which is 16:10 and not what the label promised.
 */
export const SHAPES = [
  {
    value: 'square',
    label: '1:1',
    of: (n: number) => `${n}x${n}`,
  },
  {
    value: 'landscape',
    label: '16:9',
    of: (n: number) => `${n}x${(n * 9) / 16}`,
  },
  {
    value: 'portrait',
    label: '9:16',
    of: (n: number) => `${(n * 9) / 16}x${n}`,
  },
  {
    value: 'photo',
    label: '4:3',
    of: (n: number) => `${n}x${(n * 3) / 4}`,
  },
] as const;

/** The long edge. Named by what it is for, because that is how the choice is made. */
/*
 * THE LONG EDGE — and a size a 24 GB Mac can actually run.
 *
 * MEASURED 2026-09-11 as the OS's own free-memory drop: FLUX.2 klein and
 * Z-Image both take ~10.5 GB at 512² and 14 GB or more at 768², ~19 GB at
 * 1024². Beside the app's 6 GB reserve on a 24 GB machine, 768² is admitted
 * only on an empty machine and 1024² never (the guardian refuses it with the
 * reason, rather than freezing the Mac as it did before the guardian existed).
 * 512² is the size that reliably runs there — eleven seconds — and the studio
 * had no way to ask for it.
 */
export const SIZES = [
  { value: 512, label: 'Quick', hint: 'Small models only' },
  { value: 768, label: 'Draft', hint: 'Fast' },
  { value: 1024, label: 'Standard', hint: 'Trained size' },
  { value: 1536, label: 'Large', hint: 'Slowest' },
] as const;

/**
 * STYLES ARE PROMPT SUFFIXES, not model settings.
 *
 * Every image model here reads a sentence, so "photographic" is not a switch to
 * flip — it is a clause to add. Keeping them as text means they compose with the
 * enhancer instead of fighting it, and the one that costs nothing ("None") is
 * the default because a style you did not ask for is a surprise in every result.
 */
export const STYLES = [
  { value: '', label: 'None', suffix: '' },
  { value: 'photo', label: 'Photographic', suffix: 'Photograph, natural light, realistic detail.' },
  {
    value: 'cinema',
    label: 'Cinematic',
    suffix: 'Cinematic still, anamorphic lens, dramatic lighting, shallow depth of field.',
  },
  {
    value: 'illustration',
    label: 'Illustration',
    suffix: 'Digital illustration, clean linework, flat shapes, limited palette.',
  },
  {
    value: 'watercolour',
    label: 'Watercolour',
    suffix: 'Loose watercolour painting on cold-press paper, soft bleeding edges.',
  },
  {
    value: 'ink',
    label: 'Ink drawing',
    suffix: 'Black ink drawing, cross-hatched shading, white paper.',
  },
  {
    value: 'render',
    label: '3D render',
    suffix: 'Physically based 3D render, soft studio lighting, subtle depth of field.',
  },
] as const;

export type Shape = (typeof SHAPES)[number]['value'];
