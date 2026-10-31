/**
 * THE SIDEBAR'S MATERIAL, IN A REAL WINDOW. A page screenshot composites a
 * transparent body over nothing, so vibrancy can only be seen in the window
 * itself: this shows the app (inactive, never taking focus), seeds a chat, and
 * waits for `screencapture -l` from outside. No model.
 *
 *   PI_E2E_HEADED=1 THEME=light|dark HOLD_MS=9000 node tests/e2e/vibrancy-look.mjs
 */
import { launchApp, probeHome } from './harness.mjs';

const THEME = process.env.THEME === 'dark' ? 'dark' : 'light';
const { page, finish } = await launchApp('vibrancy-look', {
  env: { HOME: probeHome('vibrancy-look'), PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.evaluate((t) => window.__pi_theme?.().setMode(t), THEME);
  await page.evaluate(() => {
    const pi = window.__pi_store().getState();
    pi.appendUser('Can a compound system shorten an adult eye by 1.5 mm?');
    pi.appendAssistantText('No such system exists. What works is **refractive correction**.');
  });
  console.log('READY', THEME);
  await new Promise((r) => setTimeout(r, Number(process.env.HOLD_MS ?? 9000)));
} finally {
  await finish();
}
