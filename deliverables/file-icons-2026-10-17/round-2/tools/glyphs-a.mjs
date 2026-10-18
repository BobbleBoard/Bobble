// Round-2 A glyph set: the same Hugeicons / app glyphs as round 1, split into elements so
// one element can carry the accent (A4). `accent` = element indexes that take the hue.
import { asset, huge } from './r2lib.mjs';

/** Split inner SVG markup into its top-level elements. */
const els = (inner) => inner.match(/<(path|circle|rect|line|polyline|polygon)\b[^>]*\/?>(<\/\1>)?/g) ?? [];

/** Split one path element's d into one element per subpath (for glyphs drawn as one path). */
const splitPath = (el) => {
  const d = el.match(/ d="([^"]+)"/)[1];
  return d.split(/(?=M)/).map((sub) => el.replace(/ d="[^"]+"/, ` d="${sub}"`));
};

const def = (inner, accent = []) => ({ parts: els(inner), accent });
export const GLYPH = {
  txt: def(huge('TextAlignLeft'), [1]),
  md: { parts: [...splitPath(els(huge('Hash'))[0]), ...splitPath(els(huge('Hash'))[1])], accent: [2] },
  docx: def(huge('FileText'), [2]),
  pdf: def(huge('Newspaper'), [1]),
  xlsx: def(huge('GridTable'), [3]),
  csv: def(huge('Table'), [1]),
  pptx: def(huge('PresentationBarChart02'), [3]),
  py: def(huge('SourceCode'), [2]),
  ts: def(huge('SourceCode'), [2]),
  // Braces has no inner element; A4 adds one centred dot in the set's idiom.
  json: { parts: [...els(huge('Braces')), '<circle cx="12" cy="12" r="1.15" class="dotfill"/>'], accent: [2], accentOnly: [2] },
  html: def(huge('WebDesign01'), [2, 3]),
  svg: def(huge('AnchorPoint'), [2]),
  png: def(asset('glyph-image'), [1]),
  wav: def(asset('glyph-audio'), [0]),
  mp4: def(asset('glyph-video'), [1]),
  glb: def(asset('glyph-studio3d'), [0, 1]),
  zip: def(huge('Archive'), []),
  bin: def(huge('FileEmpty02'), []),
};
