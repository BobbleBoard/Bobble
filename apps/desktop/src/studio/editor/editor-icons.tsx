/**
 * The editors' glyphs — all from the app's own set (Hugeicons through
 * @bobble/ui and its Glyph set). Nothing is drawn here and no brand mark
 * is used; a tool or a preset names what its glyph stands for, so a swap is
 * one line.
 */
import {
  Glyph,
  IconAppWindow,
  IconBolt,
  IconCamera,
  IconChat,
  IconCube,
  IconCursor,
  IconFilm,
  IconImage,
  IconMic,
  IconMonitor,
  IconMoon,
  IconMusic,
  IconPencil,
  IconPin,
  IconQuill,
  IconRefresh,
  IconScissors,
  IconSparkle,
  IconStar,
  IconStudio3d,
  IconSun,
  IconWaveform,
} from '@bobble/ui';
import type { JSX } from 'react';

const PRESET_GLYPHS: Record<string, (size: number) => JSX.Element> = {
  character: (s) => <IconStudio3d size={s} />,
  product: (s) => <IconStar size={s} />,
  ui: (s) => <IconAppWindow size={s} />,
  device: (s) => <IconMonitor size={s} />,
  poster: (s) => <IconImage size={s} />,
  sticker: (s) => <IconSparkle size={s} />,
  logo: (s) => <IconQuill size={s} />,
  landscape: (s) => <IconSun size={s} />,
  portrait: (s) => <IconCamera size={s} />,
  restore: (s) => <IconRefresh size={s} />,
  golden: (s) => <IconSun size={s} />,
  night: (s) => <IconMoon size={s} />,
  watercolour: (s) => <Glyph name="brush" size={s} />,
  ink: (s) => <IconPencil size={s} />,
  illustration: (s) => <IconQuill size={s} />,
  cinematic: (s) => <IconFilm size={s} />,
  render: (s) => <IconCube size={s} />,
  expand: (s) => <Glyph name="expand" size={s} />,
  // The Video editor's presets: camera moves and kinds of shot.
  push: (s) => <IconFilm size={s} />,
  orbit: (s) => <IconRefresh size={s} />,
  timelapse: (s) => <IconBolt size={s} />,
  aerial: (s) => <Glyph name="discover" size={s} />,
  handheld: (s) => <IconCamera size={s} />,
  macro: (s) => <IconSparkle size={s} />,
  turntable: (s) => <IconCube size={s} />,
  dusk: (s) => <IconMoon size={s} />,
  firstFrame: (s) => <IconImage size={s} />,
  // The Audio editor's presets: kinds of speech, music and effect.
  podcast: (s) => <IconMic size={s} />,
  narration: (s) => <IconQuill size={s} />,
  announce: (s) => <IconChat size={s} />,
  lofi: (s) => <IconMusic size={s} />,
  ambient: (s) => <IconMoon size={s} />,
  swell: (s) => <IconFilm size={s} />,
  door: (s) => <IconBolt size={s} />,
  footsteps: (s) => <IconWaveform size={s} />,
  rain: (s) => <IconWaveform size={s} />,
};

export function PresetGlyph({ id, size = 18 }: { id: string; size?: number }): JSX.Element {
  return (PRESET_GLYPHS[id] ?? ((s: number) => <Glyph name="presets" size={s} />))(size);
}

/** The Image editor's rail. */
export function imageToolIcon(id: string, size = 18): JSX.Element {
  switch (id) {
    case 'select':
      return <IconCursor size={size} />;
    case 'pin':
      return <IconPin size={size} />;
    case 'erase':
      return <Glyph name="erase" size={size} />;
    case 'markup':
      return <Glyph name="markup" size={size} />;
    case 'crop':
      return <Glyph name="expand" size={size} />;
    default:
      return <Glyph name="presets" size={size} />;
  }
}

/**
 * The Audio editor's rail. Trim is the image editor's crop glyph (it cuts the
 * ends off, as a crop does); Split is the scissors — a cut at one point.
 */
export function audioToolIcon(id: string, size = 18): JSX.Element {
  switch (id) {
    case 'select':
      return <IconCursor size={size} />;
    case 'pin':
      return <IconPin size={size} />;
    case 'trim':
      return <Glyph name="expand" size={size} />;
    case 'split':
      return <IconScissors size={size} />;
    case 'isolate':
      return <IconMic size={size} />;
    default:
      return <Glyph name="presets" size={size} />;
  }
}

/**
 * The Video editor's rail. Trim is the scissors: the design review found the
 * first sketch's "#" said nothing about what the tool does, and scissors are
 * the one mark everyone reads as "cut". Extend is the image editor's grow
 * glyph, Grab a frame the camera, Presets the same glyph as the Image editor's.
 */
export function videoToolIcon(id: string, size = 18): JSX.Element {
  switch (id) {
    case 'select':
      return <IconCursor size={size} />;
    case 'trim':
      return <IconScissors size={size} />;
    case 'extend':
      return <Glyph name="expand" size={size} />;
    case 'frame':
      return <IconCamera size={size} />;
    default:
      return <Glyph name="presets" size={size} />;
  }
}
