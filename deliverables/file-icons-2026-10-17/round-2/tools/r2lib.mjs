// Round 2 shared bits. Reuses round 1's tokens, card mock, icon loaders and sample files
// (imported, never modified) and adds the exact FileGlyph page geometry.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
export * from '../../tools/lib.mjs';
export { currentGlyph, currentTile } from '../../tools/current.mjs';
import { REPO } from '../../tools/lib.mjs';

/** The shipping page outline, read from packages/ui/src/components/file-glyph.tsx at build time. */
const src = readFileSync(path.join(REPO, 'packages/ui/src/components/file-glyph.tsx'), 'utf8');
const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), 'fg2-'));
writeFileSync(path.join(dir, 'fg.ts'), `${src.slice(src.indexOf('/** A letter:'), src.indexOf('export interface FileGlyphProps'))}\nexport { PAGE };\n`);
const fg = await import(path.join(dir, 'fg.ts'));
export const PAGE = fg.PAGE;

/*
 * PAGE is two subpaths: the outline, and the inner fold line. The outline is OPEN on the
 * lower right (it ends "…11 22H19"), because today's stroked letters break out of the page
 * there. Round-2 C keeps every coordinate of it and closes it with the file's own
 * bottom-left corner mirrored about the page's centre line, which is exactly the Hugeicons
 * FileText outline the page was cut from (same corner, one unit to the right).
 */
const [outlineOpen, foldD] = [PAGE.slice(0, PAGE.indexOf('M12 2.5')), PAGE.slice(PAGE.indexOf('M12 2.5'))];
if (!outlineOpen.endsWith('H19')) throw new Error('PAGE changed shape: outline no longer ends with H19');
const corner = outlineOpen.match(/V14C([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)C([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)H19$/);
if (!corner) throw new Error('PAGE changed shape: bottom-left corner not found');
const c = corner.slice(1).map(Number);
const MID = (3 + 19) / 2; // the page's left and right edges
const mx = (x) => +(2 * MID - x).toFixed(5);
// Left corner runs (3,14) → (c4,c5) → (11,22). Its mirror, walked from (11,22) back up to (19,14):
const closing = `C${mx(c[8])} ${c[9]} ${mx(c[6])} ${c[7]} ${mx(c[4])} ${c[5]}C${mx(c[2])} ${c[3]} ${mx(c[0])} ${c[1]} 19 14V11Z`;
export const SHEET_D = outlineOpen.replace(/H19$/, closing);
export const FOLD_D = foldD;
/** Page bounds in the 24-grid, from the path itself. */
export const PAGE_BOX = { x0: 3, x1: 19, y0: 2, y1: 22, foldX: 12, foldY: 9 };

const require = createRequire(path.join(REPO, 'apps/desktop/package.json'));
export const { chromium } = require('playwright-core');
export const SHELL = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
