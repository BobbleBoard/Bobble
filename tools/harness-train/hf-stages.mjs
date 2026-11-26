/**
 * A HYPERFRAMES COMPOSITION, TAKEN APART INTO STAGED REVEALS (reconstruction data).
 *
 * The user (2026-11-25): greybox, then each piece from pictures, with the finished
 * source revealed in stages — "reveal the skeleton → it refines a greybox, tunes
 * animation timings and such, then reveal core elements → used to refine visuals →
 * reveal everything, it adds missing polish". The structure comes from the finished
 * source, so the greybox already has the final architecture and nothing has to be
 * rewritten midway (tools/harness-train/RECONSTRUCT-OPTIONS.md, option 1).
 *
 * Everything is read from the composition RUNNING in headless Chrome, not parsed:
 * GSAP's own timeline gives every tween's targets, start, duration, ease and
 * properties (loops and variables resolved), the CSSOM gives every rule, the DOM
 * gives the element tree, text and SVG geometry.
 *
 *   node tools/harness-train/hf-stages.mjs <project dir> <out dir> [--frames 0,1,2…]
 *
 * Writes <out>/stage-1-skeleton.md, stage-2-core.md, stage-3-full.md, and the finished
 * piece's frames under <out>/frames/ (via the motion module's `hyperframes snapshot`).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(new URL('../../apps/desktop/package.json', import.meta.url));
const { chromium } = require('playwright-core');

const [projectArg, outArg, ...rest] = process.argv.slice(2);
if (!projectArg || !outArg) {
  console.error('usage: hf-stages.mjs <project dir> <out dir> [--frames t1,t2,…]');
  process.exit(2);
}
const project = path.resolve(projectArg);
const out = path.resolve(outArg);
mkdirSync(out, { recursive: true });
const framesArg = rest.includes('--frames') ? rest[rest.indexOf('--frames') + 1] : null;

const motion = JSON.parse(
  readFileSync(path.join(os.homedir(), '.cache/bobble/gen/hyperframes/motion.json'), 'utf8'),
);
const localGsap = path.join(motion.vendor, 'gsap', 'dist', 'gsap.min.js');

/** Every .html file of the project, root first. */
function sourceFiles(dir) {
  const files = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      if (n.startsWith('.') || n === 'node_modules' || n === 'renders' || n === 'assets') continue;
      const p = path.join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith('.html')) files.push(path.relative(dir, p));
    }
  };
  walk(dir);
  return files.sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));
}

/**
 * The author's CSS, rule by rule, from the source text (the CSSOM expands shorthands
 * and rewrites colours, so it is not what the author wrote). @keyframes are motion
 * (the core reveal); other @-rules are finishing (the full reveal).
 */
