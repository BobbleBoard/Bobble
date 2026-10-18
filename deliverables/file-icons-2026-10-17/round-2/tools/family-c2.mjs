// Round-2 C — Sheet & label, on TODAY'S page.
// The sheet is the FileGlyph page outline from packages/ui/src/components/file-glyph.tsx,
// coordinate for coordinate (r2lib.mjs reads it at build time; the only addition is the
// lower-right corner, the file's own bottom-left corner mirrored, because today's outline is
// left open there for the stroked letters). It is centred in the slot by the viewBox alone.
// Inside it: one mark per kind (the same drawing at every size) and, at 32px and up, the
// extension as real type on a hue pill. Every zone is computed from the page geometry with
// one padding value, so nothing can touch the edge, the fold or each other (checks.txt).
import { FOLD_D, PAGE_BOX as B, SHEET_D } from './r2lib.mjs';

/** Sample an absolute path (M L H V C Z) into points, in grid units. */
export function samplePath(d, step = 0.02) {
  const pts = [];
  let x = 0, y = 0, sx = 0, sy = 0;
  for (const [, cmd, args] of d.matchAll(/([MLHVCZ])([^MLHVCZ]*)/g)) {
    const n = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    const line = (x2, y2) => { const L = Math.hypot(x2 - x, y2 - y), k = Math.max(1, Math.ceil(L / step)); for (let i = 1; i <= k; i++) pts.push([x + ((x2 - x) * i) / k, y + ((y2 - y) * i) / k]); x = x2; y = y2; };
    if (cmd === 'M') { x = sx = n[0]; y = sy = n[1]; pts.push([x, y]); }
    else if (cmd === 'L') line(n[0], n[1]);
    else if (cmd === 'H') line(n[0], y);
    else if (cmd === 'V') line(x, n[0]);
    else if (cmd === 'Z') line(sx, sy);
    else if (cmd === 'C') {
      for (let j = 0; j < n.length; j += 6) {
        const [x1, y1, x2, y2, x3, y3] = n.slice(j, j + 6);
        for (let i = 1; i <= 200; i++) { const t = i / 200, u = 1 - t; pts.push([u*u*u*x + 3*u*u*t*x1 + 3*u*t*t*x2 + t*t*t*x3, u*u*u*y + 3*u*u*t*y1 + 3*u*t*t*y2 + t*t*t*y3]); }
        x = x3; y = y3;
      }
    }
  }
  return pts;
}
const OUTLINE = samplePath(SHEET_D);

/** Per-size geometry. V = the viewBox side in grid units (sets how big the page draws). */
export const SIZES = {
  40: { V: 22.222, sw: 1.25, P: 2.5, label: { H: 8, font: 6.5, pad: 2.75 }, gap: 2 },
  20: { V: 22, sw: 1, P: 1, label: null, gap: 1 },
  16: { V: 22, sw: 1, P: 1, label: null, gap: 1 },
};

/** Grid units → px for a size. The page's centre (11, 12) lands on the slot's centre. */
export function geom(size) {
  const g = SIZES[size];
  const s = size / g.V;
  const ox = 11 - g.V / 2, oy = 12 - g.V / 2;
  const X = (u) => (u - ox) * s, Y = (u) => (u - oy) * s;
  const half = g.sw / 2;
  const inner = { l: X(B.x0) + half, r: X(B.x1) - half, t: Y(B.y0) + half, b: Y(B.y1) - half };
  const foldBottom = Y(B.foldY) + half;
  let label = null;
  const MS = 0.5; // the mark's own half-stroke (1px line)
  if (g.label) {
    // The page's corners are large (8 of its 16 units), so its bottom third curves inward.
    // The label goes where the page is widest: one padding below the fold.
    const top = foldBottom + g.P;
    const R = g.label.H / 2, cx = X((B.x0 + B.x1) / 2), midY = top + R;
    const pts = OUTLINE.map(([u, v]) => [X(u), Y(v)]);
    // The pill is a stadium: the distance from a point to it is its distance to the centre
    // segment minus R. Find the widest stadium that stays P clear of the outline's inner edge.
    const clear = (hw) => pts.every(([px, py]) => {
      const sx0 = cx - hw + R, sx1 = cx + hw - R;
      const dx = Math.max(sx0 - px, 0, px - sx1);
      return Math.hypot(dx, py - midY) - R - half >= g.P - 0.02;
    });
    let lo = R, hi = size / 2;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (clear(mid)) lo = mid; else hi = mid; }
    label = { cx, top, bottom: top + g.label.H, H: g.label.H, maxW: 2 * lo };
  }
  // The mark: below the label at 32px and up; alone in the open page below the fold under that.
  const zone = label
    ? { l: inner.l + g.P + MS, r: inner.r - g.P - MS, t: label.bottom + g.P + MS, b: inner.b - g.P - MS }
    : { l: inner.l + g.P + MS, r: inner.r - g.P - MS, t: foldBottom + g.P + MS, b: inner.b - 2.2 * g.P - MS };
  return { ...g, s, ox, oy, X, Y, inner, foldBottom, label, zone };
}

