/**
 * HYPERFRAMES' BLOCKS, FOR A SMALL MODEL. A block is a finished, designed
 * motion piece — a kinetic title, a chart race, a logo reveal — with its words,
 * colours and numbers declared as variables (registry-item.json). Picking one
 * and setting its variables is a job a 4B does well; hand-writing a GSAP
 * timeline is not. So the `motion` commands search the module's registry copy
 * and set a block up as a project, the way `hyperframes add` would — but from
 * the local copy (its `add` takes only an https registry) and with every CDN
 * script made a local file (cdn.ts).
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
import { type FontPack, localizeFonts, PROJECT_FONTS } from './fonts.js';

export interface BlockVariable {
  readonly id: string;
  readonly type: string;
  readonly label?: string;
  readonly description?: string;
  readonly default?: unknown;
  readonly maxLength?: number;
}

export interface BlockInfo {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly width: number;
  readonly height: number;
  readonly duration: number;
  readonly variables: readonly BlockVariable[];
  readonly files: readonly { path: string; target: string; type: string }[];
  readonly dir: string;
}

/** Every block in the registry copy. */
export function loadBlocks(registryDir: string): BlockInfo[] {
  const root = path.join(registryDir, 'blocks');
  if (!existsSync(root)) return [];
  const out: BlockInfo[] = [];
  for (const name of readdirSync(root).sort()) {
    const file = path.join(root, name, 'registry-item.json');
    if (!existsSync(file)) continue;
    try {
      const d = JSON.parse(readFileSync(file, 'utf8'));
      if (d.type !== 'hyperframes:block') continue;
      out.push({
        name,
        title: String(d.title ?? name),
        description: String(d.description ?? ''),
        tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
        width: Number(d.dimensions?.width ?? 1920),
        height: Number(d.dimensions?.height ?? 1080),
        duration: Number(d.duration ?? 5),
        variables: Array.isArray(d.variables) ? d.variables : [],
        files: Array.isArray(d.files) ? d.files : [],
        dir: path.join(root, name),
      });
    } catch {
      /* a broken manifest is one block fewer, not a broken command */
    }
  }
  return out;
}

const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/**
 * The blocks that best match `query`: every query word found in the name,
 * title or tags counts three, in the description one; a block whose words and
 * colours can be SET (declared variables) ranks above one that must be edited
 * by hand. No query: the settable blocks first, alphabetically.
 */
export function searchBlocks(blocks: readonly BlockInfo[], query: string, limit = 8): BlockInfo[] {
  const q = words(query);
  const scored = blocks.map((b) => {
    const head = new Set([...words(b.name), ...words(b.title), ...b.tags.flatMap(words)]);
    const body = new Set(words(b.description));
    let score = 0;
    for (const w of q) {
      if (head.has(w)) score += 3;
      else if (body.has(w)) score += 1;
    }
    if (b.variables.length > 0) score += q.length === 0 ? 1 : 0.5;
    return { b, score };
  });
  return scored
    .filter((s) => q.length === 0 || s.score >= 1.5)
    .sort((x, y) => y.score - x.score || x.b.name.localeCompare(y.b.name))
    .slice(0, limit)
    .map((s) => s.b);
}

/** One block as the model reads it: what it is, its size and length, what can be set. */
export function describeBlock(b: BlockInfo): string {
  const vars =
    b.variables.length === 0
      ? 'no settable variables (edit its text in the composition file)'
      : b.variables
          .slice(0, 10)
          .map(
            (v) =>
              `${v.id} (${v.type}${v.default !== undefined ? `, default ${JSON.stringify(v.default)}` : ''})`,
          )
          .join(', ');
  const desc = b.description.length > 220 ? `${b.description.slice(0, 217)}…` : b.description;
  return `${b.name} — ${b.title}, ${b.width}x${b.height}, ${b.duration} s. ${desc}\n  set: ${vars}`;
}

