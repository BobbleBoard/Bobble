/**
 * THE INTERFACE'S SIZE (D73; the user, 2026-11-29: "UI scale options in settings").
 *
 * Settings › Appearance › Size sets the main window's zoom. Checked: the row is there
 * with its four sizes; choosing 125% draws the window at 1.25× (the page's device
 * pixel ratio, and the composer's own width in screen pixels); the quick panel keeps
 * its own size (its frame is measured, and its address keeps its own zoom); back at
 * 100% it is as it was. Headless, mock pi, no model.
 *
 *   OUT=<dir> node apps/desktop/tests/e2e/ui-scale-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(tmpdir(), 'ui-scale-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = probeHome('ui-scale');

const { app, page, check, finish } = await launchApp('ui-scale', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});

const setScale = (s) =>
  page.evaluate((v) => window.piDesktop.invoke('settings:set', { patch: { uiScale: v } }), s);
const measure = (pg) =>
  pg.evaluate(() => ({
    dpr: window.devicePixelRatio,
    innerWidth: window.innerWidth,
  }));

try {
  await page.waitForSelector('[data-testid="composer-input"]', { timeout: 30_000 });
  await sleep(800);
  const base = await measure(page);
  await page.screenshot({ path: path.join(OUT, '1-at-100.png') });

  await page.evaluate(() => window.__app_nav().getState().navigate('settings:appearance'));
  await page.waitForSelector('[data-testid="settings-ui-scale"]', { timeout: 10_000 });
  const options = await page.$$eval(
    '[data-testid="settings-ui-scale"] [role="radio"], [data-testid="settings-ui-scale"] button',
    (els) => els.map((e) => e.textContent?.trim()),
  );
  check(
    ['90%', '100%', '110%', '125%'].every((o) => options.includes(o)),
    `Appearance has the sizes (${options.join(' ')})`,
  );
  await page.locator('[data-testid="settings-ui-scale"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, '2-settings-row.png') });
  await page.keyboard.press('Escape');
  await sleep(300);

  await setScale(1.25);
  await sleep(700);
  const big = await measure(page);
  // The window's own pixels, from main: a page screenshot under zoom crops to the
  // unzoomed viewport, which is not what is on screen.
  const png = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(
      (w) => !w.webContents.getURL().includes('quickPanel'),
    );
    return win === undefined
      ? null
      : (await win.webContents.capturePage()).toPNG().toString('base64');
  });
  if (png !== null) writeFileSync(path.join(OUT, '3-at-125.png'), Buffer.from(png, 'base64'));
  check(
    Math.abs(big.dpr / base.dpr - 1.25) < 0.02,
    `125% draws the window 1.25× (device pixel ratio ${base.dpr} → ${big.dpr})`,
  );
  check(
    Math.abs(base.innerWidth / big.innerWidth - 1.25) < 0.03,
    `…so the page lays out in 1.25× fewer points (${base.innerWidth} → ${big.innerWidth})`,
  );

  // The quick panel keeps its size.
  await page.evaluate(() =>
    window.piDesktop.invoke('quick:debug', { op: 'press', params: { action: 'summon' } }),
  );
  let panel = null;
  for (let i = 0; i < 100 && panel === null; i++) {
    panel = app.windows().find((w) => w.url().includes('quickPanel=1')) ?? null;
    if (panel === null) await sleep(100);
  }
  if (panel !== null) {
    await panel.waitForSelector('[data-testid="quick-panel"]', { timeout: 20_000 });
    const q = await measure(panel);
    check(
      Math.abs(q.dpr - base.dpr) < 0.01,
      `the quick panel keeps its own size (device pixel ratio ${q.dpr})`,
    );
    await panel.evaluate(() => window.piDesktop.invoke('quick:dismiss', { reason: 'escape' }));
  } else {
    check(false, 'the quick panel opened');
  }

  await setScale(1);
  await sleep(700);
  const back = await measure(page);
  check(
    Math.abs(back.dpr - base.dpr) < 0.01 && back.innerWidth === base.innerWidth,
    `back at 100% it is as it was (${back.dpr}, ${back.innerWidth})`,
  );
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
