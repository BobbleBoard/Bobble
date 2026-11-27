/**
 * A VIDEO THE MODEL WRITES ITSELF — HyperFrames as it is, not a block.
 *
 * The user (2026-11-07): "the over pushing of the 'blocks' for motion and such is a bit
 * detrimental and trends toward everything looking like a template, let's allow them to
 * essentially just use hyperframes, maybe with some small motion blocks things that allow
 * doing some common things". So `motion_new` makes an empty HyperFrames project (the root
 * page, its timeline registered, the libraries beside it) and says the render contract;
 * the model writes the page. Blocks stay, as pieces to drop in.
 *
 * Sealed, the renderer reaches no network, so before every check, look and render the
 * project's pages are made local ({@link localizeProject}): a CDN library the module keeps
 * becomes a file under `assets/vendor/`, a Google Font the font pack has becomes a file.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { rewriteCdn } from './cdn.js';
import { type FontPack, localizeFonts } from './fonts.js';

/** The libraries a page can load with no network: these URLs become local files. */
export const LOCAL_LIBRARIES: readonly {
  readonly name: string;
  readonly url: string;
  /** Where a new project already has it (copied by prepareNewProject), when it is one file. */
  readonly local?: string;
}[] = [
  {
    name: 'GSAP 3.14',
    url: 'https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js',
    local: 'assets/vendor/gsap@3.14.2/dist/gsap.min.js',
  },
  {
    name: 'its plugins (DrawSVG, MotionPath, MorphSVG, SplitText, CustomEase…)',
    url: 'https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/<Plugin>.min.js',
  },
  {
    name: 'three.js r147',
    url: 'https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js',
    local: 'assets/vendor/three@0.147.0/build/three.min.js',
  },
  {
    name: 'd3 7',
    url: 'https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js',
    local: 'assets/vendor/d3@7/dist/d3.min.js',
  },
  {
    name: 'lottie-web 5.12 (plays .json / .lottie animations)',
    url: 'https://cdn.jsdelivr.net/npm/lottie-web@5.12.2/build/player/lottie.min.js',
    local: 'assets/vendor/lottie-web@5.12.2/build/player/lottie.min.js',
  },
];

/** The fonts that resolve by name in the renderer (HyperFrames' format.md). */
export const BUNDLED_FONTS =
  'Inter, Montserrat, Outfit, Nunito, Oswald, League Gothic, Archivo Black, Space Mono, ' +
  'IBM Plex Mono, JetBrains Mono, EB Garamond, Playfair Display, Source Code Pro, Noto Sans JP, ' +
  'Roboto, Open Sans, Lato, Poppins';

/**
 * The render contract, as the model needs it to write a page that renders — HyperFrames'
 * own SKILL.md and runtimes.md, trimmed to what a page needs (no Studio, no cloud).
 */
export const RENDER_CONTRACT = [
  'The page is seeked frame by frame, so everything visible must be a function of time:',
  '- index.html holds a root <div id="root" data-composition-id="main" data-start="0" data-duration="<seconds>" data-width data-height>; the video is as long as its data-duration.',
  '- Every timed element has class="clip", data-start and data-duration (seconds), and shows over [start, start + duration).',
  '- One paused GSAP timeline, tweens placed at absolute seconds (tl.fromTo(el, {...}, {...}, 2.4)), registered LAST: window.__timelines["main"] = tl.',
  '- three.js, canvas or p5: draw the frame from the time in an "hf-seek" listener: window.addEventListener("hf-seek", (e) => renderAt(e.detail.time)); call renderAt(0) once. No requestAnimationFrame loop.',
  '- The renderer seeks the timeline itself: never call tl.render(), tl.seek(), tl.time(t) or tl.progress(p) in the page (in an hf-seek listener that puts every tween back to its start). A listener only draws what is not a tween, such as typed text, from e.detail.time.',
  '- No Date.now(), no unseeded Math.random() (use a seeded PRNG such as mulberry32), no timers, no repeat: -1 (finite repeats only), no network.',
  '- Animate transforms and opacity, not left/top/width/height; never tween display or visibility on a .clip (animate a child).',
  '- Assets by root-relative path (assets/...).',
].join('\n');

/** The empty root page: the stage, the timeline, nothing designed. */
export function newPage(input: { width: number; height: number; seconds: number }): string {
  const { width, height, seconds } = input;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: #000; }
      #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${seconds}" data-width="${width}" data-height="${height}">
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({ paused: true });
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
}

/** Make `<dir>` an empty HyperFrames project. A page already there is kept. */
export function prepareNewProject(input: {
  dir: string;
  vendorDir: string;
  width: number;
  height: number;
  seconds: number;
}): { dir: string; entry: string; existed: boolean } {
  const { dir } = input;
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const page = path.join(dir, 'index.html');
  const existed = existsSync(page);
  if (!existed) writeFileSync(page, newPage(input));
  if (!existsSync(path.join(dir, 'hyperframes.json'))) {
    writeFileSync(
      path.join(dir, 'hyperframes.json'),
      `${JSON.stringify({ paths: { blocks: 'compositions', assets: 'assets' }, media: { autoProxy: true } }, null, 2)}\n`,
    );
  }
  localizeProject({ dir, vendorDir: input.vendorDir });
  /* THE LIBRARIES ARE ALREADY THERE. The visual suite (2026-11-08): Spark 4B, told the CDN URLs
     become local files, still tried to curl three.js into assets/vendor, which the seal blocks.
     A project that has them on disk from the start answers the question before it is asked. */
  for (const lib of LOCAL_LIBRARIES) {
    if (lib.local === undefined) continue;
    const m = /^assets\/vendor\/([^/]+)@[^/]+\/(.+)$/.exec(lib.local);
    if (m === null) continue;
    const pkgDir = m[1] === 'gsap' ? 'gsap' : (m[1] as string);
    const from = path.join(input.vendorDir, pkgDir, m[2] as string);
    const to = path.join(dir, lib.local);
    if (!existsSync(from) || existsSync(to)) continue;
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
  return { dir, entry: 'index.html', existed };
}

const PROJECT_FONTS = 'assets/fonts';

/** Every page in the project but the vendored copies and renders. */
function pagesOf(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, rel: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const r = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (r === 'assets/vendor' || r === 'renders' || e.name === 'node_modules') continue;
        walk(path.join(d, e.name), r);
      } else if (/\.html?$/i.test(e.name)) out.push(r);
    }
  };
  walk(dir, '');
  return out;
}

