// Shared parts for the file-icon candidate sheets: the Bobble tokens (copied from
// packages/themes bobble flavor + global.css hue tokens), the present-card mock,
// the icon loaders (Hugeicons from node_modules, the app's own glyph SVGs), and the
// list of sample files. Pure string building; build.mjs writes the pages.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const REPO = path.resolve(import.meta.dirname, '../../..');
const HUGE = path.join(
  REPO,
  'node_modules/.pnpm/@hugeicons+core-free-icons@4.3.5/node_modules/@hugeicons/core-free-icons/dist/esm',
);
const ASSET_ICONS = path.join(REPO, 'design/language/project/assets/Icons');

/** The sample files: one card per type. `family` is the shipping file-type.ts family. */
export const TYPES = [
  { id: 'txt', name: 'bonsai.txt', kind: 'Text', family: 'text', hue: 'teal' },
  { id: 'md', name: 'care-notes.md', kind: 'Text', family: 'text', hue: 'teal' },
  { id: 'docx', name: 'watering-plan.docx', kind: 'Document', family: 'document', hue: 'teal' },
  { id: 'pdf', name: 'field-guide.pdf', kind: 'PDF', family: 'pdf', hue: 'sun' },
  { id: 'xlsx', name: 'growth-log.xlsx', kind: 'Spreadsheet', family: 'sheet', hue: 'teal' },
  { id: 'csv', name: 'species.csv', kind: 'Spreadsheet', family: 'sheet', hue: 'teal' },
  { id: 'pptx', name: 'bonsai-talk.pptx', kind: 'Slides', family: 'slides', hue: 'sun' },
  { id: 'py', name: 'pruner.py', kind: 'Code', family: 'code', hue: 'teal' },
  { id: 'ts', name: 'schedule.ts', kind: 'Code', family: 'code', hue: 'teal', rowOnly: true },
  { id: 'json', name: 'trees.json', kind: 'Code', family: 'code', hue: 'teal' },
  { id: 'html', name: 'index.html', kind: 'Page', family: 'page', hue: 'sun' },
  { id: 'svg', name: 'leaf.svg', kind: 'Vector', family: 'vector', hue: 'sun' },
  { id: 'png', name: 'sunrise.png', kind: 'Image', family: 'image', hue: 'sun' },
  { id: 'wav', name: 'wind-chime.wav', kind: 'Audio', family: 'audio', hue: 'pink' },
  { id: 'mp4', name: 'timelapse.mp4', kind: 'Video', family: 'video', hue: 'pink' },
  { id: 'glb', name: 'juniper.glb', kind: '3D model', family: 'model3d', hue: 'pink' },
  { id: 'zip', name: 'bonsai-site.zip', kind: 'Archive', family: 'archive', hue: 'ink' },
  { id: 'bin', name: 'weights.bin', kind: 'File', family: 'file', hue: 'ink' },
];
export const CARD_TYPES = TYPES.filter((t) => !t.rowOnly);
export const byId = Object.fromEntries(TYPES.map((t) => [t.id, t]));
export const kindLine = (t) => `${t.kind} · ${t.id.toUpperCase()}`;

/** Hugeicons drawing (24-grid) as inner SVG markup; stroke attributes dropped so CSS sets them. */
export function huge(name) {
  const src = readFileSync(path.join(HUGE, `${name}Icon.js`), 'utf8');
  const data = Function(`return ${src.match(/= (\[[\s\S]*\]);/)[1]}`)();
  return data
    .map(([tag, a]) => {
      const attrs = Object.entries(a)
        .filter(([k]) => !['key', 'strokeWidth', 'stroke', 'strokeLinecap', 'strokeLinejoin'].includes(k))
        .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${v}"`)
        .join(' ');
      return `<${tag} ${attrs}/>`;
    })
    .join('');
}

/** One of the app's own glyphs/icons (design/language assets, rendered from packages/ui). */
export function asset(name) {
  const src = readFileSync(path.join(ASSET_ICONS, `${name}.svg`), 'utf8');
  return src
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/ stroke-linecap="[^"]*"| stroke-linejoin="[^"]*"| stroke="[^"]*"/g, '');
}

/** An outline icon at `px`, `stroke` screen pixels wide (non-scaling, like .pd-icon). */
export function icon(inner, px, stroke = 1, cls = '') {
  return `<svg class="ic ${cls}" width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" style="--sw:${stroke}px">${inner}</svg>`;
}

