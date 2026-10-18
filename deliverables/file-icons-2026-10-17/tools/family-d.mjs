// FAMILY D — Peek.
// The tile shows the file itself, cropped from its top-left corner: the first lines of a
// text file as word-shaped pills, code in Bobble's syntax colours, the real grid of a
// sheet, a picture's own thumbnail, a sound's own envelope. No two files look the same.
// Colour appears only where the FILE has it (the review's "this is the content").
import { dot, id, p, pill, poly, tile, vpill } from './shapes.mjs';

/** Monospace lines of [text, cls] tokens → pills (spaces advance, runs become one pill). */
function mono(lines, { x = 8, y = 9, cw = 0.95, pitch = 3.3, h = 1.5 } = {}) {
  const out = [];
  lines.forEach((toks, li) => {
    let cx = x;
    const yy = y + li * pitch;
    for (const [text, cls, hh] of toks) {
      for (const run of text.split(/( +)/)) {
        if (run === '') continue;
        if (/^ +$/.test(run)) {
          cx += run.length * cw;
          continue;
        }
        const ph = hh ?? h;
        out.push(pill(cx, yy - (ph - h) / 2, Math.max(run.length * cw - 0.35, ph), ph, cls));
        cx += run.length * cw;
      }
    }
  });
  return out.join('');
}
/** Proportional prose: word pills, wrapped at maxX. */
function prose(text, { x, y, cw = 0.78, pitch = 3.3, h = 1.4, maxX = 36, gap = 1.1, cls = 'tx' }) {
  const out = [];
  let cx = x, cy = y;
  for (const w of text.split(/\s+/)) {
    const ww = w.length * cw;
    if (cx + ww > maxX && cx > x) {
      cx = x;
      cy += pitch;
    }
    out.push(pill(cx, cy, ww, h, cls));
    cx += ww + gap;
  }
  return { svg: out.join(''), y: cy };
}
const page = (x, y) => `<g class="pgw">${tile(x, y, 50, 50, 'pg', 2.2)}</g>`;
const T = (s, c = 'pl', h) => [s, c, h];

