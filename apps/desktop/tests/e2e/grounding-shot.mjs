/**
 * A SCREENSHOT WITH ITS ANSWERS — for testing a model that locates things on a
 * screen (d1-2B's boxes, computer-use grounding). The app's own window, hidden,
 * no model, with the true rectangle of each control read from the DOM. Writes
 * <OUT>/window.png and <OUT>/truth.json: [{ ask, box: {left,top,right,bottom} }]
 * as fractions of the picture.
 *
 *   OUT=<dir> node tests/e2e/grounding-shot.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.OUT ?? '/tmp/grounding';
mkdirSync(OUT, { recursive: true });
const TARGETS = [
  ['[data-testid="new-chat"]', 'the New chat button'],
  ['[data-testid="composer-input"]', 'the message box where you type'],
  ['.pd-sidebar-footer-row', 'the account row at the bottom left'],
  ['[data-testid="composer-send"]', 'the send button'],
];
const { page, finish } = await launchApp('grounding-shot', {
  env: { HOME: probeHome('grounding-shot'), PI_E2E_NO_SERVER: '1' },
});
try {
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT, 'window.png') });
  const truth = await page.evaluate((targets) => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    return targets.flatMap(([sel, ask]) => {
      const el = document.querySelector(sel);
      if (el === null) return [];
      const r = el.getBoundingClientRect();
      return [
        { ask, box: { left: r.left / W, top: r.top / H, right: r.right / W, bottom: r.bottom / H } },
      ];
    });
  }, TARGETS);
  writeFileSync(path.join(OUT, 'truth.json'), JSON.stringify(truth, null, 1));
  console.log(`${truth.length} targets`);
} finally {
  await finish();
}
