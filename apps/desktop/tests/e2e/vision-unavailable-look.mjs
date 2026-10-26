/**
 * A VISION ROW UNDER A MODEL THAT CANNOT SEE — the user, 2026-10-25, of the
 * Overview's Vision row with its switch greyed: "why is the text and all not
 * greyed out also?"
 *
 * No model: main is made to broadcast the status a running Spark sends
 * (serving, no vision, blind because of the model) over the app's own event
 * channel, so the row is the real one fed the real shape. Shoots the Overview's
 * Vision row and the engine menu's, then the same under a model that sees, and
 * reads the icon's, the words' and the switch's opacity. Hidden window.
 *
 *   TAG=before|after THEME=light|dark node tests/e2e/vision-unavailable-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'vision-row-2026-10-25'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const home = probeHome('vision-unavailable-look');

const { app, page, check, finish } = await launchApp('vision-unavailable-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name, sel) => {
  const el = await page.$(sel);
  if (el !== null) await el.screenshot({ path: path.join(OUT, `${THEME}-${name}.png`) });
  return el !== null;
};
/** What main would broadcast for a running model, seeing or not. */
const broadcast = async (sees) => {
  const base = await page.evaluate(() => window.piDesktop.invoke('llm:get-status', undefined));
  const status = {
    ...base,
    serverRunning: true,
    phase: 'running',
    visionReady: sees,
    blindReason: sees ? undefined : 'model',
  };
  await app.evaluate(({ BrowserWindow }, s) => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('pi-desktop:event', { channel: 'llm:status', payload: s });
    }
  }, status);
  await sleep(400);
};
const read = (sel, parts) =>
  page.evaluate(
    ({ sel, parts }) => {
      const row = document.querySelector(sel);
      if (row === null) return null;
      const out = {};
      for (const [k, q] of Object.entries(parts)) {
        const el = row.querySelector(q);
        out[k] = el === null ? null : Number(getComputedStyle(el).opacity);
      }
      out.text = row.textContent;
      return out;
    },
    { sel, parts },
  );

try {
  await page.evaluate((t) => window.__pi_theme?.().setMode(t), THEME);
  await page.waitForSelector('[data-testid="overview-toggle"]', { timeout: 20_000 });
  await broadcast(false);
  if ((await page.$('[data-testid="overview-panel"][data-open="true"]')) === null) {
    await page.click('[data-testid="overview-toggle"]');
  }
  await page.waitForSelector('[data-testid="overview-vision"]', { timeout: 5000 });
  await sleep(500);
  const ov = '[data-testid="overview-vision"]';
  const ovParts = {
    icon: '.pd-overview-row-icon',
    main: '.pd-overview-row-main',
    switch: '.pd-switch',
  };
  await shot('overview-blind', ov);
  const blind = await read(ov, ovParts);

  await page.click('[data-testid="engine-menu-button"]');
  await page.waitForSelector('[data-testid="engine-vision"]', { timeout: 5000 });
  await sleep(400);
  const ev = '[data-testid="engine-vision"]';
  const evParts = { words: '.pd-engine-vision-text', switch: '.pd-switch' };
  await shot('engine-blind', ev);
  const engineBlind = await read(ev, evParts);
  await page.keyboard.press('Escape');
  await sleep(300);

  await broadcast(true);
  await shot('overview-sees', ov);
  const sees = await read(ov, ovParts);

  console.log(JSON.stringify({ blind, engineBlind, sees }));
  writeFileSync(
    path.join(OUT, `${THEME}-read.json`),
    JSON.stringify({ blind, engineBlind, sees }, null, 1),
  );
  check(/can.t see pictures/.test(blind?.text ?? ''), `the blind row says so: ${blind?.text}`);
  check(blind?.switch === 0.5, `the switch greys: ${blind?.switch}`);
  check(
    blind?.icon === 0.5 && blind?.main === 0.5,
    `the icon and both lines grey with it: icon ${blind?.icon} words ${blind?.main}`,
  );
  check(engineBlind?.words === 0.5, `the engine menu's row greys too: ${engineBlind?.words}`);
  check(
    sees?.icon === 1 && sees?.main === 1 && sees?.switch === 1,
    `under a model that sees, nothing is grey: ${JSON.stringify(sees)}`,
  );
} finally {
  await finish();
}
