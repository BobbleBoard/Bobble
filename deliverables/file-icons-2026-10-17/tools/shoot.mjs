// Photograph the sheets headless (Chromium headless shell, no window): one PNG per
// family per theme, plus overview.png.
//   node deliverables/file-icons-2026-10-17/tools/shoot.mjs [slug ...]
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { REPO } from './lib.mjs';

const require = createRequire(path.join(REPO, 'apps/desktop/package.json'));
const { chromium } = require('playwright-core');
const OUT = path.resolve(import.meta.dirname, '..');
const SHELL = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if (!existsSync(SHELL)) throw new Error(`no headless shell at ${SHELL}`);

const only = process.argv.slice(2);
const slugs = ['a-ink-key', 'b-tiles', 'c-sheet-label', 'd-peek'].filter((s) => only.length === 0 || only.includes(s));
const browser = await chromium.launch({ executablePath: SHELL, headless: true });
const page = await browser.newPage({ viewport: { width: 1320, height: 1000 }, deviceScaleFactor: 2 });
for (const slug of slugs) {
  await page.goto(`file://${OUT}/family-${slug}.html`);
  await page.evaluate(() => document.fonts.ready);
  for (const theme of ['light', 'dark']) {
    await page.locator(`#${theme}`).screenshot({ path: path.join(OUT, `family-${slug}-${theme}.png`) });
  }
  console.log('shot', slug);
}
if (only.length === 0 || only.includes('overview')) {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`file://${OUT}/overview.html`);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.ov').screenshot({ path: path.join(OUT, 'overview.png') });
  console.log('shot overview');
}
await browser.close();