/**
 * Make the project's pages load with no network: CDN libraries the module keeps become
 * files under assets/vendor/, Google Fonts the pack has become files under assets/fonts/.
 * Idempotent; a page with nothing to change is left untouched. Says what stays remote.
 */
export function localizeProject(input: {
  dir: string;
  vendorDir: string;
  fonts?: { dir: string; pack: FontPack };
}): { unvendored: string[]; fontsMissing: string[] } {
  const { dir, vendorDir } = input;
  const unvendored = new Set<string>();
  const fontsMissing = new Set<string>();
  for (const rel of pagesOf(dir)) {
    const file = path.join(dir, rel);
    const before = readFileSync(file, 'utf8');
    const r = rewriteCdn(before);
    let page = r.html;
    for (const c of r.copies) {
      const from = path.join(vendorDir, c.pkgDir, c.file);
      const to = path.join(dir, c.dest);
      if (!existsSync(from) || existsSync(to)) continue;
      mkdirSync(path.dirname(to), { recursive: true });
      copyFileSync(from, to);
    }
    for (const u of r.unvendored) unvendored.add(u);
    if (input.fonts !== undefined) {
      const url = path.posix.relative(path.posix.dirname(rel), PROJECT_FONTS) || PROJECT_FONTS;
      const local = localizeFonts(page, input.fonts.pack, url);
      page = local.html;
      for (const f of local.files) {
        const from = path.join(input.fonts.dir, f);
        const to = path.join(dir, PROJECT_FONTS, f);
        if (!existsSync(from) || existsSync(to)) continue;
        mkdirSync(path.dirname(to), { recursive: true });
        copyFileSync(from, to);
      }
      for (const m of local.missing) fontsMissing.add(m);
    }
    if (page !== before) writeFileSync(file, page);
  }
  return { unvendored: [...unvendored], fontsMissing: [...fontsMissing] };
}

/**
 * WHAT A RENDERED FILM SHOWS, IN NUMBERS. The visual suite (2026-11-08): LFM3 1.7B made
 * films that were black from end to end, or a title that never moved, and was told
 * "Rendered" — so it said it was done. A few small grey frames across the film answer
 * two questions a model can act on: is anything on screen, and does anything move.
 * `frames` are equal-sized grey images (one byte a pixel), in time order.
 */
export function judgeFrames(frames: readonly Uint8Array[]): { blank: boolean; still: boolean } {
  const spread = (f: Uint8Array): number => {
    let sum = 0;
    for (const v of f) sum += v;
    const mean = sum / Math.max(1, f.length);
    let sq = 0;
    for (const v of f) sq += (v - mean) ** 2;
    return Math.sqrt(sq / Math.max(1, f.length));
  };
  const diff = (a: Uint8Array, b: Uint8Array): number => {
    let d = 0;
    for (let i = 0; i < a.length; i++) d += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    return d / Math.max(1, a.length);
  };
  /* A small part that changes is movement too. MEASURED 2026-11-26: a 7-second stat
     (a counter to 22 and a thin bar, one corner of a dark frame) changed 42 of the
     2,304 thumbnail pixels by 24 or more between 0.2 s and 2.1 s, a mean of only 1.15,
     and was told "nothing moves … It is not done". Two renders of a still page differ
     by 0 here. */
  const changed = (a: Uint8Array, b: Uint8Array): number => {
    let n = 0;
    for (let i = 0; i < a.length; i++) if (Math.abs((a[i] ?? 0) - (b[i] ?? 0)) >= 24) n += 1;
    return n;
  };
  const blank = frames.length > 0 && frames.every((f) => spread(f) < 3);
  let still = frames.length > 1;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1] as Uint8Array;
    const b = frames[i] as Uint8Array;
    if (diff(a, b) >= 2 || changed(a, b) >= 4) still = false;
  }
  return { blank, still };
}

/** What to tell the model about a film that rendered but shows nothing, or nothing moving. */
export function filmVerdict(
  judged: { blank: boolean; still: boolean },
  seconds: string,
): string | null {
  if (judged.blank) {
    return (
      'But every frame is one flat colour: nothing on the page shows. It is not done. Look at it ' +
      'with motion_look, then check the elements are inside #root and visible, start states are set ' +
      'in the tweens (fromTo) rather than hidden in CSS, and three.js or canvas draws in the hf-seek listener.'
    );
  }
  if (judged.still) {
    return (
      `But nothing moves: the frames at ${seconds} are the same picture. It is not done. Place the ` +
      'tweens at times inside the video, register the timeline at window.__timelines["main"], and ' +
      'draw three.js or canvas from the time in the hf-seek listener.'
    );
  }
  return null;
}
