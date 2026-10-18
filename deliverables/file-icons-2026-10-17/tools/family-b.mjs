// FAMILY B — Tiles.
// No lettering. Each kind is a tiny Bobble picture built ONLY from the mark's three
// shapes (tile, dot, pill), in the design language's picture grammar: words are pills,
// cells are tiles, a picture is two hills (tiles turned 45°) and a sun, a number is a
// bar on a baseline. One hue per kind on that hue's tint wash.
import { dot, hill, id, p, pill, poly, tile, vpill } from './shapes.mjs';

const D = {
  txt: () => [pill(10, 11.5, 20, 3, 'h'), pill(10, 17, 20, 3, 'h'), pill(10, 22.5, 15, 3, 'h'), pill(10, 28, 9, 3, 'h')].join(''),
  md: () =>
    [
      pill(10, 9, 12, 4.6, 'i'),
      pill(10, 16.6, 20, 2.6, 'h'),
      pill(10, 21, 16, 2.6, 'h'),
      dot(11.4, 27, 1.5, 'i'),
      pill(14.6, 25.7, 13, 2.6, 'h'),
      dot(11.4, 31.6, 1.5, 'i'),
      pill(14.6, 30.3, 9, 2.6, 'h'),
    ].join(''),
  docx: () =>
    [
      tile(10, 7, 20, 26, 'pe', 3),
      pill(13.5, 10.8, 9, 3, 'i'),
      pill(13.5, 16.4, 13, 2.2, 'h'),
      pill(13.5, 20, 13, 2.2, 'h'),
      pill(13.5, 23.6, 13, 2.2, 'h'),
      pill(13.5, 27.2, 8, 2.2, 'h'),
    ].join(''),
  pdf: () => {
    const c = id('bpdf');
    return [
      tile(10, 7, 20, 26, 'pe', 3),
      `<clipPath id="${c}"><rect x="12.5" y="9.5" width="15" height="10" rx="2"/></clipPath>`,
      tile(12.5, 9.5, 15, 10, 'm', 2),
      `<g clip-path="url(#${c})">${hill(17, 22, 8, 'h')}${hill(24, 22.5, 6.5, 'i')}</g>`,
      dot(24, 12.6, 1.4, 'i'),
      pill(12.5, 22.2, 15, 2.2, 'h'),
      pill(12.5, 25.8, 15, 2.2, 'h'),
      pill(12.5, 29.4, 9, 2.2, 'h'),
    ].join('');
  },
  xlsx: () => {
    const w = 7, h = 5, g = 1.2;
    const x0 = 20 - (3 * w + 2 * g) / 2, y0 = 20 - (4 * h + 3 * g) / 2;
    const out = [];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 3; c++) {
        const x = x0 + c * (w + g), y = y0 + r * (h + g);
        const cls = r === 0 ? 'i' : r === 2 && c === 1 ? 'h' : c === 1 ? 'm' : 'p';
        out.push(tile(x, y, w, h, cls, 1.25));
      }
    }
    return out.join('');
  },
  csv: () => {
    const xs = [9, 17.5, 26.5];
    const ws = [[6, 7, 4.5], [5, 8, 4], [6.5, 6, 4.5], [4, 7.5, 3.5], [6, 5, 4]];
    const out = [];
    ws.forEach((row, r) => row.forEach((w, c) => out.push(pill(xs[c], 10 + r * 5, w, 2.6, r === 0 ? 'i' : 'h'))));
    return out.join('');
  },
  pptx: () =>
    [
      tile(6, 10.5, 28, 19, 'pe', 3),
      pill(9.5, 14, 9, 3, 'i'),
      pill(9.5, 19.6, 8, 2.2, 'h'),
      pill(9.5, 23.2, 6, 2.2, 'h'),
      tile(21, 20.5, 3, 6, 'h', 1),
      tile(25, 15.5, 3, 11, 'i', 1),
      tile(29, 18.5, 3, 8, 'h', 1),
    ].join(''),
  py: () =>
    [
      pill(9, 9.5, 6, 2.6, 'i'),
      pill(16.6, 9.5, 11, 2.6, 'h'),
      pill(13, 14.6, 14, 2.6, 'h'),
      pill(13, 19.7, 4, 2.6, 'i'),
      pill(18.6, 19.7, 10, 2.6, 'h'),
      pill(17, 24.8, 13, 2.6, 'h'),
      pill(13, 29.9, 6, 2.6, 'i'),
      pill(20.6, 29.9, 5, 2.6, 'h'),
    ].join(''),
  json: () =>
    [
      p('M14.5 9.5C12.2 9.5 12 10.6 12 12.6V16.4C12 18.6 11.4 20 9.2 20C11.4 20 12 21.4 12 23.6V27.4C12 29.4 12.2 30.5 14.5 30.5', 'si'),
      p('M25.5 9.5C27.8 9.5 28 10.6 28 12.6V16.4C28 18.6 28.6 20 30.8 20C28.6 20 28 21.4 28 23.6V27.4C28 29.4 27.8 30.5 25.5 30.5', 'si'),
      dot(16.8, 15, 1.3, 'i'),
      pill(19, 13.8, 5, 2.4, 'h'),
      dot(16.8, 20, 1.3, 'i'),
      pill(19, 18.8, 3.8, 2.4, 'h'),
      dot(16.8, 25, 1.3, 'i'),
      pill(19, 23.8, 5.4, 2.4, 'h'),
    ].join(''),
  html: () =>
    [
      tile(6, 8.5, 28, 23, 'pe', 3),
      dot(9.4, 11.9, 1.05, 'm'),
      dot(12.4, 11.9, 1.05, 'm'),
      dot(15.4, 11.9, 1.05, 'm'),
      tile(9, 15.5, 22, 7.5, 'h', 1.8),
      pill(9, 25.6, 11, 2.2, 'i'),
      pill(23, 24.9, 8, 3.6, 'h'),
    ].join(''),
  svg: () =>
    [
      p('M10.5 29.5C14 18 26 22 29.5 10.5', 'sh'),
      tile(8, 27, 5, 5, 'node', 1.4),
      tile(27, 8, 5, 5, 'node', 1.4),
      dot(20, 20, 2, 'i'),
    ].join(''),
  png: () => {
    const c = id('bpng');
    return [
      `<clipPath id="${c}"><rect x="7" y="8" width="26" height="24" rx="3.5"/></clipPath>`,
      tile(7, 8, 26, 24, 'plate', 3.5),
      `<g clip-path="url(#${c})">${hill(26, 32, 13, 'm')}${hill(15, 34, 17, 'h')}</g>`,
      dot(26, 15, 3, 'h'),
    ].join('');
  },
  wav: () => {
    const hs = [6, 13, 21, 12, 17, 9, 4];
    return hs.map((h, k) => vpill(8.75 + k * 3.75, 20, 2.4, h, h === 21 ? 'i' : 'h')).join('');
  },
  mp4: () =>
    [
      tile(6, 8.5, 28, 18, 'm', 3.5),
      poly([[17.6, 13.4], [17.6, 21.6], [24.4, 17.5]], 'play'),
      pill(6, 30, 28, 2.2, 'm'),
      pill(6, 30, 12, 2.2, 'i'),
      dot(18, 31.1, 2.2, 'i'),
    ].join(''),
  glb: () =>
    [
      poly([[20, 8.5], [30, 14], [20, 19.5], [10, 14]], 'cm'),
      poly([[10, 14], [20, 19.5], [20, 31], [10, 25.5]], 'ch'),
      poly([[20, 19.5], [30, 14], [30, 25.5], [20, 31]], 'ci'),
    ].join(''),
  zip: () => [tile(8, 14, 24, 17, 'h', 3), tile(6.5, 9.5, 27, 5.5, 'i', 1.8), pill(16, 19.5, 8, 2.6, 'p')].join(''),
  bin: () => [tile(12, 7.5, 16, 25, 'h', 3.5), dot(16.4, 20, 1.3, 'p'), dot(20, 20, 1.3, 'p'), dot(23.6, 20, 1.3, 'p')].join(''),
};
D.ts = D.py;

