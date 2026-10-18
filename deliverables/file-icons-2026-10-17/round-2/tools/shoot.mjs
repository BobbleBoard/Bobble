// Round 2: photograph every sheet headless (light + dark), the overview, the C zoom strip,
// and MEASURE C: label, mark, fold and sheet for every tile → checks.txt. Also writes
// a-metrics.txt (A's per-glyph centring/scale and the A3/A4 contrast table).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SHELL, chromium } from './r2lib.mjs';
import { SIZES } from './family-c2.mjs';

const OUT = path.resolve(import.meta.dirname, '..');
const SLUGS = ['a1-pure-ink', 'a2-tinted-well', 'a3-hue-glyph', 'a4-accent-stroke', 'c2-sheet-label'];
const browser = await chromium.launch({ executablePath: SHELL, headless: true });
const page = await browser.newPage({ viewport: { width: 1320, height: 1000 }, deviceScaleFactor: 2 });
const ready = async (url) => {
  await page.goto(url);
  await page.waitForFunction(() => document.documentElement.dataset.fitted === '1');
};

for (const slug of SLUGS) {
  await ready(`file://${OUT}/${slug}.html`);
  for (const theme of ['light', 'dark']) await page.locator(`#${theme}`).screenshot({ path: path.join(OUT, `${slug}-${theme}.png`) });
  console.log('shot', slug);
}

// ── C measurements ──
await ready(`file://${OUT}/c2-sheet-label.html`);
const rows = await page.evaluate((SIZES) => {
  const out = [];
  const dist = (a, b) => {
    const dx = Math.max(b.l - a.r, a.l - b.r), dy = Math.max(b.t - a.b, a.t - b.b);
    return dx < 0 && dy < 0 ? Math.max(dx, dy) : Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  };
  const ptRect = (p, r) => Math.hypot(Math.max(r.l - p.x, 0, p.x - r.r), Math.max(r.t - p.y, 0, p.y - r.b));
  const inside = (p, poly) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  };
  const map = (el, x, y) => { const m = el.getCTM(); return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }; };
  const boxOf = (el, grow) => {
    const b = el.getBBox();
    const p = [map(el, b.x, b.y), map(el, b.x + b.width, b.y + b.height)];
    return { l: Math.min(p[0].x, p[1].x) - grow, t: Math.min(p[0].y, p[1].y) - grow, r: Math.max(p[0].x, p[1].x) + grow, b: Math.max(p[0].y, p[1].y) + grow };
  };
  for (const tile of document.querySelectorAll('#light .c2:not(.c2-study), #dark .c2:not(.c2-study)')) {
    const size = +tile.dataset.size, cfg = SIZES[size], half = cfg.sw / 2;
    const outline = tile.querySelector('.outline');
    const L = outline.getTotalLength();
    const poly = [];
    for (let t = 0; t <= L; t += 0.04) { const q = outline.getPointAtLength(t); poly.push(map(outline, q.x, q.y)); }
    const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
    const sheet = { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) };
    const flap = boxOf(tile.querySelector('.fold'), 0);
    const fold = { l: flap.l - half, t: sheet.t - half, r: sheet.r + half, b: flap.b + half };
    const markPath = tile.querySelector('.mark path');
    const mark = markPath ? boxOf(markPath, 0.5) : null;
    const tr = tile.getBoundingClientRect();
    const labEl = tile.querySelector('.c2-lab');
    let lab = null;
    if (labEl) { const r = labEl.getBoundingClientRect(); lab = { l: r.left - tr.left, t: r.top - tr.top, r: r.right - tr.left, b: r.bottom - tr.top }; }
    const edge = (r) => Math.min(...poly.map((p) => ptRect(p, r))) - half;
    // A pill (border-radius = height / 2) is a stadium: its centre segment, grown by R.
    const stad = (r) => { const R = (r.b - r.t) / 2; return { y: (r.t + r.b) / 2, x0: r.l + R, x1: r.r - R, R }; };
    const stadPt = (s, p) => Math.hypot(Math.max(s.x0 - p.x, 0, p.x - s.x1), p.y - s.y) - s.R;
    const stadRect = (s, r) => Math.hypot(Math.max(r.l - s.x1, s.x0 - r.r, 0), Math.max(r.t - s.y, s.y - r.b, 0)) - s.R;
    const stadEdge = (s) => Math.min(...poly.map((p) => stadPt(s, p))) - half;
    const corners = (r) => [{ x: r.l, y: r.t }, { x: r.r, y: r.t }, { x: r.l, y: r.b }, { x: r.r, y: r.b }];
    const row = { panel: tile.closest('section').id, id: tile.dataset.id, size, label: tile.dataset.label || '-', gap: cfg.gap, P: cfg.P };
    if (lab) {
      const midY = (lab.t + lab.b) / 2, midX = (lab.l + lab.r) / 2;
      const leftX = Math.max(...poly.filter((p) => Math.abs(p.y - midY) < 0.3 && p.x < lab.l).map((p) => p.x));
      const rightX = Math.min(...poly.filter((p) => Math.abs(p.y - midY) < 0.3 && p.x > lab.r).map((p) => p.x));
      const botY = Math.min(...poly.filter((p) => Math.abs(p.x - midX) < 0.3 && p.y > lab.b).map((p) => p.y));
      Object.assign(row, {
        font: labEl.dataset.font, labW: lab.r - lab.l,
        labFold: stadRect(stad(lab), fold), labEdge: stadEdge(stad(lab)), labIn: [{ x: midX, y: midY }, { x: stad(lab).x0, y: midY }, { x: stad(lab).x1, y: midY }].every((c) => inside(c, poly)) && stadEdge(stad(lab)) > 0,
        padL: lab.l - (leftX + half), padR: rightX - half - lab.r,
      });
      if (mark) row.labMark = stadRect(stad(lab), mark);
    }
    if (mark) {
      const mx = (mark.l + mark.r) / 2;
      const below = poly.filter((p) => Math.abs(p.x - mx) < 0.3 && p.y > mark.b).map((p) => p.y);
      Object.assign(row, { markFold: dist(mark, fold), markEdge: edge(mark), markIn: corners(mark).every((c) => inside(c, poly)), markBot: Math.min(...below) - half - mark.b });
    }
    out.push(row);
  }
  return out;
}, SIZES);

