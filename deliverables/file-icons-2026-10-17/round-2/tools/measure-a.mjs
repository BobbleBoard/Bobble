// Measure every A glyph headless: geometric bbox (24-grid) and total stroke length, so the
// build can centre each glyph optically and even out size and weight. Writes a-metrics.json.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { SHELL, chromium } from './r2lib.mjs';
import { GLYPH } from './glyphs-a.mjs';

const html = `<!doctype html><body>${Object.entries(GLYPH)
  .map(([id, g]) => `<svg id="g-${id}" width="240" height="240" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.5"><g>${g.parts.filter((_, i) => !(g.accentOnly ?? []).includes(i)).join('')}</g></svg>`)
  .join('')}</body>`;
const b = await chromium.launch({ executablePath: SHELL });
const p = await b.newPage();
await p.setContent(html);
const m = await p.evaluate(() =>
  Object.fromEntries(
    [...document.querySelectorAll('svg')].map((s) => {
      const g = s.querySelector('g');
      const bb = g.getBBox();
      const shapes = [...g.querySelectorAll('path,circle,rect,line,polyline,polygon')];
      const len = shapes.reduce((n, e) => n + e.getTotalLength(), 0);
      // Ink centroid: the mean of points sampled every 0.1 unit along every stroke.
      let sx = 0, sy = 0, n = 0;
      for (const e of shapes) {
        const L = e.getTotalLength();
        for (let t = 0; t <= L; t += 0.1) { const q = e.getPointAtLength(t); sx += q.x; sy += q.y; n++; }
      }
      return [s.id.slice(2), { x: bb.x, y: bb.y, w: bb.width, h: bb.height, len, inkx: sx / n, inky: sy / n }];
    }),
  ),
);
await b.close();
const r = (v) => Math.round(v * 100) / 100;
const sizes = Object.values(m).map((v) => Math.sqrt(v.w * v.h));
const lens = Object.values(m).map((v) => v.len);
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const S = med(sizes), L = med(lens);
for (const [id, v] of Object.entries(m)) {
  // Size: pull each glyph's sqrt(bbox area) toward the median. Weight: a mild pull on total
  // stroke length (a 1px stroke cannot thin, so a dense glyph is drawn a touch smaller).
  const k = Math.pow(S / Math.sqrt(v.w * v.h), 0.6) * Math.pow(L / v.len, 0.18);
  v.scale = r(Math.min(1.12, Math.max(0.86, k)));
  // Optical centre: halfway between the bbox centre and the ink centroid. Pure centroid
  // over-corrects (a page's fold would shove it off its own edge); pure bbox ignores mass.
  v.cx = r((v.x + v.w / 2 + v.inkx) / 2);
  v.cy = r((v.y + v.h / 2 + v.inky) / 2);
  for (const key of ['x', 'y', 'w', 'h', 'len', 'inkx', 'inky']) v[key] = r(v[key]);
}
writeFileSync(path.join(import.meta.dirname, 'a-metrics.json'), JSON.stringify(m, null, 1));
console.log('median size', r(S), 'median length', r(L));
console.table(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { w: v.w, h: v.h, len: v.len, inkx: v.inkx, inky: v.inky, cx: v.cx, cy: v.cy, scale: v.scale }])));