/** A value given on the command line, read as the variable's type. */
export function coerceValue(v: BlockVariable, raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  if (v.type === 'number') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : raw;
  }
  if (v.type === 'boolean') return /^(true|yes|1|on)$/i.test(raw);
  return raw;
}

/** The root composition that plays one block, full frame, for its length (its
 * GSAP named as the CDN URL, so the rewrite makes it local like any other). */
export function rootDocument(
  b: BlockInfo,
  target: string,
  values: Record<string, unknown>,
): string {
  const vars =
    Object.keys(values).length === 0
      ? ''
      : ` data-variable-values='${JSON.stringify(values).replace(/'/g, '&#39;')}'`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${b.width}, height=${b.height}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      html, body { margin: 0; width: ${b.width}px; height: ${b.height}px; overflow: hidden; background: #000; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${b.duration}" data-width="${b.width}" data-height="${b.height}">
      <div id="${b.name}" class="clip" data-composition-src="${target}" data-start="0" data-duration="${b.duration}" data-width="${b.width}" data-height="${b.height}" data-track-index="0"${vars}></div>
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

/**
 * The values, WRITTEN INTO THE PAGE: a whole-document block declares its
 * variables with their defaults in `data-composition-variables`, and reads them
 * back through `__hyperframes.getVariables()`. Passing them only to `render
 * --variables` set them for that one command — `snapshot` takes no variables,
 * so `motion look` showed the block's own headline, and a later `motion render`
 * after an edit lost them. With the defaults rewritten, every command sees the
 * same video. Untouched when the page declares none.
 */
export function bakeDefaults(html: string, values: Record<string, unknown>): string {
  if (Object.keys(values).length === 0) return html;
  return html.replace(/data-composition-variables='([^']*)'/, (whole, json: string) => {
    let decl: unknown;
    try {
      decl = JSON.parse(
        json
          .replace(/&#39;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&'),
      );
    } catch {
      return whole;
    }
    if (!Array.isArray(decl)) return whole;
    const next = decl.map((v: Record<string, unknown>) =>
      typeof v?.id === 'string' && v.id in values ? { ...v, default: values[v.id] } : v,
    );
    const out = JSON.stringify(next).replace(/&/g, '&amp;').replace(/'/g, '&#39;');
    return `data-composition-variables='${out}'`;
  });
}

export interface PreparedProject {
  readonly dir: string;
  readonly composition: string;
  /**
   * What to render (`render -c <entry>`): the block's own page — 207 of the
   * registry's 210 blocks are whole documents that read their variables from
   * the render's `--variables` — or, for a `<template>` scene, the root page
   * that hosts it with the values on its host.
   */
  readonly entry: string;
  /** The values, typed, for `render --variables` (empty: the block's defaults). */
  readonly variables: Record<string, unknown>;
  readonly unvendored: string[];
  /** Google Fonts families the pack does not have: still asked for, and refused. */
  readonly fontsMissing: string[];
  readonly unknownVariables: string[];
}

/**
 * Set a block up as a project in `dir`: its files where its manifest puts them
 * (CDN scripts made local), the libraries they load under assets/vendor, and a
 * root that plays it with `values` set. Returns where its composition is, any
 * library the module does not keep, and any value that is not one of its
 * variables.
 */
export function prepareBlockProject(input: {
  block: BlockInfo;
  values: Record<string, unknown>;
  dir: string;
  vendorDir: string;
  /** The module's font pack (fonts.ts): its Google Fonts become local files. */
  fonts?: { dir: string; pack: FontPack };
}): PreparedProject {
  const { block, dir, vendorDir } = input;
  mkdirSync(dir, { recursive: true });
  const declared = new Map(block.variables.map((v) => [v.id, v]));
  const values: Record<string, unknown> = {};
  const unknownVariables: string[] = [];
  for (const [k, raw] of Object.entries(input.values)) {
    const v = declared.get(k);
    if (v === undefined) unknownVariables.push(k);
    else values[k] = coerceValue(v, raw);
  }
  /*
   * A WHOLE-DOCUMENT BLOCK IS THE PROJECT'S PAGE. Its manifest puts it in
   * compositions/, which `render -c` can reach but `snapshot` cannot — it wants
   * the project's index.html. So the page lands at the root as index.html and
   * every file beside it moves up with it, keeping their relative layout (its
   * `assets/fonts/…` still resolves). A `<template>` scene stays where it is,
   * hosted by a root page.
   */
  const comp = block.files.find((f) => f.type === 'hyperframes:composition');
  const compHtml =
    comp !== undefined && existsSync(path.join(block.dir, comp.path))
      ? readFileSync(path.join(block.dir, comp.path), 'utf8')
      : '';
  const whole = comp !== undefined && compHtml !== '' && !/<template[\s>]/i.test(compHtml);
  const base = whole ? path.posix.dirname((comp as { target: string }).target) : '';
  const targetOf = (f: { target: string; type: string }): string => {
    if (!whole) return f.target;
    if (f === comp) return 'index.html';
    const rel = path.posix.relative(base, f.target);
    return base !== '.' && !rel.startsWith('..') ? rel : f.target;
  };
  const unvendored = new Set<string>();
  const fontFiles = new Set<string>();
  const fontsMissing = new Set<string>();
  const vendor = (copies: ReturnType<typeof rewriteCdn>['copies']): void => {
    for (const c of copies) {
      const from = path.join(vendorDir, c.pkgDir, c.file);
      const to = path.join(dir, c.dest);
      if (!existsSync(from) || existsSync(to)) continue;
      mkdirSync(path.dirname(to), { recursive: true });
      copyFileSync(from, to);
    }
  };
  let composition = '';
  for (const f of block.files) {
    const from = path.join(block.dir, f.path);
    const target = targetOf(f);
    const to = path.join(dir, target);
    if (!existsSync(from)) continue;
    mkdirSync(path.dirname(to), { recursive: true });
    if (/\.html?$/i.test(f.path)) {
      const html =
        f === comp ? bakeDefaults(readFileSync(from, 'utf8'), values) : readFileSync(from, 'utf8');
      const r = rewriteCdn(html);
      let page = r.html;
      if (input.fonts !== undefined) {
        const url = path.posix.relative(path.posix.dirname(target), PROJECT_FONTS) || PROJECT_FONTS;
        const local = localizeFonts(page, input.fonts.pack, url);
        page = local.html;
        for (const file of local.files) fontFiles.add(file);
        for (const m of local.missing) fontsMissing.add(m);
      }
      writeFileSync(to, page);
      vendor(r.copies);
      for (const u of r.unvendored) unvendored.add(u);
      if (f.type === 'hyperframes:composition' && composition === '') composition = target;
    } else {
      copyFileSync(from, to);
    }
  }
  const scene = composition !== '' && !whole;
  if (scene || composition === '') {
    const root = rewriteCdn(rootDocument(block, composition, values));
    writeFileSync(path.join(dir, 'index.html'), root.html);
    vendor(root.copies);
  }
  if (input.fonts !== undefined) {
    for (const file of fontFiles) {
      const from = path.join(input.fonts.dir, file);
      const to = path.join(dir, PROJECT_FONTS, file);
      if (!existsSync(from) || existsSync(to)) continue;
      mkdirSync(path.dirname(to), { recursive: true });
      copyFileSync(from, to);
    }
  }
  writeFileSync(
    path.join(dir, 'hyperframes.json'),
    `${JSON.stringify({ paths: { blocks: 'compositions', assets: 'assets' }, media: { autoProxy: true } }, null, 2)}\n`,
  );
  return {
    dir,
    composition,
    // Always the root page now: the block itself, or the host of its scene.
    entry: 'index.html',
    variables: values,
    unvendored: [...unvendored],
    fontsMissing: [...fontsMissing],
    unknownVariables,
  };
}
