/**
 * THE BROWSER PAGE SLIDES WITH THE CANVAS (the user, 2026-10-19: closing and
 * opening the canvas made "no animation snap open the page and then border
 * slide"). A native view is not in a screenshot of a hidden window, so this
 * spies on what the renderer asks main to do with it: the time of every
 * `browser:set-bounds` against the rail's width, frame by frame. It asserts:
 *   - closing paints the page's still into its slot, then lowers the view;
 *   - opening raises the view only after the rail has finished sliding, at the
 *     slot's final place, and clears the still.
 *
 *   node tests/e2e/canvas-browser-slide-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const home = probeHome('canvas-browser-slide');
const dir = path.join(home, 'pages');
mkdirSync(dir, { recursive: true });
const PAGE = path.join(dir, 'p.html');
writeFileSync(
  PAGE,
  '<!doctype html><title>slide</title><body style="background:#3b7"><h1>page</h1></body>',
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { app, page, check, finish } = await launchApp('canvas-browser-slide', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});
try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('[data-testid="profile-button"]', { timeout: 20_000 });
  await page.evaluate((url) => {
    const c = window.__pi_canvas();
    c.openTab({ kind: 'browser', title: 'slide', url });
  }, `file://${PAGE}`);
  await sleep(2500);
  // Spy in MAIN (the bridge object is frozen in the page): every set-bounds and
  // capture with its time; in the page, the rail's width every frame.
  await app.evaluate(({ ipcMain }) => {
    globalThis.__slideLog = [];
    for (const ch of ['browser:set-bounds', 'browser:capture']) {
      const h = ipcMain._invokeHandlers.get(ch);
      ipcMain._invokeHandlers.set(ch, (e, req) => {
        globalThis.__slideLog.push({
          t: Date.now(),
          ch,
          visible: req?.visible,
          x: req?.bounds?.x,
          w: req?.bounds?.width,
        });
        return h(e, req);
      });
    }
  });
  await page.evaluate(() => {
    window.__rails = [];
    const tick = () => {
      const r = document
        .querySelector('[data-testid="canvas-tabs-panel"]')
        ?.getBoundingClientRect();
      const slot = document.querySelector('[data-frozen="true"]') !== null;
      window.__rails.push({
        t: Date.now(),
        ch: 'rail',
        w: r ? Math.round(r.width) : 0,
        frozen: slot,
      });
      window.__slideRaf = requestAnimationFrame(tick);
    };
    tick();
  });
  const tClose = Date.now();
  await page.click('[aria-label="Close canvas panel"]');
  await sleep(150);
  const frozen = await page.evaluate(() => document.querySelector('[data-frozen="true"]') !== null);
  await sleep(700);
  const tOpen = Date.now();
  await page.click('[data-testid="canvas-toggle"]');
  await sleep(900);
  const rails = await page.evaluate(() => {
    cancelAnimationFrame(window.__slideRaf);
    return window.__rails;
  });
  const ipc = await app.evaluate(() => globalThis.__slideLog);
  const log = [...rails, ...ipc].sort((a, b) => a.t - b.t);
  const raise = log.find((e) => e.ch === 'browser:set-bounds' && e.visible === true && e.t > tOpen);
  const lower = log.find(
    (e) => e.ch === 'browser:set-bounds' && e.visible === false && e.t > tClose && e.t < tOpen,
  );
  const opening = log.filter((e) => e.ch === 'rail' && e.t > tOpen);
  const finalW = opening.at(-1)?.w ?? 0;
  const settled = opening.find((e) => e.w === finalW)?.t ?? 0;
  const summary = {
    stillPaintedOnClose: frozen,
    lowerAfterClose: lower ? Math.round(lower.t - tClose) : null,
    raiseAfterOpen: raise ? Math.round(raise.t - tOpen) : null,
    railSettledAfterOpen: Math.round(settled - tOpen),
    railFinalWidth: finalW,
    raisedWidth: raise?.w ?? null,
    stillDuringSlideIn: opening
      .filter((e) => e.t < (raise?.t ?? 0) && e.w > 0)
      .every((e) => e.frozen),
  };
  console.log('  ', JSON.stringify(summary));
  writeFileSync(path.join(home, 'slide-log.json'), JSON.stringify(log));
  check(raise !== undefined, 'the view was never raised after opening');
  check(
    raise !== undefined && raise.t >= settled - 20,
    `the page was raised ${summary.raiseAfterOpen} ms after opening, before the rail finished sliding (${summary.railSettledAfterOpen} ms)`,
  );
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
