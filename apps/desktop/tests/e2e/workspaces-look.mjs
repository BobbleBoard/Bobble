/**
 * WHAT THE WORKSPACES LOOK LIKE TODAY (image, video, audio, 3D), light and
 * dark — the "Simple" layout the editors will sit beside.
 *
 *   OUT=… node tests/e2e/workspaces-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'workspaces-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, check, finish } = await launchApp('workspaces-look', {
  env: { PI_E2E_NO_SERVER: '1' },
});
try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('[data-testid="profile-button"]', { timeout: 20_000 });
  for (const id of ['image', 'video', 'audio', '3d']) {
    const row = page.locator(`[data-testid="modality-${id}"]`);
    if ((await row.count()) === 0) {
      check(false, `no ${id} row in the sidebar`);
      continue;
    }
    await row.first().click();
    await sleep(2500);
    for (const mode of ['light', 'dark']) {
      await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
      await sleep(400);
      writeFileSync(path.join(OUT, `${id}-${mode}.png`), await page.screenshot());
    }
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
