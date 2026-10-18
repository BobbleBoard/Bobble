// The CURRENT tile, extracted from the shipping source so the comparison is exact:
// packages/ui/src/components/file-glyph.tsx (pure layout part) + file-type.ts colours.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const REPO = path.resolve(import.meta.dirname, '../../..');
const src = readFileSync(path.join(REPO, 'packages/ui/src/components/file-glyph.tsx'), 'utf8');
const start = src.indexOf('/** A letter:');
const end = src.indexOf('export interface FileGlyphProps');
const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), 'fg-'));
const file = path.join(dir, 'fg.ts');
writeFileSync(file, src.slice(start, end));
const fg = await import(file);
const typeSrc = readFileSync(path.join(REPO, 'packages/ui/src/components/file-type.ts'), 'utf8');
export const CURRENT_COLOR = Object.fromEntries(
  [...typeSrc.matchAll(/^\s+(\w+): \{ label: '([^']+)', color: '(#[0-9a-f]+)' \}/gm)].map((m) => [m[1], m[3]]),
);
/** The shipping tile: family colour fill, white page + stroked extension, 22px glyph, stroke 1.6px. */
export function currentTile(ext, family, size = 40) {
  const label = fg.fileLabel(ext);
  const { letters, page } = fg.layoutLabel(label);
  const g = Math.round(size * 0.55); // 22 at 40 (the card passes 22 on a 44 tile)
  const sw = size >= 32 ? 1.6 : 1;
  const paths = [page, ...letters].map((d) => `<path d="${d}" vector-effect="non-scaling-stroke"/>`).join('');
  const r = size >= 32 ? 10 : 5;
  return `<span class="cur-tile" style="width:${size}px;height:${size}px;border-radius:${r}px;background:${CURRENT_COLOR[family]}"><svg width="${g}" height="${g}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg></span>`;
}

/** The shipping list icon (FileExtIcon / FileGlyph): ink page + stroked extension, 1px. */
export function currentGlyph(ext, size = 20) {
  const { letters, page } = fg.layoutLabel(fg.fileLabel(ext));
  const paths = [page, ...letters].map((d) => `<path d="${d}" vector-effect="non-scaling-stroke"/>`).join('');
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ink)">${paths}</svg>`;
}