export const B = {
  slug: 'b-tiles',
  letter: 'B',
  title: 'Tiles',
  sub: 'No letters. Each kind is a tiny Bobble picture built only from the mark’s square, dot and pill, in the kind’s hue on that hue’s tint.',
  why: [
    'It is the design language’s own picture grammar shrunk to 40px: words are pills, cells are tiles, a picture is two hills and a sun, a number is a bar. A file card looks like it came from the same hand as the intro cards and empty states.',
    'Three hues by job, not one colour per app the way Drive and Finder do it: teal for words and numbers, sun for pictures and pages, pink for things that move. A sheet and a doc share teal; their shapes tell them apart.',
    'Solid shapes, not 1px strokes, so it holds at 16px. The tile’s corner is the mark’s 28%, so the tile is the same shape at every size.',
  ],
  css: `
  .fb { display: block; border-radius: 28%; background: var(--k-tint); box-shadow: inset 0 0 0 0.5px color-mix(in srgb, var(--k-ink) 26%, transparent); }
  .fb svg { display: block; }
  .fb .h { fill: var(--k); }
  .fb .i { fill: var(--k-ink); }
  .fb .m { fill: color-mix(in srgb, var(--k) 45%, var(--k-tint)); }
  .fb .p { fill: var(--paper); }
  .fb .pe { fill: var(--paper); stroke: color-mix(in srgb, var(--k-ink) 28%, transparent); stroke-width: 0.6; }
  .fb .pick { fill: var(--paper); stroke: var(--k-ink); stroke-width: 1.1; }
  .fb .plate { fill: color-mix(in srgb, var(--k) 16%, var(--paper)); }
  .fb .node { fill: var(--paper); stroke: var(--k-ink); stroke-width: 1.1; }
  .fb .sh { fill: none; stroke: var(--k); stroke-width: 2.4; stroke-linecap: round; }
  .fb .si { fill: none; stroke: var(--k-ink); stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  .fb .sm { fill: none; stroke: color-mix(in srgb, var(--k-ink) 55%, transparent); stroke-width: 0.9; }
  .fb .play { fill: var(--paper); stroke: var(--paper); stroke-width: 1.6; stroke-linejoin: round; }
  .fb .cm { fill: color-mix(in srgb, var(--k) 45%, var(--k-tint)); stroke: color-mix(in srgb, var(--k) 45%, var(--k-tint)); stroke-width: 1.4; stroke-linejoin: round; }
  .fb .ch { fill: var(--k); stroke: var(--k); stroke-width: 1.4; stroke-linejoin: round; }
  .fb .ci { fill: var(--k-ink); stroke: var(--k-ink); stroke-width: 1.4; stroke-linejoin: round; }
  .t-dark .fb .pe, .t-dark .fb .p, .t-dark .fb .pick, .t-dark .fb .node, .t-dark .fb .play { fill: color-mix(in srgb, var(--k) 10%, #3a3a3f); }
  .t-dark .fb .play { stroke: color-mix(in srgb, var(--k) 10%, #3a3a3f); fill: #f5f5f7; stroke: #f5f5f7; }
  .t-dark .fb .plate { fill: color-mix(in srgb, var(--k) 14%, #2a2a2e); }
  `,
  tile(t, size = 40) {
    return `<span class="fb k-${t.hue}" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 40 40">${D[t.id]()}</svg></span>`;
  },
};