const D = {
  txt: () =>
    page(4.5, 4.5) +
    mono(
      ['Bonsai care, week one', '', 'Water when the top of', 'the soil feels dry,', 'not before. Turn the', 'pot a quarter each', 'Sunday so it grows'].map(
        (s) => [T(s, 'tx')],
      ),
      { x: 8, y: 8.6, cw: 1.12, pitch: 3.6, h: 1.5 },
    ),
  md: () =>
    page(4.5, 4.5) +
    mono(
      [
        [T('#', 'tm', 2.3), T(' '), T('Care notes', 'th', 2.3)],
        [],
        [T('Water when the soil', 'tx')],
        [T('is dry, not before.', 'tx')],
        [],
        [T('-', 'tm'), T(' '), T('Turn the pot weekly', 'tx')],
        [T('-', 'tm'), T(' '), T('Feed in spring', 'tx')],
        [T('##', 'tm', 2), T(' '), T('Pruning', 'th', 2)],
      ],
      { x: 8, y: 8.8, cw: 1.12, pitch: 3.6, h: 1.5 },
    ),
  docx: () => {
    const a = prose('Watering plan', { x: 11, y: 10, cw: 1.25, h: 2.6, cls: 'th', maxX: 40 });
    const b = prose('For the juniper and the maple', { x: 11, y: 15, cw: 0.7, h: 1.4, cls: 'tm', maxX: 40 });
    const c = prose('Water the juniper when the top centimetre of soil is dry. In summer that is most days; in winter it may be once a week or less.', { x: 11, y: 20.5, cw: 0.72, h: 1.4, maxX: 42 });
    return page(5, 4) + a.svg + b.svg + c.svg;
  },
  pdf: () => {
    const c = id('dpdf');
    const t = prose('Small trees, big patience: a field guide to five species', { x: 9, y: 26.5, cw: 0.62, h: 1.3, maxX: 22.5, pitch: 3 });
    const t2 = prose('Junipers want sun and air. Maples want shade at noon and water often.', { x: 24.5, y: 26.5, cw: 0.62, h: 1.3, maxX: 40, pitch: 3 });
    return [
      page(5, 4),
      `<clipPath id="${c}"><rect x="5" y="4" width="50" height="19"/></clipPath>`,
      `<g clip-path="url(#${c})"><rect x="5" y="4" width="50" height="19" class="pdf-sky"/>`,
      `<ellipse cx="13" cy="27" rx="16" ry="9" class="pdf-hill2"/><ellipse cx="34" cy="29" rx="20" ry="10" class="pdf-hill"/></g>`,
      pill(9, 8.5, 15, 2.6, 'pdf-title'),
      pill(9, 12.5, 9, 1.5, 'pdf-title2'),
      t.svg,
      t2.svg,
    ].join('');
  },
  xlsx: () => {
    const cols = [3, 16.5, 26.5, 36.5];
    const out = [`<rect x="0" y="0" width="40" height="40" class="pg0"/>`, `<rect x="0" y="3" width="40" height="4.6" class="xl-head"/>`];
    const rows = [
      ['tree', 'cm', 'yrs'],
      ['juniper', '42', '12'],
      ['maple', '31', '7'],
      ['pine', '55', '19'],
      ['ficus', '28', '5'],
      ['elm', '36', '9'],
      ['olive', '24', '11'],
      ['larch', '47', '14'],
    ];
    rows.forEach((r, i) => {
      const y = 3 + i * 4.6;
      out.push(`<rect x="0" y="${y + 4.6}" width="40" height="0.35" class="xl-line"/>`);
      r.forEach((v, c) => {
        const w = v.length * 0.95;
        const right = cols[c + 1] - 1.6;
        const x = c === 0 ? cols[0] + 1.4 : right - w;
        out.push(pill(x, y + 1.6, w, 1.5, i === 0 ? 'th' : c === 0 ? 'tx' : 'xl-num'));
      });
    });
    for (const x of cols.slice(1)) out.push(`<rect x="${x}" y="3" width="0.35" height="40" class="xl-line"/>`);
    return out.join('');
  },
  csv: () =>
    page(4.5, 4.5) +
    mono(
      [
        [T('species', 'th'), T(',', 'pu'), T('height', 'th'), T(',', 'pu'), T('age', 'th')],
        [T('juniper'), T(',', 'pu'), T('42', 'n'), T(',', 'pu'), T('12', 'n')],
        [T('maple'), T(',', 'pu'), T('31', 'n'), T(',', 'pu'), T('7', 'n')],
        [T('pine'), T(',', 'pu'), T('55', 'n'), T(',', 'pu'), T('19', 'n')],
        [T('ficus'), T(',', 'pu'), T('28', 'n'), T(',', 'pu'), T('5', 'n')],
        [T('elm'), T(',', 'pu'), T('36', 'n'), T(',', 'pu'), T('9', 'n')],
        [T('olive'), T(',', 'pu'), T('24', 'n'), T(',', 'pu'), T('11', 'n')],
        [T('larch'), T(',', 'pu'), T('47', 'n'), T(',', 'pu'), T('14', 'n')],
      ],
      { x: 8, y: 8.6, cw: 1.12, pitch: 3.5 },
    ),
  pptx: () => {
    const c = id('dppt');
    return [
      `<g class="pgw"><rect x="2.5" y="10" width="35" height="19.7" rx="1.2" class="ppt-bg"/></g>`,
      `<clipPath id="${c}"><rect x="21" y="10" width="16.5" height="19.7"/></clipPath>`,
      `<g clip-path="url(#${c})"><rect x="21" y="10" width="16.5" height="19.7" class="ppt-pic"/><ellipse cx="29" cy="31" rx="11" ry="8" class="ppt-hill"/><circle cx="32.5" cy="15.5" r="2.2" class="ppt-sun"/></g>`,
      pill(5.5, 14, 12, 2.6, 'ppt-t'),
      pill(5.5, 17.6, 8, 2.6, 'ppt-t'),
      pill(5.5, 22.6, 11, 1.3, 'ppt-s'),
      pill(5.5, 25, 8, 1.3, 'ppt-s'),
    ].join('');
  },
  py: () =>
    page(4.5, 4.5) +
    mono(
      [
        [T('import', 'k'), T(' time')],
        [T('from', 'k'), T(' bonsai '), T('import', 'k'), T(' '), T('Tree', 'y')],
        [],
        [T('def', 'k'), T(' '), T('prune', 'f'), T('(', 'pu'), T('tree, depth'), T('=', 'pu'), T('2', 'n'), T('):', 'pu')],
        [T('    '), T('"""Trim new growth."""', 's')],
        [T('    '), T('for', 'k'), T(' b '), T('in', 'k'), T(' tree.branches'), T(':', 'pu')],
        [T('        '), T('if', 'k'), T(' b.age '), T('<', 'pu'), T(' depth'), T(':', 'pu')],
        [T('            b.'), T('trim', 'f'), T('(', 'pu'), T('0.3', 'n'), T(')', 'pu')],
      ],
      { x: 7.5, y: 8.6, cw: 0.98, pitch: 3.5 },
    ),
  ts: () =>
    page(4.5, 4.5) +
    mono(
      [
        [T('import', 'k'), T(' { '), T('Tree', 'y'), T(' } '), T('from', 'k'), T(' '), T('"./tree"', 's')],
        [],
        [T('export', 'k'), T(' '), T('function', 'k'), T(' '), T('water', 'f'), T('(t: '), T('Tree', 'y'), T(') {', 'pu')],
        [T('  '), T('const', 'k'), T(' due = t.last + '), T('DAY', 'n'), T(';', 'pu')],
        [T('  '), T('return', 'k'), T(' Date.'), T('now', 'f'), T('() > due;', 'pu')],
        [T('}', 'pu')],
      ],
      { x: 7.5, y: 8.6, cw: 0.98, pitch: 3.5 },
    ),
  json: () =>
    page(4.5, 4.5) +
    mono(
      [
        [T('{', 'pu')],
        [T('  '), T('"trees"', 'pr'), T(': [', 'pu')],
        [T('    {', 'pu')],
        [T('      '), T('"name"', 'pr'), T(': ', 'pu'), T('"juniper"', 's'), T(',', 'pu')],
        [T('      '), T('"age"', 'pr'), T(': ', 'pu'), T('12', 'n'), T(',', 'pu')],
        [T('      '), T('"height"', 'pr'), T(': ', 'pu'), T('42.5', 'n')],
        [T('    },', 'pu')],
        [T('    {', 'pu')],
      ],
      { x: 7.5, y: 8.6, cw: 0.98, pitch: 3.5 },
    ),
  html: () => {
    const c = id('dhtml');
    return [
      `<rect x="0" y="0" width="40" height="40" class="pg0"/>`,
      tile(4, 4, 3.4, 3.4, 'web-logo', 1),
      pill(22, 5, 4, 1.4, 'tm'),
      pill(27.5, 5, 4, 1.4, 'tm'),
      pill(33, 5, 4, 1.4, 'tm'),
      `<clipPath id="${c}"><rect x="4" y="10" width="40" height="15" rx="1.5"/></clipPath>`,
      `<g clip-path="url(#${c})"><rect x="4" y="10" width="40" height="15" class="sky"/><circle cx="26" cy="17" r="3" class="sun"/><ellipse cx="14" cy="28" rx="16" ry="6" class="hill2"/><ellipse cx="34" cy="29" rx="18" ry="6.5" class="hill"/></g>`,
      pill(4, 28, 21, 2.6, 'th'),
      pill(4, 32.4, 15, 1.4, 'tx'),
      pill(28, 31.6, 9, 3.4, 'web-btn'),
    ].join('');
  },
  svg: () =>
    [
      `<rect x="0" y="0" width="40" height="40" class="pg0"/>`,
      `<rect x="0" y="0" width="40" height="40" fill="url(#checker)"/>`,
      p('M10 31C9 20 16 9 31 8C32 22 24 31 10 31Z', 'leaf'),
      p('M10.5 30.5C16 24 22 17 29 10', 'vein'),
      p('M15.6 24.4L14.6 18.5M19.6 19.9L20.2 14.2M15.6 24.4L21.4 24.8M19.6 19.9L25.2 19.6', 'vein2'),
    ].join(''),
  png: () =>
    [
      `<rect x="0" y="0" width="40" height="40" class="sky"/>`,
      `<circle cx="26" cy="21" r="5" class="sun"/>`,
      p('M0 28C8 26 14 27 20 29C27 31 33 27 40 25V40H0Z', 'hill2'),
      p('M0 33C7 30 14 29 21 31C28 33 34 34 40 33V40H0Z', 'hill'),
    ].join(''),
  wav: () => {
    const env = Array.from({ length: 15 }, (_, i) => {
      const t = i / 14;
      const strike = (t0) => (t >= t0 ? Math.exp(-(t - t0) * 9) : 0);
      const v = 0.08 + 0.92 * Math.max(strike(0.02), 0.8 * strike(0.36), 0.62 * strike(0.7));
      const jitter = [1, 0.82, 0.95, 0.7, 0.88, 1, 0.76, 0.9, 0.84, 1, 0.8, 0.92, 0.75, 0.9, 0.85][i];
      return Math.max(1.6, v * jitter * 27);
    });
    return `<rect x="0" y="0" width="40" height="40" class="well"/>` + `<rect x="3" y="19.8" width="34" height="0.4" class="wv-base"/>` + env.map((h, i) => vpill(5 + i * 2.14, 20, 1.5, h, 'wv')).join('');
  },
  mp4: () =>
    [
      `<rect x="0" y="0" width="40" height="40" class="vid-bg"/>`,
      `<rect x="0" y="27" width="40" height="13" class="vid-table"/>`,
      p('M13 26H27L25.4 33.5H14.6Z', 'vid-pot'),
      p('M20 26C19 22 22 20 21 16', 'vid-trunk'),
      `<ellipse cx="15" cy="15" rx="6.5" ry="3.6" class="vid-leaf"/><ellipse cx="25" cy="12.5" rx="7" ry="3.8" class="vid-leaf2"/><ellipse cx="20" cy="9" rx="5" ry="2.8" class="vid-leaf"/>`,
      tile(3.5, 29.5, 8, 7, 'vid-chip', 2),
      poly([[6.4, 31.1], [6.4, 34.9], [9.6, 33]], 'vid-play'),
    ].join(''),
  glb: () => {
    const g = id('dglb');
    return [
      `<defs><radialGradient id="${g}" cx="0.38" cy="0.32" r="0.75"><stop offset="0" class="clay0"/><stop offset="0.55" class="clay1"/><stop offset="1" class="clay2"/></radialGradient></defs>`,
      `<rect x="0" y="0" width="40" height="40" class="studio"/>`,
      `<ellipse cx="20" cy="33.6" rx="11" ry="1.8" class="ground"/>`,
      `<path d="M12.5 26.5H27.5L26 33H14Z" fill="url(#${g})"/>`,
      `<path d="M19.5 26.5C18.5 22 21.5 20.5 20.5 16.5" class="clay-trunk"/>`,
      `<ellipse cx="14.5" cy="16.5" rx="6" ry="3.6" fill="url(#${g})"/><ellipse cx="25.5" cy="14" rx="6.5" ry="3.8" fill="url(#${g})"/><ellipse cx="20" cy="10" rx="5" ry="3" fill="url(#${g})"/>`,
    ].join('');
  },
  zip: () => {
    const rows = [
      [0, 'folder', 'bonsai-site', 2],
      [1, 'file', 'index.html', 3],
      [1, 'file', 'style.css', 2],
      [1, 'folder', 'img', 0],
      [2, 'file', 'sunrise.png', 4],
      [2, 'file', 'leaf.svg', 1],
      [1, 'file', 'README.md', 1],
    ];
    return (
      page(4.5, 4.5) +
      rows
        .map(([ind, k, name, size], i) => {
          const x = 8 + ind * 3.2, y = 8.2 + i * 3.9;
          return tile(x, y - 0.4, 2.4, 2.4, k === 'folder' ? 'zf' : 'zfi', 0.7) + pill(x + 3.4, y, name.length * 0.82, 1.5, k === 'folder' ? 'th' : 'tx') + (size ? pill(37, y, size * 1.1, 1.5, 'tm') : '');
        })
        .join('')
    );
  },
  bin: () => {
    const out = [`<rect x="0" y="0" width="40" height="40" class="pg0"/>`];
    for (let r = 0; r < 8; r++) {
      const y = 5 + r * 4;
      out.push(pill(3.5, y, 5.2, 1.5, 'tm'));
      for (let b = 0; b < 8; b++) out.push(pill(11 + b * 3.6 + (b > 3 ? 1.4 : 0), y, 2.3, 1.5, 'tx'));
    }
    return out.join('');
  },
};

