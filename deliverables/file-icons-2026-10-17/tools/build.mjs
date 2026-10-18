// Build the candidate sheets: one HTML per family (light + dark panels) and overview.html.
//   node deliverables/file-icons-2026-10-17/tools/build.mjs
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { currentGlyph, currentTile } from './current.mjs';
import { A } from './family-a.mjs';
import { B } from './family-b.mjs';
import { C } from './family-c.mjs';
import { DD } from './family-d.mjs';
import { BASE_CSS, CARD_TYPES, TYPES, byId, card, kindLine } from './lib.mjs';

const OUT = path.resolve(import.meta.dirname, '..');
export const FAMILIES = [A, B, C, DD];
const ALL_CSS = BASE_CSS + FAMILIES.map((f) => f.css).join('\n');
const DEFS = DD.defs;

const HUE_LEGEND = `<div class="legend"><span><i style="background:var(--teal)"></i>Words and numbers</span><span><i style="background:var(--sun)"></i>Pictures and pages</span><span><i style="background:var(--pink)"></i>Things that move</span><span><i style="background:var(--ink-3)"></i>Archive, unknown</span></div>`;
const D_LEGEND = `<div class="legend"><span>No type colour. Colour only where the file has it: code in the syntax theme, a picture’s pixels.</span></div>`;

const TREE = ['html', 'md', 'xlsx', 'py', 'png', 'wav', 'glb', 'json'];

function panel(f, theme) {
  const label = theme === 'light' ? 'Light' : 'Dark';
  const cards = CARD_TYPES.map((t) => card(t, f.tile(t, 40))).join('');
  const row20 = TYPES.map((t) => `<div class="cell"><span class="slot20">${f.tile(t, 20)}</span><b>${t.id}</b></div>`).join('');
  const tree = TREE.map((id) => {
    const t = byId[id];
    return `<div class="r"><span style="display:grid;place-items:center;width:16px;height:16px">${f.tile(t, 16)}</span>${t.name}</div>`;
  }).join('');
  const cur40 = CARD_TYPES.map((t) => currentTile(t.id, t.family, 40)).join('');
  const cur20 = TYPES.map((t) => `<div class="cell"><span class="slot20">${currentGlyph(t.id, 20)}</span><b>${t.id}</b></div>`).join('');
  return `<section class="panel t-${theme}" id="${theme}">
  <div class="eyebrow" style="margin-top:0">Candidate ${f.letter} · ${label}</div>
  <h2>${f.title}</h2>
  <p class="sub">${f.sub}</p>
  ${f === DD ? D_LEGEND : HUE_LEGEND}
  <div class="eyebrow">Why it fits Bobble</div>
  <ul class="why">${f.why.map((w) => `<li>${w}</li>`).join('')}</ul>
  <div class="eyebrow">On the card · 40px</div>
  <div class="thread">${cards}</div>
  <div class="eyebrow">In lists · 20px</div>
  <div class="row20">${row20}</div>
  <div class="eyebrow">In the canvas file tree · 16px</div>
  <div class="tree">${tree}</div>
  <div class="eyebrow">Today, for comparison</div>
  ${card(byId.txt, currentTile('txt', 'text', 40))}
  <div class="cur-row" style="margin-top:12px">${cur40}</div>
  <div class="row20" style="margin-top:12px">${cur20}</div>
</section>`;
}

const PAGE_CSS = `
.why { margin: 0; padding: 0 0 0 16px; font-size: 13px; line-height: 19px; color: var(--ink-2); }
.why li + li { margin-top: 6px; }
`;