const fontB64 = readFileSync(path.join(REPO, 'packages/ui/src/fonts/Fraunces-Variable-latin.woff2')).toString('base64');

/** Tokens: packages/themes bobble flavor (light/dark) + global.css hue tokens + syntax. */
export const BASE_CSS = `
@font-face { font-family: "Fraunces"; src: url(data:font/woff2;base64,${fontB64}) format("woff2"); font-weight: 100 900; font-display: block; }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", system-ui, sans-serif; -webkit-font-smoothing: antialiased; background: #dcdce0; color: #1d1d1f; }
.t-light {
  color-scheme: light;
  --bg-base: #f5f5f7; --bg-raised: #ffffff; --bg-inset: #ececee; --bg-hover: #0000000a; --bg-active: #00000014;
  --ink: #1d1d1f; --ink-2: #55555a; --ink-3: #69696e; --ink-ghost: #1d1d1f2e; --ink-faint: #1d1d1f1a;
  --edge-subtle: #0000000f; --edge: #0000001a; --edge-strong: #00000038;
  --accent: #007d7d; --on-accent: #ffffff;
  --teal: #10bdbd; --teal-tint: #e2f5f5; --teal-ink: #0a7272;
  --sun: #fbc52b; --sun-tint: #fdf3d3; --sun-ink: #8a5a00;
  --pink: #f73e9c; --pink-tint: #fde5f1; --pink-ink: #b0126a;
  --on-hue: #111113;
  --paper: #ffffff; --well: #f3f3f5; --fold: #e6e6e9;
  --shadow-contact: 0 0.5px 1px rgba(0,0,0,0.14), 0 1px 3px rgba(0,0,0,0.07);
  --syn-keyword: #a3236b; --syn-string: #0a6b3d; --syn-number: #9a4600; --syn-comment: #8a9099;
  --syn-function: #1a52c4; --syn-type: #0f6f7a; --syn-property: #4a6fa5; --syn-punct: #8a90a0; --syn-plain: #3a3a40;
  background: var(--bg-base); color: var(--ink);
}
.t-dark {
  color-scheme: dark;
  --bg-base: #151517; --bg-raised: #1e1e21; --bg-inset: #121214; --bg-hover: #ffffff0f; --bg-active: #ffffff1a;
  --ink: #f5f5f7; --ink-2: #c0c0c6; --ink-3: #9a9aa1; --ink-ghost: #f5f5f733; --ink-faint: #f5f5f71f;
  --edge-subtle: #ffffff14; --edge: #ffffff1f; --edge-strong: #ffffff3d;
  --accent: #00a6a6; --on-accent: #0b2626;
  --teal: #2bd0d0; --teal-tint: #123a3a; --teal-ink: #5ddcdb;
  --sun: #ffd04d; --sun-tint: #3b3214; --sun-ink: #ffd25e;
  --pink: #ff5aad; --pink-tint: #42172d; --pink-ink: #ff8cc6;
  --on-hue: #111113;
  --paper: #2e2e32; --well: #29292c; --fold: #3c3c41;
  --shadow-contact: inset 0 0.5px 0 rgba(255,255,255,0.08), 0 0.5px 1px rgba(0,0,0,0.5), 0 1px 3px rgba(0,0,0,0.3);
  --syn-keyword: #ff9ac8; --syn-string: #7ee2a8; --syn-number: #ffb27a; --syn-comment: #6f7889;
  --syn-function: #82b8ff; --syn-type: #6fe0e0; --syn-property: #9fbcd8; --syn-punct: #7d8494; --syn-plain: #d6d6dc;
  background: var(--bg-base); color: var(--ink);
}
/* One hue per kind: teal = words and numbers, sun = pictures and pages, pink = things that move. */
.k-teal { --k: var(--teal); --k-tint: var(--teal-tint); --k-ink: var(--teal-ink); }
.k-sun  { --k: var(--sun);  --k-tint: var(--sun-tint);  --k-ink: var(--sun-ink); }
.k-pink { --k: var(--pink); --k-tint: var(--pink-tint); --k-ink: var(--pink-ink); }
.k-ink  { --k: var(--ink-3); --k-tint: var(--bg-inset); --k-ink: var(--ink-2); }
.t-light .k-ink { --k-tint: #ececef; }
.t-dark .k-ink { --k-tint: #2c2c30; }
svg.ic * { vector-effect: non-scaling-stroke; }

/* The present card (packages/ui/src/styles/present-card.css), at its real metrics. */
.card { display: flex; align-items: center; gap: 8px; width: 100%; padding: 10px 12px; border: 1px solid var(--edge-subtle); border-radius: 14px; background: var(--bg-raised); }
.card + .card { margin-top: 8px; }
.card .main { display: flex; align-items: center; gap: 12px; flex: 1 1 auto; min-width: 0; }
.card .slot { flex: 0 0 auto; width: 40px; height: 40px; display: grid; place-items: center; position: relative; }
.card .txt { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.card .name { font-size: 14px; font-weight: 550; line-height: 1.25; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.card .meta { font-size: 12px; line-height: 1.3; color: var(--ink-2); white-space: nowrap; }
.card .actions { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
.btn-show { display: inline-flex; align-items: center; gap: 4px; padding: 6px 12px; border: 1px solid var(--edge-subtle); border-radius: 10px; font-size: 12px; line-height: 1.2; color: var(--ink); }
.split { display: inline-flex; align-items: stretch; height: 28px; border-radius: 10px; background: var(--accent); color: var(--on-accent); font-size: 12px; font-weight: 550; overflow: hidden; }
.split .m { display: inline-flex; align-items: center; gap: 4px; padding: 0 8px; }
.split .d { width: 1px; background: color-mix(in srgb, var(--on-accent) 35%, transparent); }
.split .c { display: inline-flex; align-items: center; padding: 0 4px; }

/* The current tile (file-type.ts colour + file-glyph.tsx page), for comparison. */
.cur-tile { display: grid; place-items: center; box-shadow: inset 0 0 0 1px var(--edge-subtle); }
.cur-tile svg path { vector-effect: non-scaling-stroke; }

/* Sheet chrome. */
.sheet { padding: 28px; }
.panel { width: 600px; padding: 26px 28px 30px; border-radius: 18px; }
.panel h2 { margin: 0; font-family: "Fraunces", "New York", Georgia, serif; font-variation-settings: "SOFT" 100, "WONK" 0; font-optical-sizing: auto; font-weight: 440; font-size: 26px; line-height: 30px; letter-spacing: -0.012em; }
.panel .sub { margin: 6px 0 0; font-size: 13px; line-height: 18px; color: var(--ink-2); }
.panel .eyebrow { font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-3); margin: 22px 0 10px; }
.panel .thread { margin-top: 18px; }
.row20 { display: grid; grid-template-columns: repeat(9, 1fr); gap: 10px 4px; padding: 14px 12px; border-radius: 14px; background: var(--bg-raised); border: 1px solid var(--edge-subtle); }
.row20 .cell { display: flex; flex-direction: column; align-items: center; gap: 5px; }
.row20 .cell b { font-weight: 500; font-size: 10px; letter-spacing: 0.02em; color: var(--ink-3); text-transform: uppercase; }
.slot20 { width: 20px; height: 20px; display: grid; place-items: center; position: relative; }
.tree { margin-top: 10px; padding: 8px; border-radius: 14px; background: var(--bg-raised); border: 1px solid var(--edge-subtle); display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; }
.tree .r { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px; border-radius: 9px; font-size: 13px; color: var(--ink); }
.cur-row { display: flex; flex-wrap: wrap; gap: 8px; }
.legend { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 12px; font-size: 12px; color: var(--ink-2); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend i { width: 10px; height: 10px; border-radius: 28%; display: inline-block; }
`;

const FOLDER = asset('icon-folder');
const PANEL = asset('icon-panel-right');
const CHEVRON = asset('icon-chevron-down');

/** One present card around a 40px tile. */
export function card(t, tileHtml) {
  return `<div class="card"><div class="main"><span class="slot">${tileHtml}</span><span class="txt"><span class="name">${t.name}</span><span class="meta">${kindLine(t)}</span></span></div><div class="actions"><span class="btn-show">${icon(FOLDER, 14)}Show</span><span class="split"><span class="m">${icon(PANEL, 16)}Open</span><span class="d"></span><span class="c">${icon(CHEVRON, 14)}</span></span></div></div>`;
}

export const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
