/**
 * The editor's glyphs — all from the app's own set (Hugeicons through
 * @pi-desktop/ui and its Glyph set). Nothing is drawn here and no brand mark
 * is used; a preset names what its glyph stands for, so a swap is one line.
 */
import {
  Glyph,
  IconAppWindow,
  IconCamera,
  IconCube,
  IconFilm,
  IconImage,
  IconMonitor,
  IconMoon,
  IconPencil,
  IconQuill,
  IconRefresh,
  IconSparkle,
  IconStar,
  IconStudio3d,
  IconSun,
} from '@pi-desktop/ui';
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
};

export function PresetGlyph({ id, size = 18 }: { id: string; size?: number }): JSX.Element {
  return (PRESET_GLYPHS[id] ?? ((s: number) => <Glyph name="presets" size={s} />))(size);
}
