/**
 * THE OVERVIEW BESIDE AN OPEN CANVAS (the user, 2026-10-19: "overview rail
 * breaks upon opening at the same time as canvas or maybe just browser … it
 * should just float above text if there's not enough room").
 *
 * Opens a browser tab in the canvas and the overview together, at a laptop
 * width, and samples every 50 ms for 2 s: the overview's placement, its width,
 * the chat column's width, the canvas rail's width. A placement that flips
 * back and forth, or a chat column squeezed below its minimum, is the break.
 * Shoots the settled window too.
 *
 *   OUT=… node tests/e2e/overview-canvas-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'overview-canvas-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish } = await launchApp('overview-canvas-look', {
  env: { PI_E2E_NO_SERVER: '1' },
});
const sample = () =>
  page.evaluate(() => {
    const ov = document.querySelector('[data-testid="overview-panel"]');
    const rail = document.querySelector('[data-testid="canvas-tabs-panel"]');
    const chat = document.querySelector('.pd-main-surface');
    return {
      t: Math.round(performance.now()),
      place: ov?.getAttribute('data-placement') ?? null,
      ovW: ov ? Math.round(ov.getBoundingClientRect().width) : 0,
      railW: rail ? Math.round(rail.getBoundingClientRect().width) : 0,
      chatW: chat ? Math.round(chat.getBoundingClientRect().width) : 0,
      ovRight: ov ? Math.round(ov.getBoundingClientRect().right) : 0,
      chatRight: chat ? Math.round(chat.getBoundingClientRect().right) : 0,
      docW: document.documentElement.scrollWidth,
      winW: window.innerWidth,
    };
  });
try {
  for (const width of [1280, 1100]) {
    await page.setViewportSize({ width, height: 820 });
    await page.waitForSelector('[data-testid="profile-button"]', { timeout: 20_000 });
    await page.evaluate(() => window.__overview_store?.().getState().setOpen(false));
    await sleep(500);
    // Both at once: a browser tab in the canvas, and the overview.
    await page.evaluate(() => {
      window.__pi_canvas?.().openTab({ kind: 'browser', title: 'New tab' });
      window.__overview_store?.().getState().setOpen(true);
    });
    const series = [];
    for (let i = 0; i < 40; i++) {
      series.push(await sample());
      await sleep(50);
    }
    const flips = series.filter((s, i) => i > 0 && s.place !== series[i - 1].place).length;
    const last = series.at(-1);
    console.log(`  ${width}px: placement flips ${flips}; settled ${JSON.stringify(last)}`);
    console.log(`    series: ${series.map((s) => `${s.place?.[0] ?? '-'}${s.chatW}`).join(' ')}`);
    writeFileSync(path.join(OUT, `both-${width}.png`), await page.screenshot());
    check(flips <= 1, `${width}px: the overview flipped dock/float ${flips} times`);
    check(
      last.docW <= last.winW + 1,
      `${width}px: the window overflows sideways (${last.docW} > ${last.winW})`,
    );
    check(
      last.place !== 'overlay' || last.ovRight <= last.chatRight + 1,
      `${width}px: the floating overview sits over the canvas (right ${last.ovRight} > chat ${last.chatRight})`,
    );
    check(
      last.place === 'overlay' || last.chatW >= 400,
      `${width}px: docked with the chat squeezed to ${last.chatW}px`,
    );
    // Close both again.
    await page.evaluate(() => {
      window.__overview_store?.().getState().setOpen(false);
      for (const t of window.__pi_canvas?.().getState().tabs ?? [])
        window.__pi_canvas().closeTab?.(t.id);
    });
    await sleep(800);
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
