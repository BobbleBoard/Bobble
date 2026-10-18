// FAMILY C — Sheet & label.
// A sheet of paper with a folded corner, grounded the way the design language grounds
// things (hairline + contact shadow), a faint hint of what is on it, and the
// extension as REAL type on a pill in the kind's hue, set in the wordmark's rounded face.
import { dot, hill, id, p, pill, poly, tile, vpill } from './shapes.mjs';

const X0 = 8, X1 = 32, Y0 = 3.5, Y1 = 36.5, F = 7.5, R = 2.6;
const SHEET = `M${X0 + R} ${Y0}H${X1 - F}L${X1} ${Y0 + F}V${Y1 - R}Q${X1} ${Y1} ${X1 - R} ${Y1}H${X0 + R}Q${X0} ${Y1} ${X0} ${Y1 - R}V${Y0 + R}Q${X0} ${Y0} ${X0 + R} ${Y0}Z`;
const FOLD = `M${X1 - F} ${Y0}V${Y0 + F - 1.6}Q${X1 - F} ${Y0 + F} ${X1 - F + 1.6} ${Y0 + F}H${X1}Z`;

// The hint: what is on the page, drawn faint in the upper half (y 9–20).
const HINT = {
  txt: () => [pill(13, 10, 13, 1.7, 'g'), pill(13, 13.2, 13, 1.7, 'g'), pill(13, 16.4, 9, 1.7, 'g')].join(''),
  md: () => [pill(13, 9.4, 7, 2.6, 'g2'), pill(13, 13.6, 13, 1.7, 'g'), pill(13, 16.8, 10, 1.7, 'g')].join(''),
  docx: () => [pill(13, 9.4, 9, 2.4, 'g2'), pill(13, 13.6, 13, 1.7, 'g'), pill(13, 16.8, 11, 1.7, 'g')].join(''),
  pdf: () => {
    const c = id('cpdf');
    return [
      `<clipPath id="${c}"><rect x="13" y="9" width="14" height="7" rx="1.4"/></clipPath>`,
      tile(13, 9, 14, 7, 'g', 1.4),
      `<g clip-path="url(#${c})">${hill(17, 18, 6, 'g2')}${hill(23, 18.5, 5, 'g2')}</g>`,
      pill(13, 17.4, 14, 1.6, 'g'),
    ].join('');
  },
  xlsx: () =>
    [
      tile(13, 9, 14, 9.5, 'gs', 1.2),
      p('M17.7 9V18.5M22.3 9V18.5M13 12.2H27M13 15.4H27', 'gl'),
      tile(13, 9, 14, 3.2, 'g', 1.2),
    ].join(''),
  csv: () => {
    const out = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push(pill(13 + c * 5, 9.6 + r * 3.3, [3.5, 4, 3][c], 1.7, r === 0 ? 'g2' : 'g'));
    return out.join('');
  },
  pptx: () => [tile(12.5, 9.5, 15, 9.5, 'gs', 1.4), tile(15, 14, 2, 3, 'g2', 0.6), tile(18.5, 12, 2, 5, 'g2', 0.6), tile(22, 13, 2, 4, 'g2', 0.6)].join(''),
  py: () => [pill(13, 9.6, 8, 1.7, 'g2'), pill(15.5, 12.8, 10, 1.7, 'g'), pill(18, 16, 7, 1.7, 'g'), pill(15.5, 19.2, 5, 1.7, 'g')].join(''),
  json: () => [p('M15.5 9.5C14 9.5 14 10.3 14 11.5V13C14 14 13.6 14.5 12.8 14.5C13.6 14.5 14 15 14 16V17.5C14 18.7 14 19.5 15.5 19.5', 'gls'), p('M24.5 9.5C26 9.5 26 10.3 26 11.5V13C26 14 26.4 14.5 27.2 14.5C26.4 14.5 26 15 26 16V17.5C26 18.7 26 19.5 24.5 19.5', 'gls'), pill(17, 12.4, 6, 1.6, 'g'), pill(17, 15.6, 4.5, 1.6, 'g')].join(''),
  html: () => [tile(12.5, 9, 15, 10.5, 'gs', 1.4), dot(14.4, 10.9, 0.6, 'g2'), dot(16.2, 10.9, 0.6, 'g2'), dot(18, 10.9, 0.6, 'g2'), tile(14, 13, 12, 3.4, 'g', 0.8), pill(14, 17.2, 6, 1.3, 'g')].join(''),
  svg: () => [p('M13.5 19C15.5 12 24.5 16 26.5 9.5', 'gls'), tile(12.2, 17.7, 2.6, 2.6, 'g2', 0.7), tile(25.2, 8.2, 2.6, 2.6, 'g2', 0.7)].join(''),
  png: () => {
    const c = id('cpng');
    return [`<clipPath id="${c}"><rect x="12.5" y="8.5" width="15" height="11" rx="1.6"/></clipPath>`, tile(12.5, 8.5, 15, 11, 'g', 1.6), `<g clip-path="url(#${c})">${hill(23.5, 21, 7, 'g2')}${hill(17, 22, 9, 'g2')}</g>`, dot(23.6, 11.6, 1.4, 'g2')].join('');
  },
  wav: () => [3, 6, 10, 6, 8, 4, 2].map((h, k) => vpill(13.5 + k * 2.2, 14, 1.3, h, 'g2')).join(''),
  mp4: () => [tile(12.5, 9, 15, 10, 'g', 1.6), poly([[18.4, 11.6], [18.4, 16.4], [22.4, 14]], 'g2r')].join(''),
  glb: () => [poly([[20, 8.6], [25.5, 11.6], [20, 14.6], [14.5, 11.6]], 'gc1'), poly([[14.5, 11.6], [20, 14.6], [20, 20.6], [14.5, 17.6]], 'gc2'), poly([[20, 14.6], [25.5, 11.6], [25.5, 17.6], [20, 20.6]], 'gc3')].join(''),
  zip: () => {
    const out = [];
    for (let k = 0; k < 6; k++) out.push(tile(k % 2 ? 20 : 18, 5.2 + k * 2.4, 2, 1.6, 'g2', 0.4));
    out.push(tile(17.8, 19.4, 4.4, 3, 'g2', 0.9));
    return out.join('');
  },
  bin: () => [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => pill(13 + c * 3.6, 9.8 + r * 3.3, 2.6, 1.6, 'g')).join('')).join(''),
};
HINT.ts = HINT.py;

