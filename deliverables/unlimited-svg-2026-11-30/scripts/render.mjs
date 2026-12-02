// Render SVG files to PNG the way the app shows them: Chromium (system Chrome,
// headless, no window), the SVG as an <img> fitted into a white square.
//   node render.mjs SIZE OUT_DIR file.svg...
// Writes OUT_DIR/<file name>.png; a file Chrome cannot draw becomes a grey
// square with "did not render" so a sheet never silently drops a cell.
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
const [size, out, ...files] = process.argv.slice(2);
const px = Number(size);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: px, height: px } });
for (const f of files) {
  const svg = readFileSync(f);
  const src = `data:image/svg+xml;base64,${svg.toString('base64')}`;
  await page.setContent(
    `<html><body style="margin:0;background:#fff;width:${px}px;height:${px}px;display:flex;align-items:center;justify-content:center">` +
      `<img id="i" src="${src}" style="max-width:${px}px;max-height:${px}px;width:${px}px;height:${px}px;object-fit:contain"></body></html>`,
  );
  const ok = await page
    .waitForFunction(() => {
      const i = document.getElementById('i');
      return i.complete;
    }, null, { timeout: 15000 })
    .then(() => page.evaluate(() => document.getElementById('i').naturalWidth > 0))
    .catch(() => false);
  if (!ok) {
    await page.setContent(
      `<html><body style="margin:0;background:#e5e5e5;width:${px}px;height:${px}px;display:flex;align-items:center;justify-content:center;font:20px sans-serif;color:#666">did not render</body></html>`,
    );
  }
  await page.screenshot({ path: path.join(out, `${path.basename(f, '.svg')}.png`) });
  console.log(`${path.basename(f)} ${ok ? 'ok' : 'FAILED'}`);
}
await browser.close();
