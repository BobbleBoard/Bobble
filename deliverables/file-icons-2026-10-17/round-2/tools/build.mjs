// Round 2: build the sheets (A1–A4, C), overview.html and the C zoom page.
//   node deliverables/file-icons-2026-10-17/round-2/tools/build.mjs
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { C as C_R1 } from '../../tools/family-c.mjs';
import { C2, FIT_SCRIPT, MARKS, geom, sheetTile } from './family-c2.mjs';
import { BASE_CSS, CARD_TYPES, TYPES, byId, card, currentGlyph, currentTile, kindLine } from './r2lib.mjs';
import { A_VARIANTS } from './variants-a.mjs';

const OUT = path.resolve(import.meta.dirname, '..');
export const FAMILIES = [...A_VARIANTS, C2];
const CSS = BASE_CSS + C_R1.css + FAMILIES.map((f) => f.css).join('\n') + `
.why { margin: 0; padding: 0 0 0 16px; font-size: 13px; line-height: 19px; color: var(--ink-2); }
.why li + li { margin-top: 6px; }
.note { font-size: 12px; line-height: 17px; color: var(--ink-3); margin: 8px 2px 0; }
.study { padding: 12px; border-radius: 14px; background: var(--bg-raised); border: 1px solid var(--edge-subtle); }
.study .srow { display: grid; grid-template-columns: 150px repeat(8, 1fr); align-items: center; height: 34px; }
.study .srow + .srow { border-top: 1px solid var(--edge-subtle); }
.study .srow > b { font-size: 12px; font-weight: 500; color: var(--ink-2); }
.study .srow.chosen > b { color: var(--ink); font-weight: 650; }
.study .srow > span { display: grid; place-items: center; }
.study .shead { font-size: 10px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--ink-3); height: 22px; }
.stress { display: flex; flex-wrap: wrap; gap: 14px; padding: 14px; border-radius: 14px; background: var(--bg-raised); border: 1px solid var(--edge-subtle); }
.stress .cell { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 10px; color: var(--ink-3); }
.letter1 { position: absolute; inset: 0; display: grid; place-items: center; padding-top: 5px; font: 700 8px/1 ui-rounded, -apple-system, sans-serif; color: var(--ink); }
.short2 { position: absolute; left: 50%; top: 11px; transform: translateX(-50%); height: 5px; line-height: 5px; padding: 0 1px; border-radius: 2.5px; background: var(--k); color: var(--on-hue); font: 700 4.5px/5px ui-rounded, -apple-system, sans-serif; }
`;

const HUE_LEGEND = `<div class="legend"><span><i style="background:var(--teal)"></i>Words and numbers</span><span><i style="background:var(--sun)"></i>Pictures and pages</span><span><i style="background:var(--pink)"></i>Things that move</span><span><i style="background:var(--ink-3)"></i>Archive, unknown</span></div>`;
const TREE = ['html', 'md', 'xlsx', 'py', 'png', 'wav', 'glb', 'json'];
const STUDY_TYPES = ['txt', 'md', 'docx', 'xlsx', 'csv', 'py', 'ts', 'json'].map((id) => byId[id]);
const STRESS = ['md', 'py', 'txt', 'json', 'xlsx', 'pptx', 'html', 'docx', 'jpeg', 'webp', 'heic', 'gltf', 'yaml', 'mmmm', 'wwww'];

function cStudy() {
  const row = (name, fn, chosen = false) => `<div class="srow${chosen ? ' chosen' : ''}"><b>${name}</b>${STUDY_TYPES.map((t) => `<span>${fn(t)}</span>`).join('')}</div>`;
  const sheet20 = (t, inner, cls = '') => {
    const blank = { ...t, id: 'bin' }; // the bare sheet
    return `<span style="position:relative;display:block;width:20px;height:20px">${sheetTile(blank, 20, { extraClass: `c2-study ${cls}` })}${inner}</span>`;
  };
  return `<div class="study"><div class="srow shead"><b></b>${STUDY_TYPES.map((t) => `<span>${t.id}</span>`).join('')}</div>
  ${row('Round 1: hue strip', (t) => C_R1.tile(t, 20))}
  ${row('One letter', (t) => sheet20(t, `<span class="letter1">${t.id[0].toUpperCase()}</span>`))}
  ${row('Short label (2 letters)', (t) => sheet20(t, `<span class="short2 k-${t.hue}">${t.id.slice(0, 2).toUpperCase()}</span>`))}
  ${row('Mark in the hue', (t) => sheetTile(t, 20, { markClass: 'hue', extraClass: 'c2-study' }))}
  ${row('Mark in ink (chosen)', (t) => sheetTile(t, 20, { extraClass: 'c2-study' }), true)}
  </div>
  <p class="note">One letter collides (TXT and TS are both T) and asks the reader to decode a letter (C for CSV, J for JSON). Two-letter labels at 20px are 4.5px type, which cannot be read. The mark alone gives eight different shapes. It is drawn in ink so that in a list it sits with the other ink icons, and the 40px label stays the one place the type key appears. The hue version (above) works too if colour in lists is wanted.</p>`;
}