function sheet(f) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>File icons ${f.letter}</title><style>${ALL_CSS}${PAGE_CSS}</style></head>
<body><div class="sheet" style="display:flex;gap:24px;align-items:flex-start">${panel(f, 'light')}${panel(f, 'dark')}</div>${DEFS}</body></html>`;
}

for (const f of FAMILIES) {
  writeFileSync(path.join(OUT, `family-${f.slug}.html`), sheet(f));
}

// ── Overview: the same five files across today + the four families, both themes ──
const OV = ['txt', 'pdf', 'xlsx', 'py', 'png'].map((id) => byId[id]);
const COLS = [
  { letter: '', title: 'Today', tile: (t, s) => (s >= 32 ? currentTile(t.id, t.family, 40) : currentGlyph(t.id, s)) },
  ...FAMILIES.map((f) => ({ letter: f.letter, title: f.title, tile: (t, s) => f.tile(t, s) })),
];
const OV_CSS = `
.ov { padding: 32px; width: max-content; }
.ov h1 { margin: 0; font-family: "Fraunces", Georgia, serif; font-variation-settings: "SOFT" 100, "WONK" 0; font-weight: 440; font-size: 34px; line-height: 38px; letter-spacing: -0.015em; color: #1d1d1f; }
.ov > p { margin: 8px 0 20px; font-size: 14px; color: #55555a; max-width: 1180px; }
.ovp { padding: 22px 22px 24px; border-radius: 18px; }
.ovp + .ovp { margin-top: 18px; }
.ovlabel { font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-3); margin-bottom: 12px; }
.ovgrid { display: grid; grid-template-columns: repeat(5, 236px); gap: 16px; }
.colh { display: flex; align-items: baseline; gap: 8px; margin-bottom: 10px; font-family: "Fraunces", Georgia, serif; font-variation-settings: "SOFT" 100, "WONK" 0; font-weight: 460; font-size: 20px; line-height: 24px; color: var(--ink); }
.colh b { font-family: -apple-system, sans-serif; font-weight: 600; font-size: 12px; color: var(--ink-3); letter-spacing: 0.04em; }
.mini { display: flex; align-items: center; gap: 12px; padding: 9px 10px; border: 1px solid var(--edge-subtle); border-radius: 14px; background: var(--bg-raised); }
.mini + .mini { margin-top: 6px; }
.mini .slot { width: 40px; height: 40px; display: grid; place-items: center; flex: 0 0 auto; position: relative; }
.mini .name { font-size: 14px; font-weight: 550; line-height: 1.25; color: var(--ink); }
.mini .meta { font-size: 12px; line-height: 1.3; color: var(--ink-2); }
.r20 { display: flex; gap: 14px; align-items: center; margin-top: 10px; padding: 10px 12px; border: 1px solid var(--edge-subtle); border-radius: 14px; background: var(--bg-raised); }
.r20 .slot20 { width: 20px; height: 20px; }
`;
const ovPanel = (theme) => `<section class="ovp t-${theme}"><div class="ovlabel">${theme === 'light' ? 'Light' : 'Dark'}</div><div class="ovgrid">${COLS.map(
  (c) =>
    `<div class="col"><div class="colh">${c.letter ? `<b>${c.letter}</b>` : ''}${c.title}</div>${OV.map(
      (t) => `<div class="mini"><span class="slot">${c.tile(t, 40)}</span><span><div class="name">${t.name}</div><div class="meta">${kindLine(t)}</div></span></div>`,
    ).join('')}<div class="r20">${OV.map((t) => `<span class="slot20" style="display:grid;place-items:center">${c.tile(t, 20)}</span>`).join('')}</div></div>`,
).join('')}</div></section>`;
writeFileSync(
  path.join(OUT, 'overview.html'),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>File icon candidates</title><style>${ALL_CSS}${OV_CSS} body { background: #e4e4e8; }</style></head>
<body><div class="ov"><h1>File icons: four candidates</h1><p>The same five files on the chat’s file card, today and in each candidate, light and dark. A: ink glyph and one key tile. B: tiny pictures built from the mark’s tiles. C: paper sheet with the extension on a label. D: a peek at the file itself. The row under each column is the 20px list size.</p>${ovPanel('light')}${ovPanel('dark')}</div>${DEFS}</body></html>`,
);
console.log('built', FAMILIES.map((f) => f.slug).join(', '), '+ overview');
