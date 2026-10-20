/**
 * THE TRAY BUTTON SAYS HOW FAR (state/tray-progress.ts).
 *
 * The user (2026-10-19): downloads "need to have the indication now … some
 * sort of universal 'status' button at the top". The button beside the
 * sidebar toggle draws a ring: filling with a download's progress, turning for
 * a load with no estimate. This seeds a download at 25%, then 70%, then a load
 * with no estimate, and shoots the corner in light and dark, zoomed. It asserts
 * the ring's state and its percent in the button's label.
 *
 *   OUT=… node tests/e2e/tray-ring-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'tray-ring-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GIB = 1024 ** 3;
const { page, check, finish } = await launchApp('tray-ring-look', {
  env: { PI_E2E_NO_SERVER: '1' },
});
const corner = { x: 0, y: 0, width: 420, height: 48 };
const seed = (fraction) =>
  page.evaluate(
    ({ GIB, fraction }) =>
      window
        .__llm_store()
        .getState()
        .applyDownloadProgress({
          modelId: 'qwen3.5-4b-mtp',
          file: 'Qwen3.5-4B-Q8_0.gguf',
          received: fraction * 4.8 * GIB,
          total: 4.8 * GIB,
          fraction,
          fileIndex: 0,
          fileCount: 1,
          jobReceived: fraction * 4.8 * GIB,
          jobTotal: 4.8 * GIB,
        }),
    { GIB, fraction },
  );
const read = () =>
  page.evaluate(() => {
    const b = document.querySelector('[data-testid="task-tray"]');
    return b
      ? {
          progress: b.getAttribute('data-progress'),
          label: b.getAttribute('aria-label'),
          title: b.getAttribute('title'),
        }
      : null;
  });
try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('[data-testid="profile-button"]', { timeout: 20_000 });
  for (const [f, name] of [
    [0.25, 'download-25'],
    [0.7, 'download-70'],
  ]) {
    await seed(f);
    await sleep(700);
    const r = await read();
    console.log(`  ${name}:`, JSON.stringify(r));
    check(
      r?.progress === 'fraction' && r.label?.includes(`${Math.round(f * 100)}%`),
      `${name}: the ring does not show ${f * 100}%`,
    );
    for (const mode of ['light', 'dark']) {
      await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
      await sleep(300);
      writeFileSync(
        path.join(OUT, `${name}-${mode}.png`),
        await page.screenshot({ clip: corner, scale: 'device' }),
      );
    }
  }
  // A load with no estimate: the ring turns.
  await page.evaluate(() => {
    const llm = window.__llm_store();
    const st = llm.getState();
    st.clearDownload?.();
    llm.setState({
      download: null,
      status: {
        ...st.status,
        phase: 'starting',
        loading: { modelId: 'qwen3.5-4b-mtp', startedAt: Date.now() },
      },
    });
  });
  await sleep(700);
  const busy = await read();
  console.log('  loading:', JSON.stringify(busy));
  check(
    busy?.progress === 'busy' || busy?.progress === 'fraction',
    'a load does not show on the button',
  );
  writeFileSync(
    path.join(OUT, 'loading-dark.png'),
    await page.screenshot({ clip: corner, scale: 'device' }),
  );
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
