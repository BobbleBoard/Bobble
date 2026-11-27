/**
 * A HYPERFRAMES COMPOSITION AS A PLAN, PART BY PART, WITH ITS VALUES (one-turn reconstruction).
 *
 * WHY (2026-11-26, the 45-second launch film l5): one-turn runs got only stage 1 of
 * hf-stages, condensed (condense-plan.py): which element moves in which quarter-second
 * window, no sizes, no amounts, no eases, no text, and pictures 1.9 s apart. The teacher
 * built "a coherent film of its own design at roughly the original's beats": type at
 * about 60% of the size, the big logo opener and the "t"-only selection missing, every
 * scene 0.5–3 s late, scenes left on screen under the next one, and a background that
 * hardly moves (4.6 times less frame-to-frame change than the original). Measured causes:
 * - the background is a canvas drawn every frame from a plain state object, and the
 *   condenser dropped every tween on a plain object (63 of 515), so its living motion
 *   was not in the plan at all;
 * - `div.stage` is in every scene, and the condenser filed all of them under scene 00;
 * - gsap.from() tweens were listed with their start values as if they were the end.
 *
 * So each part (a direct child of the composition root) gets its own file: its windows,
 * its text, the CSS rules that touch it as written, and every move with exact values and
 * eases (staggers folded into one line). The overview holds the canvas, fonts, colours,
 * eases, the global CSS and the parts in order; code.md holds the helper functions the
 * timeline calls (a canvas renderer, a custom ease). The overview rides in the brief;
 * the part files and the pictures sit in the hidden reference folder, read as each part
 * is built (reads there are cut from the example by recon-trace).
 *
 *   node tools/harness-train/hf-plan.mjs <project dir> <out dir> [--every 0.5] [--keep-frames]
 *
 * Writes <out>/plan/{overview.md, code.md, NN-<part>.md} and <out>/frames/ (one frame
 * every --every seconds, 960 px wide).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(new URL('../../apps/desktop/package.json', import.meta.url));
const { chromium } = require('playwright-core');

const [projectArg, outArg, ...rest] = process.argv.slice(2);
if (!projectArg || !outArg) {
  console.error('usage: hf-plan.mjs <project dir> <out dir> [--every 0.5]');
  process.exit(2);
}
const project = path.resolve(projectArg);
const out = path.resolve(outArg);
const every = rest.includes('--every') ? Number(rest[rest.indexOf('--every') + 1]) : 0.5;
const planDir = path.join(out, 'plan');
rmSync(planDir, { recursive: true, force: true });
mkdirSync(planDir, { recursive: true });

const motion = JSON.parse(
  readFileSync(path.join(os.homedir(), '.cache/bobble/gen/hyperframes/motion.json'), 'utf8'),
);
const vendor = (f) => path.join(motion.vendor, 'gsap', 'dist', f);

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
  return files.sort((a, b) =>
    a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b),
  );
}

/** The author's CSS rules as written (selector, body), comments dropped. */
function sourceRules(files) {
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
        const body = css
          .slice(open + 1, j - 1)
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .join(' ');
        rules.push({ selector, body });
        i = j;
      }
    }
  }
  return rules;
}

/** The scripts' text, for the helper functions and the custom eases. */
const scriptText = sourceFiles(project)
  .map((f) => readFileSync(path.join(project, f), 'utf8'))
  .flatMap((src) =>
    [...src.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]),
  )
  .join('\n');

const rules = sourceRules(sourceFiles(project));

/* THE LIBRARIES THE PAGE LOADS. MEASURED 2026-11-27 (l12): the plan's code said
   CustomEase.create("springHard", …) but not that the page loads CustomEase; the teacher
   wrote its own fallback ease, which rises far faster than CustomEase's curve, and the
   logo landed a beat early. A CDN URL of a library the motion module keeps becomes a
   local file when the page is checked or rendered. */