function cStress() {
  const AS = { jpeg: 'png', webp: 'png', heic: 'png', gltf: 'glb', yaml: 'json', mmmm: 'txt', wwww: 'txt' };
  return `<div class="stress">${STRESS.map((ext) => {
    const t = byId[ext] ?? byId[AS[ext]];
    return `<div class="cell">${sheetTile(t, 40, { label: ext.toUpperCase(), extraClass: 'stress-tile' })}<span>${ext.toUpperCase()}</span></div>`;
  }).join('')}</div><p class="note">The label sizes itself to the page. It is set at 6.5px and steps down by 0.25px only if it would come within 2.5px of the edge. Below 5.5px it tightens the tracking first. Real extensions land between 5.5 and 6.5px; MMMM and WWWW, the worst cases four letters can be, land at 5.25 and 4.5px. checks.txt lists every size.</p>`;
}

function panel(f, theme) {
  const label = theme === 'light' ? 'Light' : 'Dark';
  const cards = CARD_TYPES.map((t) => card(t, f.tile(t, 40))).join('');
  const row20 = TYPES.map((t) => `<div class="cell"><span class="slot20">${f.tile(t, 20)}</span><b>${t.id}</b></div>`).join('');
  const tree = TREE.map((id) => `<div class="r"><span style="display:grid;place-items:center;width:16px;height:16px">${f.tile(byId[id], 16)}</span>${byId[id].name}</div>`).join('');
  const cur40 = CARD_TYPES.map((t) => currentTile(t.id, t.family, 40)).join('');
  const cur20 = TYPES.map((t) => `<div class="cell"><span class="slot20">${currentGlyph(t.id, 20)}</span><b>${t.id}</b></div>`).join('');
  const isC = f === C2;
  return `<section class="panel t-${theme}" id="${theme}">
  <div class="eyebrow" style="margin-top:0">Round 2 · ${f.letter} · ${label}</div>
  <h2>${f.title}</h2>
  <p class="sub">${f.sub}</p>
  ${isC ? HUE_LEGEND : `<div class="legend"><span>${f.legend}</span></div>`}
  <div class="eyebrow">Why it fits Bobble</div>
  <ul class="why">${f.why.map((w) => `<li>${w}</li>`).join('')}</ul>
  <div class="eyebrow">On the card · 40px</div>
  <div class="thread">${cards}</div>
  <div class="eyebrow">In lists · 20px</div>
  <div class="row20">${row20}</div>
  <div class="eyebrow">In the canvas file tree · 16px</div>
  <div class="tree">${tree}</div>
  ${isC ? `<div class="eyebrow">Small sizes: what was tried, at 20px</div>${cStudy()}<div class="eyebrow">Label fit: the widest extensions, at 40px</div>${cStress()}` : ''}
  <div class="eyebrow">Today, for comparison</div>
  ${card(byId.txt, currentTile('txt', 'text', 40))}
  <div class="cur-row" style="margin-top:12px">${cur40}</div>
  <div class="row20" style="margin-top:12px">${cur20}</div>
</section>`;
}

