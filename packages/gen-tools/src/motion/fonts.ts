/**
 * FONTS FROM THE MODULE, NOT FROM GOOGLE.
 *
 * MEASURED across the v0.8.194 registry: 47 block pages name Google Fonts (a
 * stylesheet `<link>`, an `@import`, a `preconnect`), ten families between
 * them — Inter, Space Mono, Lato, JetBrains Mono, Bebas Neue, DM Sans, Libre
 * Franklin, Libre Baskerville, Gelasio, Big Shoulders Display — and Inter is
 * named bare in thirteen more. Sealed, every one of those is a request that is
 * refused (Node's preload, the kernel), the compiler falls back, and the video
 * is set in whatever the Mac has.
 *
 * HyperFrames' compiler skips any family the page already declares with an
 * `@font-face`. So the module keeps a font pack (`fonts/fonts.json` + woff2
 * files, fetched once at install by tools/motion-setup), and a project's page
 * declares the families it uses from it: the Google links become local
 * `@font-face` rules, the preconnects go, and nothing — compiler or Chrome —
 * has anything to ask the network for. A family the pack lacks is left as it
 * was and named. Pure: what to copy is returned, not done.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export interface PackFace {
  readonly weight: string;
  readonly style: string;
  /** Relative to the pack's folder. */
  readonly file: string;
  readonly unicodeRange?: string;
}

/** Lowercased family → its display name and faces. */
export type FontPack = Readonly<Record<string, { family: string; faces: readonly PackFace[] }>>;

/** The pack beside the module, or null when it was not fetched. */
export function readFontPack(dir: string): FontPack | null {
  const file = path.join(dir, 'fonts.json');
  if (!existsSync(file)) return null;
  try {
    const p = JSON.parse(readFileSync(file, 'utf8'));
    return p !== null && typeof p === 'object' ? (p as FontPack) : null;
  } catch {
    return null;
  }
}

/** The families a Google Fonts CSS URL asks for (`family=Space+Mono:wght@400`). */
export function googleFamilies(url: string): string[] {
  const out: string[] = [];
  const query = url.replace(/&amp;/g, '&').split('?')[1] ?? '';
  for (const part of query.split('&')) {
    const m = /^family=([^:&]+)/.exec(part);
    if (m?.[1] !== undefined) out.push(decodeURIComponent(m[1].replace(/\+/g, ' ')).trim());
  }
  return out;
}

const GOOGLE_CSS = String.raw`https?:\/\/fonts\.googleapis\.com\/css2?\?[^"')\s>]+`;

/** Where a project keeps the pack's files, relative to its page. */
export const PROJECT_FONTS = 'assets/fonts';

function faceRules(entry: { family: string; faces: readonly PackFace[] }, url: string): string {
  return entry.faces
    .map(
      (f) =>
        `@font-face{font-family:"${entry.family}";font-style:${f.style};font-weight:${f.weight};` +
        `font-display:block;src:url("${url}/${f.file}") format("woff2")` +
        `${f.unicodeRange !== undefined ? `;unicode-range:${f.unicodeRange}` : ''}}`,
    )
    .join('\n');
}

/** Families named in `font-family:` declarations (generic names left out). */
function usedFamilies(html: string): string[] {
  const generic = new Set([
    'sans-serif',
    'serif',
    'monospace',
    'system-ui',
    'cursive',
    'fantasy',
    'inherit',
    'initial',
    'unset',
    'emoji',
    'math',
  ]);
  const out = new Set<string>();
  for (const m of html.matchAll(/font-family\s*:\s*([^;}"<]+)/gi)) {
    for (const part of (m[1] as string).split(',')) {
      const name = part.trim().replace(/^['"]|['"]$/g, '');
      if (name !== '' && !generic.has(name.toLowerCase()) && !name.startsWith('var('))
        out.add(name);
    }
  }
  return [...out];
}

/** Families the page already declares itself. */
function declaredFamilies(html: string): Set<string> {
  const out = new Set<string>();
  for (const m of html.matchAll(/@font-face\s*\{[^}]*font-family\s*:\s*['"]?([^;'"}]+)/gi)) {
    out.add((m[1] as string).trim().toLowerCase());
  }
  return out;
}

/**
 * The page with its Google Fonts made local from `pack`: returns the page, the
 * pack files it now points at, and the families it still asks Google for.
 */
export function localizeFonts(
  html: string,
  pack: FontPack,
  /** Where the page finds the project's fonts folder (a page in compositions/ is one down). */
  url: string = PROJECT_FONTS,
): { html: string; files: string[]; missing: string[] } {
  const files = new Set<string>();
  const missing = new Set<string>();
  const covered = new Set<string>();
  const rulesFor = (families: string[]): string | null => {
    const entries = families.map((f) => pack[f.toLowerCase()]);
    if (entries.some((e) => e === undefined)) {
      for (const f of families) if (pack[f.toLowerCase()] === undefined) missing.add(f);
      return null;
    }
    for (const e of entries as { family: string; faces: readonly PackFace[] }[]) {
      covered.add(e.family.toLowerCase());
      for (const f of e.faces) files.add(f.file);
    }
    return (entries as { family: string; faces: readonly PackFace[] }[])
      .map((e) => faceRules(e, url))
      .join('\n');
  };

  let out = html
    // The preconnects only ever warm a connection to Google.
    .replace(
      /<link\b[^>]*\bhref=["']https?:\/\/fonts\.(?:googleapis|gstatic)\.com\/?["'][^>]*>\s*/gi,
      '',
    )
    // A stylesheet <link> becomes the same faces, declared here.
    .replace(
      new RegExp(String.raw`<link\b[^>]*\bhref=["'](${GOOGLE_CSS})["'][^>]*>`, 'gi'),
      (whole, url) => {
        const rules = rulesFor(googleFamilies(url));
        return rules === null ? whole : `<style>\n${rules}\n</style>`;
      },
    )
    // So does an @import inside a stylesheet.
    .replace(
      new RegExp(String.raw`@import\s+url\(\s*["']?(${GOOGLE_CSS})["']?\s*\)\s*;?`, 'gi'),
      (whole, url) => {
        const rules = rulesFor(googleFamilies(url));
        return rules === null ? whole : rules;
      },
    );

  // A family used bare (Inter in thirteen blocks) that the pack has: declare it too.
  const declared = declaredFamilies(out);
  const bare = usedFamilies(out).filter(
    (f) =>
      !declared.has(f.toLowerCase()) &&
      !covered.has(f.toLowerCase()) &&
      pack[f.toLowerCase()] !== undefined,
  );
  if (bare.length > 0) {
    const rules = rulesFor(bare) as string;
    const tag = `<style>\n${rules}\n</style>\n`;
    out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, `${tag}</head>`) : `${tag}${out}`;
  }
  return { html: out, files: [...files], missing: [...missing] };
}
