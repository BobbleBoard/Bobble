/**
 * THE MODEL SWEEP, LOOKED AT (2026-11-27): the Models page with the video family
 * left (LTX-2.5) and a search for the ones that went, then the Video and Audio
 * studios' model lists. Headless, a fresh home, no model server.
 *
 * Usage (build first): SHOT_DIR=… node apps/desktop/tests/e2e/models-sweep-look.mjs
 */
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = mkdtempSync(path.join(os.tmpdir(), 'pd-home-sweep-'));

const { page, check, shot, finish } = await launchApp('models-sweep-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
try {
  await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {});
  await sleep(2000);
  await page.getByText('Models', { exact: true }).first().click();
  await sleep(2500);
  await shot('1-models');
  const body = await page.evaluate(() => document.body.innerText);
  for (const gone of ['MiniMax H3', 'ACE-Step', 'TripoSR', 'Hunyuan3D', 'Krea 2', 'Z-Image']) {
    check(!body.includes(gone), `the Models page no longer offers ${gone}`);
  }
  const search = page.locator('input[type="search"], input[placeholder*="earch"]').first();
  if ((await search.count()) > 0) {
    await search.fill('LTX');
    await sleep(1500);
    await shot('2-models-ltx');
    const text = await page.evaluate(() => document.body.innerText);
    check(/LTX-2\.5/.test(text), 'searching LTX finds the LTX-2.5 family');
    await search.fill('');
  }
  for (const [label, name] of [
    ['Video', '3-video'],
    ['Audio', '4-audio'],
    ['Image', '5-image'],
  ]) {
    await page.getByText(label, { exact: true }).first().click().catch(() => {});
    await sleep(2500);
    await shot(name);
  }
  const after = await page.evaluate(() => document.body.innerText);
  for (const gone of ['Wan2.1', 'Kokoro-82M · old', 'Dia (1.6B', 'Chatterbox', 'Z-Image Turbo']) {
    check(!after.includes(gone), `the studios no longer list ${gone}`);
  }
  check(errors.length === 0, `no page errors (${errors.slice(0, 2).join(' | ')})`);
} finally {
  await finish();
}