const f = (v) => (v === undefined ? '   -  ' : typeof v === 'boolean' ? (v ? ' yes ' : '  NO ') : v.toFixed(2).padStart(6));
let failures = 0;
const lines = [];
lines.push('C (round 2) — measured headless in Chromium from the rendered tiles: the sheet outline sampled every 0.04 grid units,');
lines.push('the fold as the box from the fold line to the sheet\'s top-right corner, the mark\'s ink box (+0.5px stroke), the label as its');
lines.push('rendered pill (a stadium: its box with fully rounded ends). Distances in px; "edge" = nearest distance to the outline minus half');
lines.push('its stroke. padL/padR/padB = straight-line gap from the label to the outline\'s inner edge. A row passes when every gap');
lines.push('is >= the minimum gap (2px at 40, 1px at 20 and 16), label and mark lie wholly inside the sheet, and the label is centred');
lines.push('(|padL - padR| <= 0.5). One padding value P (2.5px at 40, 1px at 20 and 16) sets every gap: at 40 the chain runs');
lines.push('fold -> label -> mark -> bottom edge (lab-fold, lab-mark, mark-bot) and P to the sides; at 20 and 16 the mark sits alone below');
lines.push('the fold. A gap above P is the mark drawing\'s own margin inside its box (at most ~0.6px). mark-bot is measured straight down.');
lines.push('font = the label size the fit rule settled on (6.5px unless a label would come within P of the edge).');
lines.push('');
const head = ['panel', 'type', 'size', 'label', 'font', 'lab-fold', 'lab-mark', 'lab-edge', 'mark-fold', 'mark-edge', 'mark-bot', 'padL', 'padR', 'inside', 'result'];
lines.push(head.map((h, i) => (i < 4 ? h.padEnd(i === 0 ? 6 : 6) : h.padStart(i === 14 ? 7 : 9))).join(' '));
for (const r of rows) {
  const gaps = [r.labFold, r.labMark, r.labEdge, r.markFold, r.markEdge].filter((v) => v !== undefined);
  const ok = gaps.every((g) => g >= r.gap - 1e-6) && r.labIn !== false && r.markIn !== false && (r.padL === undefined || Math.abs(r.padL - r.padR) <= 0.5);
  if (!ok) failures++;
  const insideOk = r.labIn !== false && r.markIn !== false;
  lines.push([r.panel.padEnd(6), r.id.padEnd(6), String(r.size).padEnd(6), r.label.padEnd(6), (r.font ?? '-').toString().padStart(9), ...[r.labFold, r.labMark, r.labEdge, r.markFold, r.markEdge, r.markBot, r.padL, r.padR].map((v) => f(v).padStart(9)), (insideOk ? 'yes' : 'NO').padStart(9), (ok ? 'PASS' : 'FAIL').padStart(7)].join(' '));
}
lines.push('');
lines.push(`${rows.length} tiles measured (17 card types x 2 themes at 40, 18 types x 2 themes at 20, 8 tree rows x 2 themes at 16, 15 label-fit stress tiles x 2 themes at 40): ${rows.length - failures} PASS, ${failures} FAIL.`);
writeFileSync(path.join(OUT, 'checks.txt'), lines.join('\n') + '\n');
console.log(`checks: ${rows.length - failures}/${rows.length} pass`);

// ── overview ──
await page.setViewportSize({ width: 1500, height: 1000 });
await ready(`file://${OUT}/overview.html`);
await page.locator('.ov').screenshot({ path: path.join(OUT, 'overview.png') });
console.log('shot overview');

// ── zoom: 2x device pixels, enlarged 2x with no smoothing = 4x the CSS size ──
await ready(`file://${OUT}/tools/zoom.html`);
const z2 = path.join(OUT, 'tools', '_zoom-2x.png');
await page.locator('#zoom').screenshot({ path: z2 });
execFileSync('magick', [z2, '-filter', 'point', '-resize', '200%', path.join(OUT, 'c2-zoom-4x.png')]);
console.log('shot zoom');
await browser.close();
if (failures) process.exitCode = 1;