export const C = {
  slug: 'c-sheet-label',
  letter: 'C',
  title: 'Sheet & label',
  sub: 'A sheet of paper with a folded corner, a faint hint of what is on it, and the extension in real type on a pill in the kind’s hue.',
  why: [
    'The extension is set in real type, in the Bobble wordmark’s own face and weight (SF Pro Rounded, 650). Today the letters are 1.6px strokes drawn on a 24-grid, which go soft and spidery at this size.',
    'The paper is grounded the way the design language grounds things: a hairline edge and a contact shadow, not an outline drawing. Below 32px the label becomes a strip of the hue across the sheet, since letters cannot be read there.',
    'The label is the mark’s pill in the kind’s hue, with near-black on-hue text in both themes, as the language asks. It is the most familiar of the four, made in Bobble’s materials rather than one colour per app.',
  ],
  css: `
  .fc { position: relative; display: block; width: 40px; height: 40px; }
  .fc svg { display: block; overflow: visible; }
  .fc .sheet { fill: var(--paper); stroke: var(--edge-strong); stroke-width: 0.75; }
  .t-light .fc .sheetwrap, .t-light .fc-s .sheetwrap { filter: drop-shadow(0 0.5px 0.6px rgba(0,0,0,0.14)) drop-shadow(0 1.5px 2.5px rgba(0,0,0,0.08)); }
  .t-dark .fc .sheetwrap, .t-dark .fc-s .sheetwrap { filter: drop-shadow(0 0.5px 0.6px rgba(0,0,0,0.55)) drop-shadow(0 1.5px 2px rgba(0,0,0,0.35)); }
  .fc .fold { fill: var(--fold); stroke: var(--edge-strong); stroke-width: 0.75; stroke-linejoin: round; }
  .fc .g { fill: color-mix(in srgb, var(--ink) 14%, transparent); }
  .fc .g2 { fill: color-mix(in srgb, var(--ink) 30%, transparent); }
  .fc .g2r { fill: color-mix(in srgb, var(--ink) 30%, transparent); stroke: color-mix(in srgb, var(--ink) 30%, transparent); stroke-width: 0.8; stroke-linejoin: round; }
  .fc .gs { fill: none; stroke: color-mix(in srgb, var(--ink) 30%, transparent); stroke-width: 0.7; }
  .fc .gl { fill: none; stroke: color-mix(in srgb, var(--ink) 18%, transparent); stroke-width: 0.6; }
  .fc .gls { fill: none; stroke: color-mix(in srgb, var(--ink) 32%, transparent); stroke-width: 1; stroke-linecap: round; }
  .fc .gc1 { fill: color-mix(in srgb, var(--ink) 14%, transparent); } .fc .gc2 { fill: color-mix(in srgb, var(--ink) 26%, transparent); } .fc .gc3 { fill: color-mix(in srgb, var(--ink) 40%, transparent); }
  .fc .lab { position: absolute; left: 20px; transform: translateX(-50%); top: 24px; height: 9.5px; min-width: 14px; padding: 0 2.5px; border-radius: 4.75px; background: var(--k); color: var(--on-hue); text-align: center;
    font: 650 6.75px/9.5px ui-rounded, "SF Pro Rounded", -apple-system, sans-serif; letter-spacing: 0; white-space: nowrap; }
  .fc.k-ink .lab { background: var(--ink-3); color: var(--bg-raised); }
  .fc-s { display: block; }
  .fc-s svg { display: block; overflow: visible; }
  .fc-s .sheet { fill: var(--paper); stroke: var(--edge-strong); stroke-width: 0.8; }
  .fc-s .fold { fill: var(--fold); stroke: var(--edge-strong); stroke-width: 0.8; stroke-linejoin: round; }
  .fc-s .band { fill: var(--k); }
  .fc-s .edge { fill: none; stroke: var(--edge-strong); stroke-width: 0.8; }
  .fc-s.k-ink .band { fill: var(--ink-3); }
  `,
  tile(t, size = 40) {
    const paper = `<g class="sheetwrap"><path class="sheet" d="${SHEET}" vector-effect="non-scaling-stroke"/><path class="fold" d="${FOLD}" vector-effect="non-scaling-stroke"/></g>`;
    if (size >= 32) {
      return `<span class="fc k-${t.hue}"><svg width="40" height="40" viewBox="0 0 40 40">${paper}${HINT[t.id]()}</svg><span class="lab">${t.id.toUpperCase()}</span></span>`;
    }
    // Small: the sheet alone with the label reduced to a band of the hue (letters cannot be read at 20px).
    const c = id('csm');
    return `<span class="fc-s k-${t.hue}" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 40 40"><clipPath id="${c}"><path d="${SHEET}"/></clipPath>${paper}<rect class="band" x="0" y="23" width="40" height="9" clip-path="url(#${c})"/><path class="edge" d="${SHEET}" vector-effect="non-scaling-stroke"/></svg></span>`;
  },
};