const page = (title, body, extraCss = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${CSS}${extraCss}</style></head><body>${body}${FIT_SCRIPT}</body></html>`;

for (const f of FAMILIES) {
  writeFileSync(path.join(OUT, `${f.slug}.html`), page(`File icons ${f.letter}`, `<div class="sheet" style="display:flex;gap:24px;align-items:flex-start">${panel(f, 'light')}${panel(f, 'dark')}</div>`));
}

// ── Overview ──
const OV = ['txt', 'md', 'pdf', 'xlsx', 'py', 'json', 'png'].map((id) => byId[id]);
const COLS = [
  { letter: '', title: 'Today', tile: (t, s) => (s >= 32 ? currentTile(t.id, t.family, 40) : currentGlyph(t.id, s)) },
  ...FAMILIES.map((f) => ({ letter: f.letter, title: f.title, tile: (t, s) => f.tile(t, s) })),
];
const OV_CSS = `
body { background: #e4e4e8; }
.ov { padding: 32px; width: max-content; }
.ov h1 { margin: 0; font-family: "Fraunces", Georgia, serif; font-variation-settings: "SOFT" 100, "WONK" 0; font-weight: 440; font-size: 34px; line-height: 38px; letter-spacing: -0.015em; color: #1d1d1f; }
.ov > p { margin: 8px 0 20px; font-size: 14px; line-height: 20px; color: #55555a; max-width: 1300px; }
.ovp { padding: 22px 22px 24px; border-radius: 18px; }
.ovp + .ovp { margin-top: 18px; }
.ovlabel { font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-3); margin-bottom: 12px; }
.ovgrid { display: grid; grid-template-columns: repeat(6, 222px); gap: 14px; }
.colh { display: flex; align-items: baseline; gap: 8px; margin-bottom: 10px; font-family: "Fraunces", Georgia, serif; font-variation-settings: "SOFT" 100, "WONK" 0; font-weight: 460; font-size: 20px; line-height: 24px; color: var(--ink); white-space: nowrap; }
.colh b { font-family: -apple-system, sans-serif; font-weight: 600; font-size: 12px; color: var(--ink-3); letter-spacing: 0.04em; }
.mini { display: flex; align-items: center; gap: 12px; padding: 9px 10px; border: 1px solid var(--edge-subtle); border-radius: 14px; background: var(--bg-raised); }
.mini + .mini { margin-top: 6px; }
.mini .slot { width: 40px; height: 40px; display: grid; place-items: center; flex: 0 0 auto; position: relative; }
.mini .name { font-size: 14px; font-weight: 550; line-height: 1.25; color: var(--ink); }
.mini .meta { font-size: 12px; line-height: 1.3; color: var(--ink-2); }
.r20 { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; padding: 10px 12px; border: 1px solid var(--edge-subtle); border-radius: 14px; background: var(--bg-raised); }
.r20 .slot20 { width: 20px; height: 20px; display: grid; place-items: center; }
`;
const ovPanel = (theme) => `<section class="ovp t-${theme}"><div class="ovlabel">${theme === 'light' ? 'Light' : 'Dark'}</div><div class="ovgrid">${COLS.map(
  (c) => `<div class="col"><div class="colh">${c.letter ? `<b>${c.letter}</b>` : ''}${c.title}</div>${OV.map((t) => `<div class="mini"><span class="slot">${c.tile(t, 40)}</span><span><div class="name">${t.name}</div><div class="meta">${kindLine(t)}</div></span></div>`).join('')}<div class="r20">${OV.map((t) => `<span class="slot20">${c.tile(t, 20)}</span>`).join('')}</div></div>`,
).join('')}</div></section>`;
writeFileSync(
  path.join(OUT, 'overview.html'),
  page(
    'File icons round 2',
    `<div class="ov"><h1>File icons, round 2: A and C</h1><p>The same seven files on the chat’s file card, light and dark, with the 20px list size under each column. A no longer has the corner key square. A1 is pure ink, A2 tints the well, A3 draws the glyph in the hue, and A4 colours one part of the glyph. All four use re-centred, weight-balanced glyphs. C now uses today’s page exactly, with an ink mark of the content and the extension on a hue pill; below 32px the mark alone identifies the kind.</p>${ovPanel('light')}${ovPanel('dark')}</div>`,
    OV_CSS,
  ),
);

// ── C zoom page: tricky types at 40 and 20px, both themes (shot at 2x, enlarged 2x with no smoothing = 4x) ──
const ZOOM = ['json', 'xlsx', 'pptx', 'html'].map((id) => byId[id]);
const zoomBlock = (theme) => `<div class="t-${theme}" style="display:flex;gap:14px;align-items:center;padding:12px 14px;background:var(--bg-raised)">${ZOOM.map((t) => `<div style="display:flex;gap:10px;align-items:center">${C2.tile(t, 40)}${C2.tile(t, 20)}</div>`).join('<span style="width:6px"></span>')}</div>`;
writeFileSync(path.join(OUT, 'tools', 'zoom.html'), page('C zoom', `<div id="zoom" style="display:inline-block">${zoomBlock('light')}${zoomBlock('dark')}</div>`, 'body { background: #fff; margin: 0; }'));

console.log('built', FAMILIES.map((f) => f.slug).join(', '), '+ overview + zoom; C zone at 40:', JSON.stringify(geom(40).zone), 'label:', JSON.stringify(geom(40).label));
void MARKS;
