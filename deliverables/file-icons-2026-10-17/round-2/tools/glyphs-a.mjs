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
  // Stacked pages: a multi-page document (round 1's Newspaper read as news).
  pdf: def(huge('Files01'), [3]),
  xlsx: def(huge('GridTable'), [3]),
  csv: def(huge('Table'), [1]),
  pptx: def(huge('PresentationBarChart02'), [3]),
  py: def(huge('SourceCode'), [2]),
  ts: def(huge('SourceCode'), [2]),
  // The braces ARE the meaningful part, so in A4 they take the hue (no added dot).
  json: def(huge('Braces'), [0, 1]),
  html: def(huge('WebDesign01'), [2, 3]),
  svg: def(huge('AnchorPoint'), [7, 8]), // the two curves, not the node (a node read as a dot)
  png: def(asset('glyph-image'), [2]), // the hills, not the sun (a 2px sun read as a dot)
  wav: def(asset('glyph-audio'), [0]),
  mp4: def(asset('glyph-video'), [1]),
  glb: def(asset('glyph-studio3d'), [0, 1]),
  zip: def(huge('FileZip'), []), // a page with a zipper (round 1's Archive read as a drawer)
  bin: def(huge('FileEmpty02'), []),
};