const libraries = (() => {
  const byPkg = new Map();
  for (const f of sourceFiles(project)) {
    const src = readFileSync(path.join(project, f), 'utf8');
    for (const m of src.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
      const url = m[1];
      const cdn = /cdn\.jsdelivr\.net\/npm\/((?:@[^/]+\/)?[^@/]+@[^/]+)\/(.+)$/.exec(url);
      const [pkg, file] = cdn ? [cdn[1], cdn[2]] : ['(the project\'s own)', url];
      byPkg.set(pkg, [...(byPkg.get(pkg) ?? []), file]);
    }
  }
  return [...byPkg].map(([pkg, files]) => `- ${pkg}: ${files.join(', ')}`);
})();

const browser = await chromium.launch({ executablePath: motion.chrome, headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
// GSAP and its plugins from the motion module, so nothing depends on the network.
await page.route(/gsap(@[\d.]+)?\/dist\/([A-Za-z]+)\.min\.js/, (route) => {
  const file =
    route
      .request()
      .url()
      .match(/\/([A-Za-z]+\.min\.js)$/)?.[1] ?? 'gsap.min.js';
  return route.fulfill({ path: vendor(file), contentType: 'text/javascript' });
});
await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
await page.goto(`file://${path.join(project, 'index.html')}`);
await page.waitForFunction(
  () => window.__timelines && Object.keys(window.__timelines).length > 0,
  null,
  {
    timeout: 15_000,
  },
);

const model = await page.evaluate(
  (selectors) => {
    const root = document.querySelector('[data-composition-id]') ?? document.body;
    const sel = (el) => {
      const cls = [...el.classList]
        .filter((c) => c.length < 40)
        .map((c) => `.${c}`)
        .join('');
      return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls}`;
    };
    const SKIP = ['SCRIPT', 'STYLE', 'LINK', 'META'];
    const parts = [...root.children].filter((c) => !SKIP.includes(c.tagName));
    const partOf = (el) => {
      let e = el;
      while (e && e.parentElement !== root) e = e.parentElement;
      return e ? parts.indexOf(e) : -1;
    };
    // Plain objects a tween drives (a canvas's state): numbered in order of first sight.
    const objects = [];
    const label = (t) => {
      if (t instanceof Element) return { label: sel(t), part: partOf(t) };
      if (typeof t === 'function') return { label: `function ${String(t).slice(0, 80)}`, part: -2 };
      let k = objects.indexOf(t);
      if (k === -1) k = objects.push(t) - 1;
      return { label: `object #${k + 1}`, part: -2 };
    };
    const outline = (el, depth, lines) => {
      if (SKIP.includes(el.tagName)) return;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
      const text = own ? ` "${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 80)}"` : '';
      const vb = el.tagName.toLowerCase() === 'svg' ? ` viewBox=${el.getAttribute('viewBox')}` : '';
      const src = el.getAttribute('src') ? ` src=${el.getAttribute('src')}` : '';
      lines.push(`${'  '.repeat(depth)}${sel(el)}${vb}${src}${text}`);
      for (const c of el.children) outline(c, depth + 1, lines);
    };
    const partInfo = parts.map((p) => {
      const lines = [];
      outline(p, 0, lines);
      return { label: sel(p), outline: lines };
    });
    // Which parts each CSS rule touches (pseudo-elements and states dropped for matching).
    const ruleParts = selectors.map((s) => {
      if (s.startsWith('@')) return null;
      const plain = s
        .replace(/::?(before|after|placeholder|selection|marker|first-letter|first-line)\b/g, '')
        .replace(/:(hover|focus|active|visited|focus-visible|focus-within)\b/g, '');
      try {
        const hit = new Set();
        for (const el of document.querySelectorAll(plain)) {
          if (el === root || !root.contains(el)) hit.add(-1);
          else hit.add(partOf(el));
        }
        return [...hit];
      } catch {
        return null;
      }
    });
    const tweens = [];
    const skip = new Set([
      'ease',
      'duration',
      'delay',
      'stagger',
      'onComplete',
      'onUpdate',
      'onStart',
      'onCompleteParams',
      'onReverseCompleteParams',
      'onUpdateParams',
      'onStartParams',
      'immediateRender',
      'overwrite',
      'runBackwards',
      'startAt',
      'data',
      'id',
      'callbackScope',
      'parent',
      'yoyo',
      'repeat',
      'repeatDelay',
      'paused',
      'keyframes',
      'lazy',
    ]);
    const value = (v) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : v);
    for (const [id, tl] of Object.entries(window.__timelines)) {
      const visit = (t, offset) => {
        for (const c of t.getChildren(false, true, true)) {
          const start = offset + c.startTime();
          if (typeof c.targets === 'function' && c.vars) {
            const props = Object.keys(c.vars).filter(
              (k) => !skip.has(k) && typeof c.vars[k] !== 'function',
            );
            const targets = c.targets().map(label);
            const startAt = c.vars.startAt
              ? Object.fromEntries(
                  Object.entries(c.vars.startAt)
                    .filter(([k]) => !skip.has(k))
                    .map(([k, v]) => [k, value(v)]),
                )
              : null;
            tweens.push({
              timeline: id,
              targets: [...new Set(targets.map((x) => x.label))],
              parts: [...new Set(targets.map((x) => x.part))],
              start: +start.toFixed(3),
              duration: +c.duration().toFixed(3),
              ease:
                typeof c.vars.ease === 'string' ? c.vars.ease : c.vars.ease ? 'custom' : 'default',
              backwards: c.vars.runBackwards === true,
              stagger: c.vars.stagger === undefined ? null : value(c.vars.stagger),
              repeat: c.vars.repeat ?? 0,
              yoyo: c.vars.yoyo === true,
              to: Object.fromEntries(props.map((k) => [k, value(c.vars[k])])),
              startAt,
            });
          } else if (typeof c.getChildren === 'function') {
            visit(c, start);
          } else if (typeof c.startTime === 'function') {
            tweens.push({
              timeline: id,
              targets: ['(callback)'],
              parts: [-2],
              start: +start.toFixed(3),
              duration: 0,
              ease: 'none',
              backwards: false,
              stagger: null,
              repeat: 0,
              yoyo: false,
              to: {},
              startAt: null,
              call: true,
            });
          }
        }
      };
      visit(tl, 0);
    }
    tweens.sort((a, b) => a.start - b.start);
    const objectKeys = objects.map((o) => Object.keys(o));
    return {
      id: root.getAttribute('data-composition-id'),
      width: root.getAttribute('data-width'),
      height: root.getAttribute('data-height'),
      duration: Number(root.getAttribute('data-duration')),
      rootLabel: sel(root),
      parts: partInfo,
      ruleParts,
      tweens,
      objectKeys,
    };
  },
  rules.map((r) => r.selector),
);
await browser.close();

