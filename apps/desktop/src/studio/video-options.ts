/**
 * The Video workspace's choices, shared by its two layouts (VideoStudio, the
 * Simple layout, and editor/video/VideoEditor) so they cannot drift — the same
 * drafts mean the same thing in both.
 */

/**
 * SHAPE × SIZE, written out for the same reason as the image studio: computing
 * a ratio and snapping to a multiple of 64 silently breaks the ratio (16:9 at a
 * 512 long edge becomes 512×320, which is 16:10).
 */
export const SHAPES = [
  { value: 'landscape', label: '16:9', of: (n: number) => `${n}x${(n * 9) / 16}` },
  { value: 'square', label: '1:1', of: (n: number) => `${n}x${n}` },
  { value: 'portrait', label: '9:16', of: (n: number) => `${(n * 9) / 16}x${n}` },
] as const;

/**
 * The long edge. Far smaller numbers than the image studio's, and that is not
 * timidity — a clip is this many pixels times twenty-four times the number of
 * seconds, so the same step costs about two orders of magnitude more here than
 * it does for one still.
 */
export const SIZES = [
  { value: 512, label: 'Draft', hint: 'Fastest' },
  { value: 768, label: 'Standard', hint: 'Trained size' },
  { value: 1024, label: 'Large', hint: 'Minutes per clip' },
] as const;

export type Shape = (typeof SHAPES)[number]['value'];

/** 24fps, fixed. The only reason this was ever a control was to multiply cost. */
export const FPS = 24;

export const LENGTHS = [
  { value: 2, label: '2s', hint: '48 frames' },
  { value: 4, label: '4s', hint: '96 frames' },
  { value: 8, label: '8s', hint: '192 frames' },
] as const;

export const EXAMPLES = [
  'A paper boat drifting down a rain gutter, close up',
  'Steam rising from a coffee cup by a window',
  'Neon sign flickering in the rain at night',
];
