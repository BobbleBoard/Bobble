// FAMILY A — Ink & key.
// A neutral well, the app's own Hugeicons glyph in ink at the app's 1px stroke, and ONE
// small key tile (the mark's square) in the kind's hue. Nothing else carries colour.
import { asset, huge, icon } from './lib.mjs';

const GLYPH = {
  txt: huge('TextAlignLeft'),
  md: huge('Hash'),
  docx: huge('FileText'),
  pdf: huge('Newspaper'),
  xlsx: huge('GridTable'),
  csv: huge('Table'),
  pptx: huge('PresentationBarChart02'),
  py: huge('SourceCode'),
  ts: huge('SourceCode'),
  json: huge('Braces'),
  html: huge('WebDesign01'),
  svg: huge('AnchorPoint'),
  png: asset('glyph-image'),
  wav: asset('glyph-audio'),
  mp4: asset('glyph-video'),
  glb: asset('glyph-studio3d'),
  zip: huge('Archive'),
  bin: huge('FileEmpty02'),
};

export const A = {
  slug: 'a-ink-key',
  letter: 'A',
  title: 'Ink & key',
  sub: 'The app’s own glyph in ink, on a quiet well. One small key tile, the mark’s square, carries the kind’s hue. Nothing else is coloured.',
  why: [
    'It is Bobble’s colour rule taken literally: ink at rest, hue only as a type key. A reply full of files stays calm; the key is the one coloured pixel and it means one thing.',
    'The glyphs are the Hugeicons the sidebar and the activity chain already draw, at the same 1px stroke, so a file reads the same in the chain, the card and the canvas tree.',
    'The key is a tile from the mark, in the mark’s three hues: teal for words and numbers, sun for pictures and pages, pink for things that move. Archives and unknown files carry no key.',
  ],
  css: `
  .fa { position: relative; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px; background: var(--well); box-shadow: inset 0 0 0 0.5px var(--edge); color: var(--ink); }
  .fa .key { position: absolute; right: 5px; bottom: 5px; width: 6px; height: 6px; border-radius: 28%; background: var(--k); }
  .fa.k-ink .key { display: none; }
  .fa-s { position: relative; display: grid; place-items: center; color: var(--ink); }
  .fa-s .key { position: absolute; border-radius: 28%; background: var(--k); box-shadow: 0 0 0 1.5px var(--bg-raised); }
  .fa-s.k-ink .key { display: none; }
  `,
  tile(t, size = 40) {
    if (size >= 32) {
      return `<span class="fa k-${t.hue}">${icon(GLYPH[t.id], 20, 1)}<i class="key"></i></span>`;
    }
    // A list icon: the glyph a step smaller, so the key sits in the corner beside it, not on its strokes.
    const g = size - 3;
    const k = size >= 20 ? 5 : 4;
    return `<span class="fa-s k-${t.hue}" style="width:${size}px;height:${size}px"><span style="position:absolute;left:0;top:0;display:grid">${icon(GLYPH[t.id], g, 1)}</span><i class="key" style="width:${k}px;height:${k}px;right:-1px;bottom:-1px"></i></span>`;
  },
};
