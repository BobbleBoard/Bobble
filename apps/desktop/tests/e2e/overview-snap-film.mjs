/**
 * THE CORNER BUTTONS, FILMED (the user, 2026-10-22: "clicking show overview
 * button seems to sometimes snap buttons in the top right around before
 * sliding them back").
 *
 * overview-toggle-snap-probe.mjs samples from page script and saw nothing,
 * because a page script runs on the main thread: it reads layout and the
 * cluster's transform at the same instant. What the user SEES is the
 * compositor's frame. The cluster is held in the corner by a transform (a
 * compositor animation) while the panel opens by its width (a main-thread
 * one); when the main thread is busy — the overview's cards mounting with a
 * real chat — the two drift apart on screen.
 *
 * So this films the window with the DevTools screencast (composited frames)
 * while the main thread is held for BUSY_MS after the click, and writes each
 * frame's top-right band to disk for overview-snap-measure.py.
 *
 *   BUSY_MS=150 OUT=… node tests/e2e/overview-snap-film.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'overview-snap-2026-10-22', 'film');
const BUSY_MS = Number(process.env.BUSY_MS ?? 150);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish } = await launchApp('overview-snap-film', {
  env: { PI_E2E_NO_SERVER: '1' },
});

try {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForSelector('[data-testid="overview-toggle"]', { timeout: 30_000 });
  await page.evaluate(() => {
    window.__overview_store?.().getState().setOpen(false);
    const st = window.__pi_store?.().getState();
    st?.appendUser('Tell me about junipers.');
    st?.appendAssistantText('Junipers like dry soil and bright light. '.repeat(20));
  });
  await sleep(800);
  const cdp = await page.context().newCDPSession(page);
  for (const step of ['open', 'close']) {
    const frames = [];
    cdp.on('Page.screencastFrame', async (f) => {
      frames.push({ t: f.metadata.timestamp, data: f.data });
      await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
    await sleep(300);
    // The click, then the main thread held, as a heavy first mount would.
    await page.evaluate((busy) => {
      document.querySelector('[data-testid="overview-toggle"]')?.click();
      requestAnimationFrame(() => {
        const end = performance.now() + busy;
        while (performance.now() < end) {
          /* busy */
        }
      });
    }, BUSY_MS);
    await sleep(900);
    await cdp.send('Page.stopScreencast');
    cdp.removeAllListeners('Page.screencastFrame');
    const t0 = frames[0]?.t ?? 0;
    frames.forEach((f, i) => {
      const ms = Math.round((f.t - t0) * 1000);
      writeFileSync(
        path.join(OUT, `${step}-${String(i).padStart(3, '0')}-${ms}ms.png`),
        Buffer.from(f.data, 'base64'),
      );
    });
    console.log(`  ${step}: ${frames.length} frames`);
    check(frames.length > 3, `${step}: only ${frames.length} frames filmed`);
    await sleep(600);
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