/* One mark per kind, drawn in a 16 × 10 box: the same idiom as the glyph set (1px strokes,
   round caps and joins). The plain sheet is the unknown file. */
const MARK = {
  txt: 'M0.5 1H15.5M0.5 5H15.5M0.5 9H10',
  md: 'M0.5 1H7.5M3.6 5H15.5M3.6 9H12M0.8 5H0.81M0.8 9H0.81',
  // A heading (a double rule reads as bold at 1px) over two full lines.
  docx: 'M3 0.6H13M3 2.1H13M0.5 5.6H15.5M0.5 9.1H15.5',
  // A laid-out page: a picture block across the top, a line of text under it.
  pdf: 'M1.7 0.5H14.3C15 0.5 15.5 1 15.5 1.7V4.8C15.5 5.5 15 6 14.3 6H1.7C1 6 0.5 5.5 0.5 4.8V1.7C0.5 1 1 0.5 1.7 0.5ZM0.5 9.2H11',
  xlsx: 'M1.7 0.5H14.3C15 0.5 15.5 1 15.5 1.7V8.3C15.5 9 15 9.5 14.3 9.5H1.7C1 9.5 0.5 9 0.5 8.3V1.7C0.5 1 1 0.5 1.7 0.5ZM5.5 0.5V9.5M10.5 0.5V9.5M0.5 5H15.5',
  csv: 'M0.5 1H4M6.5 1H10M12.5 1H15.5M0.5 5H4M6.5 5H10M12.5 5H15.5M0.5 9H4M6.5 9H10M12.5 9H15.5',
  pptx: 'M0.5 9.5H15.5M3.5 7.5V4.5M8 7.5V1M12.5 7.5V3',
  py: 'M4.5 1L0.5 5L4.5 9M11.5 1L15.5 5L11.5 9M9.5 0.5L6.5 9.5',
  json: 'M5 0.5C3.6 0.5 3.4 1.2 3.4 2.4V3.6C3.4 4.5 2.9 5 1.8 5C2.9 5 3.4 5.5 3.4 6.4V7.6C3.4 8.8 3.6 9.5 5 9.5M11 0.5C12.4 0.5 12.6 1.2 12.6 2.4V3.6C12.6 4.5 13.1 5 14.2 5C13.1 5 12.6 5.5 12.6 6.4V7.6C12.6 8.8 12.4 9.5 11 9.5M8 5H8.01',
  html: 'M1.7 0.5H14.3C15 0.5 15.5 1 15.5 1.7V8.3C15.5 9 15 9.5 14.3 9.5H1.7C1 9.5 0.5 9 0.5 8.3V1.7C0.5 1 1 0.5 1.7 0.5ZM0.5 3.5H15.5M3 6.5H9',
  svg: 'M2 8.5C5 1.5 11 8.5 14 1.5M0.8 7.3H3.2V9.7H0.8ZM12.8 0.3H15.2V2.7H12.8Z',
  png: 'M0.5 9.5L5.5 4L9 7.5L11.5 5.5L15.5 9.5ZM12.5 0.6A1.4 1.4 0 1 1 12.5 3.4A1.4 1.4 0 1 1 12.5 0.6Z',
  wav: 'M1 4V6M4 2.5V7.5M7 0.5V9.5M10 3V7M13 1.5V8.5M15.5 4V6',
  mp4: 'M5.5 1.2L12 5L5.5 8.8Z',
  glb: 'M8 0.5L12.3 2.75V7.25L8 9.5L3.7 7.25V2.75ZM3.7 2.75L8 5L12.3 2.75M8 5V9.5',
  zip: 'M6.5 0.5H8M8 2H9.5M6.5 3.5H8M8 5H9.5M7.3 6.5H8.7C9.1 6.5 9.5 6.9 9.5 7.3V8.7C9.5 9.1 9.1 9.5 8.7 9.5H7.3C6.9 9.5 6.5 9.1 6.5 8.7V7.3C6.5 6.9 6.9 6.5 7.3 6.5Z',
  bin: '',
};
MARK.ts = MARK.py;
export const MARKS = MARK;

