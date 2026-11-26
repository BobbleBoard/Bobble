/**
 * THE PERMISSION MODE IN THE BOTTOM BAR, LOOKED AT (the user, 2026-11-23: like Claude's
 * menu, Auto · Manual · Accept edits · Plan · Bypass, numbered, one line each).
 *
 * Shot: the ledge with its chip; the menu open; after pressing 4 (Plan) the chip
 * says so and the setting holds it (read back from main, which clamps unknown modes:
 * an old main build turns "plan" back into "reviewer"). Light and dark.
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/permission-menu-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'permission-menu-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Which row's number to press: 4 (Plan) by default; 2 (Manual) against a main that predates the new modes. */
const PICK = Number(process.env.PICK ?? 4);
const WANT = {
  1: ['Auto', 'reviewer'],
  2: ['Manual', 'review-all'],
  3: ['Accept edits', 'accept-edits'],
  4: ['Plan', 'plan'],
  5: ['Bypass', 'bypass'],
}[PICK];

const { page, check, finish } = await launchApp('permission-menu-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const setMode = (m) =>
  page.evaluate((mode) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', mode);
  }, m);
const clip = () =>
  page.evaluate(() => {
    const r = document.querySelector('.pd-composer-root')?.getBoundingClientRect();
    return r ? { x: r.x - 20, y: r.y - 300, width: r.width + 40, height: r.height + 320 } : null;
  });
const shot = async (name) => {
  await sleep(450);
  const c = await clip();
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-${name}.png`),
    ...(c ? { clip: c } : {}),
  });
};

try {
  await page.setViewportSize({ width: 1280, height: 820 });
  await setMode('light');
  await sleep(800);
  await shot('1-ledge-light');
  const chip = await page.$('[data-testid="composer-permission"]');
  if (LABEL !== 'after' || chip === null) {
    check(LABEL !== 'after', 'the permission chip is in the ledge');
  } else {
    await chip.click();
    await sleep(500);
    const rows = await page.evaluate(() =>
      [
        ...document.querySelectorAll('[data-testid="composer-permission-menu"] [role="menuitem"]'),
      ].map((e) => e.textContent?.replace(/\s+/g, ' ').trim()),
    );
    console.log('rows', JSON.stringify(rows));
    check(rows.length === 5, `five modes (${rows.length})`);
    await shot('2-menu-light');
    await setMode('dark');
    await shot('3-menu-dark');
    await setMode('light');
    // Its number picks a row while the menu is open.
    await page.keyboard.press(String(PICK));
    await sleep(900);
    const after = await page.evaluate(() => ({
      chip: document.querySelector('[data-testid="composer-permission"]')?.textContent?.trim(),
      setting: window.__settings_store?.().getState().settings.permissionMode,
    }));
    console.log(`after ${PICK}`, JSON.stringify(after));
    await shot(`4-picked-${WANT[1]}-light`);
    check(
      after.chip === WANT[0] && after.setting === WANT[1],
      `${PICK} picks ${WANT[0]} and it holds (${JSON.stringify(after)})`,
    );
    // And back to Auto, so nothing else is left in a mode.
    await page.click('[data-testid="composer-permission"]');
    await sleep(300);
    await page.keyboard.press('1');
    await sleep(600);
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
