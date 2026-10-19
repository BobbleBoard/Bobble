/**
 * LIGHT ⇄ DARK ON THE GENERATION'S EXIT: the window as it was, swept away
 * along the loader's diagonal over the new theme (src/chat/theme-cascade.ts).
 * Flips the theme from the profile menu on a seeded chat and shoots the sweep
 * frame by frame; asserts the cascade canvas runs and then leaves.
 *
 *   OUT=… node tests/e2e/theme-cascade-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'theme-cascade-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish } = await launchApp('theme-cascade-look', {
  env: { PI_E2E_NO_SERVER: '1' },
});
try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('[data-testid="profile-button"]', { timeout: 20_000 });
  await page.evaluate(() => {
    const st = window.__pi_store?.().getState();
    st?.appendUser('How often should I water the juniper?');
    st?.appendAssistantText(
      'Junipers want the soil to **almost** dry between waterings.\n\n- Spring: every 2–3 days\n- Summer: daily\n- Winter: weekly',
    );
  });
  await sleep(800);
  for (const pass of ['to-other', 'and-back']) {
    await page.click('[data-testid="profile-button"]');
    await sleep(400);
    const before = await page.evaluate(() => document.documentElement.getAttribute('data-mode'));
    await page.click('[data-testid="toggle-mode"]');
    let sawCanvas = false;
    const t0 = Date.now();
    for (let i = 0; i < 8; i++) {
      await sleep(130);
      const on = await page.evaluate(
        () => document.querySelector('[data-testid="theme-cascade"]') !== null,
      );
      sawCanvas ||= on;
      writeFileSync(
        path.join(OUT, `${pass}-${String(Date.now() - t0).padStart(4, '0')}ms.png`),
        await page.screenshot(),
      );
    }
    await sleep(900);
    const after = await page.evaluate(() => document.documentElement.getAttribute('data-mode'));
    const gone = await page.evaluate(
      () => document.querySelector('[data-testid="theme-cascade"]') === null,
    );
    console.log(
      `  ${pass}: ${before} → ${after}; cascade ran: ${sawCanvas}; cleared after: ${gone}`,
    );
    check(before !== after, `${pass}: the theme did not change`);
    check(sawCanvas, `${pass}: the cascade never ran`);
    check(gone, `${pass}: the cascade canvas stayed`);
    await page.keyboard.press('Escape');
    await sleep(300);
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