/** The mark placed in a zone: fitted to the zone, aspect kept, centred. Returns svg + box. */
export function placeMark(d, zone) {
  const k = Math.min((zone.r - zone.l) / 16, (zone.b - zone.t) / 10);
  const w = 16 * k, h = 10 * k;
  const x = (zone.l + zone.r - w) / 2, y = (zone.t + zone.b - h) / 2;
  return { svg: d ? `<g class="mark" transform="translate(${x.toFixed(3)} ${y.toFixed(3)}) scale(${k.toFixed(4)})"><path d="${d}"/></g>` : '<g class="mark"></g>', box: { x, y, w, h } };
}

export function sheetTile(t, size, { label = t.id.toUpperCase(), markClass = '', extraClass = '' } = {}) {
  const G = geom(size);
  const sheetT = `scale(${G.s.toFixed(5)}) translate(${(-G.ox).toFixed(4)} ${(-G.oy).toFixed(4)})`;
  const mark = placeMark(MARK[t.id] ?? '', G.zone);
  const lab = G.label
    ? `<span class="c2-lab" style="left:${G.label.cx.toFixed(3)}px;top:${G.label.top.toFixed(3)}px;height:${G.label.H}px;line-height:${G.label.H}px;font-size:${SIZES[size].label.font}px;padding:0 ${SIZES[size].label.pad}px;border-radius:${G.label.H / 2}px" data-maxw="${G.label.maxW.toFixed(2)}">${label}</span>`
    : '';
  return `<span class="c2 k-${t.hue} ${extraClass}" data-id="${t.id}" data-size="${size}" data-label="${G.label ? label : ''}" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><g class="sheet" transform="${sheetT}"><path class="outline" d="${SHEET_D}" style="stroke-width:${G.sw}px"/><path class="fold" d="${FOLD_D}" style="stroke-width:${G.sw}px"/></g><g class="${markClass}">${mark.svg}</g></svg>${lab}</span>`;
}

export const C2 = {
  slug: 'c2-sheet-label',
  letter: 'C',
  title: 'Sheet & label',
  legend: 'The label’s pill carries the type key (teal words and numbers, sun pictures and pages, pink things that move). The mark is ink.',
  sub: 'Today’s page, exactly, with a small ink mark of what is on it and the extension in real type on a hue pill. Below 32px the label drops and the mark alone identifies the kind.',
  why: [
    'The sheet is today’s document shape coordinate for coordinate, the FileGlyph page read from file-glyph.tsx, with the same fold, proportions and corners. Only the lower right is closed, with the file’s own corner mirrored, because today’s outline is left open there for the letters.',
    'The extension is real type in the wordmark’s face and weight, on the mark’s pill, so it stays sharp where today’s 1.6px stroked letters went soft. One padding value sets every gap (edge, fold, mark, label), so nothing touches; checks.txt measures it for every type and size.',
    'At 20 and 16px the label cannot be read, so it goes and the mark does the work: lines, a grid, code, braces, a picture, bars, a play button, a cube. The eight text-and-number types that were identical teal strips in round 1 now show seven shapes (PY and TS are both code and share one).',
  ],
  css: `
  .c2 { position: relative; display: block; }
  .c2 svg { display: block; overflow: visible; }
  .c2 .outline, .c2 .fold { fill: none; stroke: var(--ink); stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
  .c2 .mark path { fill: none; stroke: var(--ink-2); stroke-width: 1px; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
  .c2 .mark.hue path, .c2 .hue .mark path { stroke: var(--k-ink); }
  .c2 .c2-lab { position: absolute; transform: translateX(-50%); background: var(--k); color: var(--on-hue); text-align: center; white-space: nowrap;
    font-family: ui-rounded, "SF Pro Rounded", -apple-system, sans-serif; font-weight: 650; letter-spacing: 0.01em; }
  .c2.k-ink .c2-lab { background: var(--ink-3); color: var(--bg-raised); }
  `,
  tile(t, size = 40) {
    return sheetTile(t, size);
  },
};

/** Fit rule (the app would do the same): shrink a label's type until it fits its maximum width. */
export const FIT_SCRIPT = `<script>
(document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
  for (const el of document.querySelectorAll('.c2-lab')) {
    const max = parseFloat(el.dataset.maxw);
    // Step the type down by 0.25px to 5.5px, then tighten the tracking, then (worst cases only) go on to 4.5px.
    let f = parseFloat(el.style.fontSize), ls = 0.01;
    const wide = () => el.getBoundingClientRect().width > max;
    while (wide() && f > 5.5) { f -= 0.25; el.style.fontSize = f + 'px'; }
    while (wide() && ls > -0.04) { ls -= 0.01; el.style.letterSpacing = ls.toFixed(2) + 'em'; }
    while (wide() && f > 4.5) { f -= 0.25; el.style.fontSize = f + 'px'; }
    el.dataset.font = f;
  }
  document.documentElement.dataset.fitted = '1';
});
</script>`;