function sourceRules(files) {
  const LAYOUT = /^(position|top|left|right|bottom|inset|width|height|min-|max-|display|flex|align|justify|gap|grid|margin|padding|z-index|overflow|transform-origin|box-sizing|place-|order)/;
  const VISUAL = /^(color|background|font|fill|stroke|border|border-radius|opacity|text-align|line-height|text-transform|clip-path|mask|animation)/;
  const rules = [];
  for (const f of files) {
    const src = readFileSync(path.join(project, f), 'utf8');
    for (const m of src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
      const css = m[1].replace(/\/\*[\s\S]*?\*\//g, '');
      let i = 0;
      while (i < css.length) {
        const open = css.indexOf('{', i);
        if (open === -1) break;
        const selector = css.slice(i, open).trim();
        let depth = 1;
        let j = open + 1;
        while (j < css.length && depth > 0) {
          if (css[j] === '{') depth += 1;
          else if (css[j] === '}') depth -= 1;
          j += 1;
        }
        const body = css.slice(open + 1, j - 1);
        if (selector.startsWith('@')) {
          rules.push({ file: f, selector, at: body.trim(), layer: selector.startsWith('@keyframes') ? 'visual' : 'polish' });
        } else {
          const decl = body
            .split(';')
            .map((d) => d.trim())
            .filter((d) => d.includes(':'))
            .map((d) => {
              const k = d.indexOf(':');
              const p = d.slice(0, k).trim();
              const v = d.slice(k + 1).trim().replace(/\s+/g, ' ');
              return { p, v, layer: LAYOUT.test(p) ? 'layout' : VISUAL.test(p) ? 'visual' : 'polish' };
            });
          rules.push({ file: f, selector, decl });
        }
        i = j;
      }
    }
  }
  return rules;
}

const browser = await chromium.launch({ executablePath: motion.chrome, headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
// GSAP from the motion module, so nothing depends on the network.
await page.route(/gsap(@[\d.]+)?\/dist\/gsap\.min\.js|gsap\.min\.js/, (route) =>
  route.fulfill({ path: localGsap, contentType: 'text/javascript' }),
);
await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
await page.goto(`file://${path.join(project, 'index.html')}`);
await page.waitForFunction(() => window.__timelines && Object.keys(window.__timelines).length > 0, null, {
  timeout: 15_000,
});

const model = await page.evaluate(() => {
  const LAYOUT = /^(position|top|left|right|bottom|inset|width|height|min-|max-|display|flex|align|justify|gap|grid|margin|padding|z-index|overflow|transform-origin|box-sizing|place-|order)/;
  const VISUAL = /^(color|background|font|fill|stroke|border|border-radius|opacity|text-align|line-height|text-transform|clip-path|mask)/;
  const sel = (el) => {
    if (!(el instanceof Element)) return String(el);
    const cls = [...el.classList].filter((c) => c.length < 40).map((c) => `.${c}`).join('');
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls}`;
  };
  // The element tree, with text marked but not given.
  const tree = [];
  const root = document.querySelector('[data-composition-id]') ?? document.body;
  const walk = (el, depth) => {
    if (['SCRIPT', 'STYLE', 'LINK', 'META'].includes(el.tagName)) return;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
    const svgInfo = el instanceof SVGElement && el.tagName.toLowerCase() === 'svg' ? ` viewBox=${el.getAttribute('viewBox')}` : '';
    tree.push(`${'  '.repeat(depth)}${sel(el)}${svgInfo}${own ? ' [text]' : ''}`);
    for (const c of el.children) walk(c, depth + 1);
  };
  walk(root, 0);
  // The CSS, rule by rule, declarations sorted into layers.
  const rules = [];
  for (const sheet of document.styleSheets) {
    let list;
    try {
      list = sheet.cssRules;
    } catch {
      continue;
    }
    for (const r of list) {
      if (!r.style) continue;
      const decl = [];
      for (let i = 0; i < r.style.length; i++) {
        const p = r.style[i];
        const v = r.style.getPropertyValue(p);
        decl.push({ p, v, layer: LAYOUT.test(p) ? 'layout' : VISUAL.test(p) ? 'visual' : 'polish' });
      }
      rules.push({ selector: r.selectorText, decl });
    }
  }
  // Text and SVG geometry (the core reveal).
  const texts = [...root.querySelectorAll('*')]
    .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== ''))
    .map((el) => ({ el: sel(el), text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 200) }));
  const shapes = [...root.querySelectorAll('svg *')].map((el) => ({
    el: sel(el),
    attrs: Object.fromEntries([...el.attributes].filter((a) => a.name !== 'class').map((a) => [a.name, a.value.slice(0, 300)])),
  }));
  // The timeline, from GSAP itself.
  const tweens = [];
  for (const [id, tl] of Object.entries(window.__timelines)) {
    const visit = (t, offset) => {
      for (const c of t.getChildren(false, true, true)) {
        const start = offset + c.startTime();
        if (typeof c.targets === 'function' && c.vars) {
          const props = Object.keys(c.vars).filter(
            (k) => !['ease', 'duration', 'delay', 'stagger', 'onComplete', 'onUpdate', 'onStart', 'immediateRender', 'overwrite', 'runBackwards', 'startAt', 'data', 'id', 'callbackScope', 'parent', 'yoyo', 'repeat', 'repeatDelay', 'paused', 'keyframes'].includes(k),
          );
          const from = c.vars.startAt ? Object.fromEntries(Object.entries(c.vars.startAt).filter(([k]) => props.includes(k) || k !== 'immediateRender')) : null;
          tweens.push({
            timeline: id,
            targets: [...new Set(c.targets().map(sel))],
            start: +start.toFixed(3),
            duration: +c.duration().toFixed(3),
            ease: typeof c.vars.ease === 'string' ? c.vars.ease : c.vars.ease ? 'custom' : 'default',
            props,
            to: Object.fromEntries(props.map((k) => [k, typeof c.vars[k] === 'object' ? JSON.stringify(c.vars[k]) : c.vars[k]])),
            from,
          });
        } else if (typeof c.getChildren === 'function') {
          visit(c, start);
        }
      }
    };
    visit(tl, 0);
  }
  tweens.sort((a, b) => a.start - b.start);
  const comp = document.querySelector('[data-composition-id]');
  return {
    id: comp?.getAttribute('data-composition-id'),
    width: comp?.getAttribute('data-width'),
    height: comp?.getAttribute('data-height'),
    duration: comp?.getAttribute('data-duration'),
    tree,
    rules,
    texts,
    shapes,
    tweens,
  };
});
await browser.close();

const round = (t, q = 0.25) => Math.round(t / q) * q;
const fmt = (t) => `${t.toFixed(2)} s`;

// ── Stage 1: the skeleton ─────────────────────────────────────────────────────
// Structure and beats only: names, nesting, which elements move when and in what
// way (property names, times rounded to a quarter second). No values, no text.
const beatLines = [];
for (const t of model.tweens) {
  const a = round(t.start);
  const b = round(t.start + t.duration);
  beatLines.push(`- ${fmt(a)}–${fmt(b)}: ${t.targets.join(', ')} — ${t.props.join(', ') || '(timing only)'}`);
}
const stage1 = [
  `# ${model.id}: the plan`,
  '',
  `${model.width}×${model.height}, ${model.duration} s.`,
  '',
  '## Elements (outline; "[text]" marks an element that holds text)',
  '',
  '```',
  ...model.tree,
  '```',
  '',
  '## Beats (times rounded to a quarter second; what moves, not by how much)',
  '',
  ...beatLines,
].join('\n');

// ── Stage 2: the core elements ────────────────────────────────────────────────
// Layout and visual values, the text, the shapes, and the timeline exactly.
const srcRules = sourceRules(sourceFiles(project));
const coreRules = srcRules
  .filter((r) => (r.at === undefined ? true : r.layer !== 'polish'))
  .map((r) =>
    r.at !== undefined
      ? `${r.selector} {\n  ${r.at.split('\n').map((l) => l.trim()).filter(Boolean).join('\n  ')}\n}`
      : { selector: r.selector, decl: r.decl.filter((d) => d.layer !== 'polish') },
  )
  .filter((r) => typeof r === 'string' || r.decl.length > 0)
  .map((r) => (typeof r === 'string' ? r : `${r.selector} {\n${r.decl.map((d) => `  ${d.p}: ${d.v};`).join('\n')}\n}`));
const tweenLines = model.tweens.map(
  (t) =>
    `- ${fmt(t.start)} +${t.duration.toFixed(2)} s, ${t.ease}: ${t.targets.join(', ')} → ${JSON.stringify(t.to)}${t.from ? ` (from ${JSON.stringify(t.from)})` : ''}`,
);
const stage2 = [
  `# ${model.id}: the core`,
  '',
  '## Layout and colour (the finished CSS, without its finishing touches)',
  '',
  '```css',
  ...coreRules,
  '```',
  '',
  '## Text',
  '',
  ...model.texts.map((t) => `- ${t.el}: "${t.text}"`),
  '',
  ...(model.shapes.length > 0
    ? ['## Shapes', '', ...model.shapes.map((s) => `- ${s.el}: ${JSON.stringify(s.attrs)}`), '']
    : []),
  '## Timeline (exact)',
  '',
  ...tweenLines,
].join('\n');

// ── Stage 3: everything ───────────────────────────────────────────────────────
const files = sourceFiles(project);
const stage3 = [
  `# ${model.id}: the finished source`,
  '',
  ...files.flatMap((f) => [`## ${f}`, '', '```html', readFileSync(path.join(project, f), 'utf8').trimEnd(), '```', '']),
].join('\n');

writeFileSync(path.join(out, 'stage-1-skeleton.md'), `${stage1}\n`);
writeFileSync(path.join(out, 'stage-2-core.md'), `${stage2}\n`);
writeFileSync(path.join(out, 'stage-3-full.md'), `${stage3}\n`);
writeFileSync(path.join(out, 'model.json'), JSON.stringify(model, null, 1));

// ── The finished piece as pictures ────────────────────────────────────────────
const dur = Number(model.duration) || 5;
const times =
  framesArg ??
  Array.from({ length: Math.min(12, Math.max(4, Math.round(dur * 1.5))) }, (_, i) =>
    ((dur * (i + 0.5)) / Math.min(12, Math.max(4, Math.round(dur * 1.5)))).toFixed(2),
  ).join(',');
const hf = path.join(path.dirname(new URL(import.meta.url).pathname), 'hf.sh');
try {
  execFileSync(hf, ['snapshot', project, '--at', times, '-o', path.join(out, 'frames'), '--describe', 'false', '--no-end'], {
    stdio: 'pipe',
  });
} catch (e) {
  console.error(`snapshot failed: ${String(e.stderr ?? e).slice(0, 400)}`);
}
/* HALF SIZE. MEASURED (staged run r2, QFN, 64K window): stage 1 alone reached 57K
   tokens, much of it 1920x1080 pictures of the finished piece read again and again;
   the trim began and the thinking budget fell to its floor. 960 px wide is enough to
   judge layout and timing, at a quarter of the picture tokens. */
for (const f of readdirSync(path.join(out, 'frames')).filter((n) => /\.(png|jpe?g)$/i.test(n))) {
  execFileSync('sips', ['-Z', '960', path.join(out, 'frames', f)], { stdio: 'pipe' });
}

const stat = {
  tweens: model.tweens.length,
  rules: srcRules.length,
  decl: srcRules.reduce((n, r) => n + (r.decl?.length ?? 0), 0),
  layout: srcRules.reduce((n, r) => n + (r.decl?.filter((d) => d.layer === 'layout').length ?? 0), 0),
  visual: srcRules.reduce((n, r) => n + (r.decl?.filter((d) => d.layer === 'visual').length ?? 0), 0),
  polish: srcRules.reduce((n, r) => n + (r.decl?.filter((d) => d.layer === 'polish').length ?? 0), 0),
  chars: { stage1: stage1.length, stage2: stage2.length, stage3: stage3.length },
  frames: times,
};
writeFileSync(path.join(out, 'stats.json'), JSON.stringify(stat, null, 1));
console.log(JSON.stringify(stat));