export const DD = {
  slug: 'd-peek',
  letter: 'D',
  title: 'Peek',
  sub: 'The tile is a crop of the file itself: the first lines of text as word-shaped pills, code in Bobble’s syntax colours, a sheet’s own grid, a picture’s thumbnail, a sound’s envelope.',
  why: [
    'Bobble runs on this Mac and the file is right there, so the card can show the thing itself instead of a symbol for its type. Two text files no longer look the same: you see a list, a letter or a log before you open it.',
    'Colour appears only where the file has it: code in the app’s own syntax theme, a picture’s own pixels. That is the review’s one allowed use of colour (“this is the content”), so a card of plain text stays ink at rest.',
    'In the app it is cheap and local: read the first 2 KB for text, code, CSV and JSON. macOS Quick Look thumbnails (Electron’s nativeImage.createThumbnailFromPath) cover PDF, Office files, images and video. The kind still shows in “Text · TXT”.',
  ],
  css: `
  .fd { position: relative; display: block; width: 40px; height: 40px; border-radius: 10px; overflow: hidden; background: var(--well); }
  .fd::after { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 0.5px var(--edge-strong); pointer-events: none; }
  .fd svg { display: block; }
  .fd .pg { fill: var(--paper); stroke: var(--edge); stroke-width: 0.5; }
  .fd .pg0 { fill: var(--paper); }
  .fd .well { fill: var(--well); }
  .t-light .fd .pgw { filter: drop-shadow(0 0.4px 0.6px rgba(0,0,0,0.12)); }
  .t-dark .fd .pgw { filter: drop-shadow(0 0.4px 0.6px rgba(0,0,0,0.6)); }
  .fd .tx { fill: color-mix(in srgb, var(--ink) 40%, transparent); }
  .fd .th { fill: color-mix(in srgb, var(--ink) 80%, transparent); }
  .fd .tm { fill: color-mix(in srgb, var(--ink) 22%, transparent); }
  .fd .pl { fill: var(--syn-plain); opacity: 0.55; }
  .fd .k { fill: var(--syn-keyword); } .fd .s { fill: var(--syn-string); } .fd .n { fill: var(--syn-number); }
  .fd .f { fill: var(--syn-function); } .fd .y { fill: var(--syn-type); } .fd .pr { fill: var(--syn-property); } .fd .pu { fill: var(--syn-punct); }
  .fd .xl-head { fill: color-mix(in srgb, var(--ink) 8%, transparent); }
  .fd .xl-line { fill: color-mix(in srgb, var(--ink) 20%, transparent); }
  .fd .xl-num { fill: color-mix(in srgb, var(--ink) 48%, transparent); }
  .fd .zf { fill: color-mix(in srgb, var(--ink) 45%, transparent); } .fd .zfi { fill: color-mix(in srgb, var(--ink) 18%, transparent); }
  .fd .wv { fill: color-mix(in srgb, var(--ink) 66%, transparent); } .fd .wv-base { fill: color-mix(in srgb, var(--ink) 12%, transparent); }
  /* Content colours: the file's own, the same in both themes. */
  .fd .sky { fill: url(#sky); } .fd .sun { fill: #fbe7a8; } .fd .hill { fill: #3f6049; } .fd .hill2 { fill: #66876a; }
  .fd .pdf-sky { fill: #cfe0d2; } .fd .pdf-hill { fill: #4f7a5a; } .fd .pdf-hill2 { fill: #87a98c; }
  .fd .pdf-title { fill: #1f3326; } .fd .pdf-title2 { fill: #1f3326; opacity: 0.55; }
  .fd .ppt-bg { fill: #f3eee4; stroke: rgba(0,0,0,0.08); stroke-width: 0.4; } .fd .ppt-pic { fill: #cfe0d2; } .fd .ppt-hill { fill: #4f7a5a; } .fd .ppt-sun { fill: #f2d27e; }
  .fd .ppt-t { fill: #23372a; } .fd .ppt-s { fill: #23372a; opacity: 0.45; }
  .fd .web-logo { fill: #2f5a40; } .fd .web-btn { fill: #2f5a40; }
  .fd .leaf { fill: #6e9f5a; } .fd .vein { fill: none; stroke: #e8f2dc; stroke-width: 0.9; stroke-linecap: round; } .fd .vein2 { fill: none; stroke: #e8f2dc; stroke-width: 0.6; stroke-linecap: round; opacity: 0.8; }
  .fd .vid-bg { fill: url(#vidbg); } .fd .vid-table { fill: #b59c80; } .fd .vid-pot { fill: #8a5d42; } .fd .vid-trunk { fill: none; stroke: #5d4434; stroke-width: 1.6; stroke-linecap: round; }
  .fd .vid-leaf { fill: #5d7f4c; } .fd .vid-leaf2 { fill: #4c6d3e; } .fd .vid-chip { fill: rgba(20,20,22,0.62); } .fd .vid-play { fill: #fff; stroke: #fff; stroke-width: 0.7; stroke-linejoin: round; }
  .t-light .fd .studio { fill: url(#studioL); } .t-dark .fd .studio { fill: url(#studioD); }
  .fd .ground { fill: rgba(0,0,0,0.16); } .fd .clay-trunk { fill: none; stroke: #8b8b92; stroke-width: 1.8; stroke-linecap: round; }
  .fd .clay0 { stop-color: #f6f6f8; } .fd .clay1 { stop-color: #c4c4ca; } .fd .clay2 { stop-color: #8a8a92; }
  `,
  defs: `<svg width="0" height="0" style="position:absolute"><defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5c48f"/><stop offset="1" stop-color="#cf9bb8"/></linearGradient>
    <linearGradient id="vidbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e3dccd"/><stop offset="1" stop-color="#c3b9a6"/></linearGradient>
    <linearGradient id="studioL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ececef"/><stop offset="1" stop-color="#d2d2d7"/></linearGradient>
    <linearGradient id="studioD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3a3f"/><stop offset="1" stop-color="#26262a"/></linearGradient>
    <pattern id="checker" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="rgba(128,128,128,0.10)"/><rect x="2" y="2" width="2" height="2" fill="rgba(128,128,128,0.10)"/></pattern>
  </defs></svg>`,
  tile(t, size = 40) {
    const r = size >= 32 ? 10 : 5; // radius-md on the card, radius-xs in lists
    return `<span class="fd" style="width:${size}px;height:${size}px;border-radius:${r}px"><svg width="${size}" height="${size}" viewBox="0 0 40 40">${D[t.id]()}</svg></span>`;
  },
};
