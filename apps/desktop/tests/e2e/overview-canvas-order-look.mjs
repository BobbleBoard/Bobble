/**
 * THE CANVAS TO THE RIGHT OF THE OVERVIEW (the user, 2026-10-24: "the canvas
 * should always be to the right of the rail overview").
 *
 * A browser tab open in the canvas and the overview open, at a width where the
 * overview docks (1512) and one where it floats (1280). Checks the canvas keeps
 * the window's right edge, the overview sits between the chat and the canvas
 * (docked: in the row; floating: over the chat's right edge, never over the
 * canvas), and the corner buttons sit over the overview's band, not on the
 * canvas's tab bar. Shoots each.
 *
 *   SHOT_DIR=… node tests/e2e/overview-canvas-order-look.mjs
 */
import path from 'node:path';
import { launchApp } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish, shotDir } = await launchApp('overview-canvas-order', {
  env: { PI_E2E_NO_SERVER: '1' },
});

const layout = () =>
  page.evaluate(() => {
    const box = (sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r === undefined
        ? null
        : { x: Math.round(r.x), right: Math.round(r.right), w: Math.round(r.width) };
    };
    return {
      win: window.innerWidth,
      placement: document
        .querySelector('[data-testid="overview-panel"]')
        ?.getAttribute('data-placement'),
      chat: box('.pd-main-surface'),
      overview: box('[data-testid="overview-panel"]'),
      canvas: box('[data-testid="canvas-tabs-panel"]'),
      cluster: box('.pd-topbar-right-cluster'),
    };
  });

try {
  await page.waitForSelector('[data-testid="overview-toggle"]', { timeout: 30_000 });
  await page.waitForFunction(() => typeof window.__pi_canvas === 'function', { timeout: 10_000 });
  for (const width of [1512, 1280]) {
    await page.setViewportSize({ width, height: 860 });
    await page.evaluate(() => window.__overview_store?.().getState().setOpen(false));
    await page.evaluate(() => {
      const c = window.__pi_canvas();
      if (c.getState().tabs.length === 0) c.openTab({ kind: 'browser', title: 'notes.md' });
    });
    await sleep(900);
    await page.evaluate(() => window.__overview_store?.().getState().setOpen(true));
    await sleep(900);
    const l = await layout();
    console.log(`  ${width}: ${JSON.stringify(l)}`);
    check(
      l.canvas !== null && Math.abs(l.canvas.right - l.win) <= 1,
      `${width}: the canvas keeps the right edge`,
    );
    check(
      l.overview !== null && l.canvas !== null && l.overview.right <= l.canvas.x + 1,
      `${width}: the overview is left of the canvas (${l.overview?.right} ≤ ${l.canvas?.x})`,
    );
    if (l.placement === 'dock') {
      check(
        l.chat !== null && l.overview !== null && Math.abs(l.chat.right - l.overview.x) <= 1,
        `${width}: docked straight after the chat`,
      );
    } else {
      check(
        l.chat !== null && l.overview !== null && Math.abs(l.overview.right - l.chat.right) <= 1,
        `${width}: floating over the chat's right edge`,
      );
    }
    check(
      l.cluster !== null && l.canvas !== null && l.cluster.right <= l.canvas.x + 1,
      `${width}: the corner buttons are not on the canvas (${l.cluster?.right} ≤ ${l.canvas?.x})`,
    );
    await page.mouse.move(10, 600);
    await page.screenshot({ path: path.join(shotDir, `${width}-${l.placement}.png`) });
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