// ── Formatting ────────────────────────────────────────────────────────────────
const num = (v) => {
  if (typeof v === 'number') return String(+v.toFixed(3));
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) return String(+Number(v).toFixed(3));
  return String(v);
};
const props = (o) =>
  Object.entries(o)
    .map(([k, v]) => `${k} ${num(v)}`)
    .join(', ');
const t2 = (s) => `${s.toFixed(2)}`;
const slug = (s) =>
  s
    .replace(/^[a-z]+/, '')
    .replace(/[#.]/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-')
    .slice(0, 40) || 'part';

function moveLine(t) {
  if (t.call) return `- ${t2(t.start)} s: a callback runs`;
  const who =
    t.targets.length > 4
      ? `${t.targets.slice(0, 3).join(', ')} and ${t.targets.length - 3} more`
      : t.targets.join(', ');
  const extra = [
    t.stagger !== null ? `stagger ${t.stagger}` : '',
    t.repeat ? `repeat ${t.repeat}${t.yoyo ? ' yoyo' : ''}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const vals = props(t.to);
  if (t.duration === 0) return `- ${t2(t.start)} s set: ${who} → ${vals}`;
  const when = `${t2(t.start)} s +${t.duration.toFixed(2)} s ${t.ease}${extra ? ` (${extra})` : ''}`;
  if (t.backwards) return `- ${when}: ${who} from ${vals} to its resting state`;
  if (t.startAt) return `- ${when}: ${who} from ${props(t.startAt)} to ${vals}`;
  return `- ${when}: ${who} → ${vals}`;
}

/** Fold runs of the same move on different targets at a steady step into one line. */
function moveLines(list) {
  const key = (t) =>
    JSON.stringify([
      t.duration,
      t.ease,
      t.to,
      t.startAt,
      t.backwards,
      t.stagger,
      t.repeat,
      t.call ?? false,
    ]);
  const lines = [];
  for (let i = 0; i < list.length; ) {
    let j = i + 1;
    const step = j < list.length ? +(list[j].start - list[i].start).toFixed(3) : 0;
    while (
      j < list.length &&
      key(list[j]) === key(list[i]) &&
      step > 0 &&
      step <= 0.6 &&
      Math.abs(list[j].start - list[j - 1].start - step) < 0.002 &&
      list[j].targets.join() !== list[j - 1].targets.join()
    ) {
      j += 1;
    }
    if (j - i >= 3) {
      const first = list[i];
      const targets = list.slice(i, j).flatMap((t) => t.targets);
      const shown =
        targets.length > 6
          ? `${targets.slice(0, 4).join(', ')} … ${targets.at(-1)}`
          : targets.join(', ');
      lines.push(
        moveLine({ ...first, targets: [shown] }).replace(
          /^- ([\d.]+) s/,
          `- $1 s, then every ${step} s ×${j - i}`,
        ),
      );
      i = j;
    } else {
      lines.push(moveLine(list[i]));
      i += 1;
    }
  }
  return lines;
}

/** When a part is on the move: windows of its tweens, merged across gaps under 1 s. */
function windowsOf(list) {
  const spans = list
    .filter((t) => !t.call)
    .map((t) => [t.start, t.start + t.duration])
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [a, b] of spans) {
    const last = merged.at(-1);
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged;
}

// ── Frames ────────────────────────────────────────────────────────────────────
const dur = model.duration || 5;
const times = [];
for (let s = every / 2; s < dur; s += every) times.push(+s.toFixed(2));
const framesDir = path.join(out, 'frames');
if (!rest.includes('--keep-frames')) {
  rmSync(framesDir, { recursive: true, force: true });
  const hf = path.join(path.dirname(new URL(import.meta.url).pathname), 'hf.sh');
  execFileSync(
    hf,
    [
      'snapshot',
      project,
      '--at',
      times.join(','),
      '-o',
      framesDir,
      '--describe',
      'false',
      '--no-end',
    ],
    {
      stdio: 'pipe',
      maxBuffer: 1 << 26,
    },
  );
  for (const f of readdirSync(framesDir).filter((n) => /\.(png|jpe?g)$/i.test(n))) {
    execFileSync('sips', ['-Z', '960', path.join(framesDir, f)], { stdio: 'pipe' });
  }
}
const frameNames = readdirSync(framesDir).filter((n) => /^frame-.*\.(png|jpe?g)$/i.test(n));
const frameAt = (n) => Number(n.match(/-at-([\d.]+)s/)?.[1] ?? Number.NaN);

// ── Code the timeline calls ───────────────────────────────────────────────────
/** Where a name is declared: every `function name(` / `const|let|var name =` in the scripts. */
function declarationsOf(name) {
  const re = new RegExp(
    `(?:^|\\n)([ \\t]*)(?:async\\s+)?(function\\s+${name}\\s*\\(|(?:const|let|var)\\s+${name}\\s*=)`,
    'g',
  );
  const found = [];
  for (const m of scriptText.matchAll(re)) {
    const at = m.index + m[0].indexOf(m[2]);
    const open = scriptText.indexOf('{', at);
    const semi = scriptText.indexOf(';', at);
    let end;
    if (open === -1 || (semi !== -1 && semi < open)) end = semi + 1;
    else {
      let depth = 1;
      let j = open + 1;
      while (j < scriptText.length && depth > 0) {
        if (scriptText[j] === '{') depth += 1;
        else if (scriptText[j] === '}') depth -= 1;
        j += 1;
      }
      end = j + (scriptText.slice(j).match(/^[)\s]*;?/)?.[0].length ?? 0);
    }
    found.push({ at, end, indent: m[1].length, text: m[1] + scriptText.slice(at, end).trimEnd() });
  }
  return found;
}
const declared = new Set(
  [
    ...scriptText.matchAll(
      /(?:function\s+([A-Za-z_$][\w$]*)\s*\(|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=)/g,
    ),
  ].map((m) => m[1] ?? m[2]),
);
declared.delete('tl');
const seeds = new Set();
for (const t of model.tweens) {
  for (const label of t.targets) {
    if (!label.startsWith('function')) continue;
    for (const m of label.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) seeds.add(m[1]);
    for (const m of label.matchAll(/\(([A-Za-z_$][\w$]*)\)/g)) seeds.add(m[1]);
  }
}
const easeLines = [...scriptText.matchAll(/CustomEase\.create\(([^;]+)\);?/g)].map(
  (m) => `CustomEase.create(${m[1]});`,
);
for (const l of easeLines) for (const m of l.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) seeds.add(m[1]);
/* The helpers and what they use, each declared outside the ones already taken: a
   name declared only inside a taken helper (a loop's `const ix`) is its own local. */
const code = [];
const taken = [];
const inside = (d) => taken.some((t) => d.at >= t.at && d.end <= t.end);
const queue = [...seeds].filter((n) => declared.has(n) && n !== 'CustomEase');
/* Only the script's own top level (the seeds' indentation): a short name such as `t`
   is declared all over the timeline code, and those are locals, not helpers. */
const top = Math.min(
  ...queue.flatMap((n) => declarationsOf(n).map((d) => d.indent)),
  Number.POSITIVE_INFINITY,
);
const seen = new Set();
while (queue.length > 0) {
  const n = queue.shift();
  if (seen.has(n)) continue;
  seen.add(n);
  const d = declarationsOf(n).find((x) => !inside(x) && x.indent <= top);
  if (!d) continue;
  code.push({ name: n, ...d });
  taken.push(d);
  for (const m of d.text.matchAll(/[A-Za-z_$][\w$]*/g))
    if (declared.has(m[0]) && !seen.has(m[0])) queue.push(m[0]);
}
code.sort((a, b) => a.at - b.at);
// Drop one taken inside another taken later (a helper nested in a bigger one).
for (let i = code.length - 1; i >= 0; i--) {
  if (code.some((o) => o !== code[i] && code[i].at >= o.at && code[i].end <= o.end))
    code.splice(i, 1);
}

// ── Files ─────────────────────────────────────────────────────────────────────
const partTweens = model.parts.map((_, k) => model.tweens.filter((t) => t.parts.includes(k)));
const order = model.parts
  .map((p, k) => ({ k, p, w: windowsOf(partTweens[k]) }))
  .sort((a, b) => (a.w[0]?.[0] ?? 1e9) - (b.w[0]?.[0] ?? 1e9) || a.k - b.k);
const fileOf = new Map(
  order.map((o, i) => [o.k, `${String(i + 1).padStart(2, '0')}-${slug(o.p.label)}.md`]),
);
const spanWords = (w) =>
  w.length === 0 ? 'still (no moves)' : w.map(([a, b]) => `${t2(a)}–${t2(b)} s`).join(', ');

for (const { k, p, w } of order) {
  const own = model.ruleParts
    .map((hit, r) => ({ hit, r }))
    .filter(({ hit }) => hit !== null && hit.includes(k) && !(hit.length > 2 && hit.includes(-1)))
    .map(({ r }) => `${rules[r].selector} { ${rules[r].body} }`);
  const frames = frameNames
    .filter((n) => w.some(([a, b]) => frameAt(n) >= a - every / 2 && frameAt(n) <= b + every / 2))
    .sort((a, b) => frameAt(a) - frameAt(b));
  const doc = [
    `# ${p.label}`,
    '',
    `On the move: ${spanWords(w)}.`,
    frames.length === 0
      ? ''
      : frames.length <= 8
        ? `Pictures in that time: ${frames.join(', ')}.`
        : `Pictures in that time: ${frames[0]} … ${frames.at(-1)} (${frames.length}).`,
    '',
    '## Elements and text',
    '',
    '```',
    ...p.outline,
    '```',
    '',
    '## CSS that touches it (as written)',
    '',
    '```css',
    ...(own.length > 0 ? own : ['/* none of its own */']),
    '```',
    '',
    '## Moves (start +duration, ease)',
    '',
    ...(partTweens[k].length > 0 ? moveLines(partTweens[k]) : ['- none']),
    '',
  ].join('\n');
  writeFileSync(path.join(planDir, fileOf.get(k)), doc);
}

const globalRules = model.ruleParts
  .map((hit, r) => ({ hit, r }))
  .filter(
    ({ hit, r }) =>
      rules[r].selector.startsWith('@') || hit === null || hit.length === 0 || hit.includes(-1),
  )
  .map(({ r }) => `${rules[r].selector} { ${rules[r].body} }`);
const background = model.tweens.filter((t) => t.parts.includes(-2));
writeFileSync(
  path.join(planDir, 'code.md'),
  [
    '# Helper code the timeline calls',
    '',
    code.length > 0 ? '```js' : '(none)',
    ...code.map((c) => c.text),
    code.length > 0 ? '```' : '',
    '',
  ].join('\n'),
);
if (background.length > 0) {
  writeFileSync(
    path.join(planDir, '00-drawn-from-code.md'),
    [
      '# What is drawn from code: state objects and calls the timeline drives',
      '',
      ...model.objectKeys.map(
        (keys, i) => `- object #${i + 1}: ${keys.filter((k) => k !== '_gsap').join(', ')}`,
      ),
      code.length > 0
        ? `\nThe functions that read them are in code.md (${code.map((c) => c.name).join(', ')}).`
        : '',
      '',
      '## Moves (start +duration, ease)',
      '',
      ...moveLines(background),
      '',
    ].join('\n'),
  );
}
const overview = [
  `# ${model.id}`,
  '',
  `${model.width}×${model.height}, ${num(model.duration)} s. Pictures: one every ${every} s (${frameNames.length}), named by their time.`,
  '',
  `The part files are in {PLAN}: read one when you build that part.`,
  '',
  ...(libraries.length > 0
    ? ['## Libraries the page loads (its CDN URLs become local files when the page is checked or rendered)', '', ...libraries, '']
    : []),
  '## The parts, in order of first move',
  '',
  ...(background.length > 0
    ? ['- 00-drawn-from-code.md: canvas state and calls, all film (its code: code.md)']
    : []),
  ...order.map(({ k, p, w }) => `- ${fileOf.get(k)}: ${p.label} — ${spanWords(w)}`),
  '',
  ...(easeLines.length > 0
    ? ['## Custom eases (their function is in code.md)', '', '```js', ...easeLines, '```', '']
    : []),
  '## Global CSS (root, body, and rules shared across parts)',
  '',
  '```css',
  ...globalRules,
  '```',
  '',
].join('\n');
writeFileSync(path.join(planDir, 'overview.md'), overview);

const sizes = Object.fromEntries(
  readdirSync(planDir).map((f) => [f, statSync(path.join(planDir, f)).size]),
);
console.log(
  JSON.stringify(
    {
      parts: model.parts.length,
      tweens: model.tweens.length,
      frames: frameNames.length,
      code: code.map((c) => c.name),
      sizes,
    },
    null,
    1,
  ),
);
