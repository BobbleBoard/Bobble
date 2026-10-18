// Round-2 A: the ink glyph on a quiet well, with the corner key square REMOVED. Four ways to
// carry (or not carry) the type key. All four share one glyph polish: each glyph is placed
// by its optical centre and drawn at a per-glyph scale that evens out size and weight
// (a-metrics.json, measured headless by measure-a.mjs).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { GLYPH } from './glyphs-a.mjs';

const M = JSON.parse(readFileSync(path.join(import.meta.dirname, 'a-metrics.json'), 'utf8'));

/** The glyph, optically centred in a box of `box` px, drawn so 24 units = `px` px (× its scale). */
function glyph(t, box, px, mode) {
  const g = GLYPH[t.id];
  const m = M[t.id];
  const k = (px / 24) * m.scale;
  const parts = g.parts
    .map((el, i) => {
      const accent = g.accent.includes(i);
      if ((g.accentOnly ?? []).includes(i) && mode !== 'accent') return '';
      const cls = mode === 'accent' && accent ? 'acc' : '';
      return cls ? el.replace(/^<(\w+)/, `<$1 class="${cls}${el.includes('dotfill') ? ' accfill' : ''}"`).replace(/ class="dotfill"/, '') : el;
    })
    .join('');
  const c = box / 2;
  return `<svg class="ic" width="${box}" height="${box}" viewBox="0 0 ${box} ${box}" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(${c} ${c}) scale(${+k.toFixed(4)}) translate(${-m.cx} ${-m.cy})">${parts}</g></svg>`;
}

const COMMON_CSS = `
  .a2w { position: relative; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px; background: var(--well); box-shadow: inset 0 0 0 0.5px var(--edge); color: var(--ink); }
  .a2s { display: grid; place-items: center; color: var(--ink); }
  .a2w svg, .a2s svg { display: block; }
  .a2w .acc, .a2s .acc { stroke: var(--k-ink); }
  .a2w .accfill, .a2s .accfill { fill: var(--k-ink); stroke: none; }
`;

const base = {
  tile(t, size = 40) {
    if (size >= 32) return `<span class="a2w ${this.cls} k-${t.hue}">${glyph(t, 40, 20, this.mode)}</span>`;
    return `<span class="a2s ${this.cls} k-${t.hue}" style="width:${size}px;height:${size}px">${glyph(t, size, size, this.mode)}</span>`;
  },
};

export const A1 = {
  ...base,
  slug: 'a1-pure-ink',
  letter: 'A1',
  title: 'Pure ink',
  mode: 'ink',
  cls: 'v-a1',
  legend: 'No type colour at all. The glyph alone tells the kinds apart.',
  sub: 'The glyph in ink on a quiet well, and nothing else. No key, no tint, no hue.',
  why: [
    'The strictest reading of Bobble’s rule: ink at rest. A reply with ten files has no colour in it at all, so the teal Open button stays the only coloured thing on each card.',
    'The type is carried entirely by the glyph, so the glyphs had to get better. Each one is now placed by its optical centre and sized so none reads larger or heavier than the rest.',
    'It is the same drawing in the card, the activity chain and the canvas file tree, in ink everywhere, which is how the sidebar already works.',
  ],
  css: COMMON_CSS,
};

export const A2 = {
  ...base,
  slug: 'a2-tinted-well',
  letter: 'A2',
  title: 'Tinted well',
  mode: 'ink',
  cls: 'v-a2',
  legend: 'The well takes an 8% tint of the kind’s hue (12% in dark). The glyph stays ink.',
  sub: 'The glyph stays ink. The type key moves into the well itself: a faint wash of the kind’s hue.',
  why: [
    'The key becomes a surface, not a mark. There is nothing to read as a badge, and a column of cards shows three quiet families of wash rather than a scatter of dots.',
    'It uses the design language’s own rule for hue: tints are washes behind a picture. It is far quieter than the -tint tokens, so it never reaches the weight of the teal Open button.',
    'In lists the glyph is ink on the row, the same as A1. The wash only appears where there is a well to hold it.',
  ],
  css: `
  .v-a2.a2w { background: color-mix(in srgb, var(--k) 8%, var(--bg-raised)); box-shadow: inset 0 0 0 0.5px color-mix(in srgb, var(--k-ink) 16%, var(--edge)); }
  .t-dark .v-a2.a2w { background: color-mix(in srgb, var(--k) 12%, var(--bg-raised)); }
  .v-a2.a2w.k-ink { background: var(--well); box-shadow: inset 0 0 0 0.5px var(--edge); }
  `,
};

export const A3 = {
  ...base,
  slug: 'a3-hue-glyph',
  letter: 'A3',
  title: 'Hue glyph',
  mode: 'hue',
  cls: 'v-a3',
  legend: 'The glyph’s stroke takes the kind’s -ink colour (4.5:1 or better on the well). The well stays neutral.',
  sub: 'The well stays neutral. The glyph itself is drawn in the kind’s hue, in its accessible -ink step.',
  why: [
    'The colour is in the drawing, so nothing is added to the tile. The hue costs no extra pixels and needs no key to explain it.',
    'Each stroke uses the -ink step the design language made for text and glyphs in a hue (teal-ink, sun-ink, pink-ink). Every one holds at least 5:1 on the well in both themes (a-metrics.txt).',
    'It is the most colourful of the three. Teal-ink is close to the Open button’s teal, so a row of text and code files puts two teals on each card.',
  ],
  css: `
  .v-a3 { color: var(--k-ink); }
  .v-a3.k-ink { color: var(--ink); }
  `,
};

export const A4 = {
  ...base,
  slug: 'a4-accent-stroke',
  letter: 'A4',
  title: 'Accent stroke',
  mode: 'accent',
  cls: 'v-a4',
  legend: 'Ink glyph. One meaningful stroke takes the kind’s -ink colour: a chart’s bars, a picture’s hills, code’s slash.',
  sub: 'The glyph stays ink, and one meaningful stroke of it takes the hue: the chart’s bars, the picture’s hills, the code’s slash, the sheet’s header rule.',
  why: [
    'This direction is my own. Colour is used the way SF Symbols’ palette mode uses it: one part of the drawing, chosen for what it means. The key is part of the glyph rather than bolted on, and it is a few pixels, not a tile.',
    'It reads as ink at a glance and as a type key on a second look. That is the restraint the colour rule asks for, and it never forms a block of teal beside the Open button.',
    'The accent is always a stroke, never a dot: the bars, the slash, the hills, the curves, the header rule. Where the glyph is nothing but its meaningful part (JSON’s braces), the whole glyph takes it. Archives and unknown files stay all ink.',
  ],
  css: ``,
};

export const A_VARIANTS = [A1, A2, A3, A4];
export { M as A_METRICS };
