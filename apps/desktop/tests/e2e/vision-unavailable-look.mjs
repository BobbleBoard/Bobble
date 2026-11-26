/**
 * A VISION ROW UNDER A MODEL THAT CANNOT SEE — the user, 2026-10-25, of the
 * Overview's Vision row with its switch greyed: "why is the text and all not
 * greyed out also?"
 *
 * No model: main is made to broadcast the status a running Spark sends
 * (serving, no vision, blind because of the model) over the app's own event
 * channel, so the row is the real one fed the real shape. Shoots the engine
 * menu's Vision row (the Overview's was removed, 2026-11-25), then the same under
 * a model that sees, and reads the words' and the switch's opacity. Hidden window.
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
  /* The Overview's Vision row is gone (the user, 2026-11-23: "they aren't useful");
     the engine menu's row is where the switch lives now, so that is what this checks. */
  await page.waitForSelector('[data-testid="engine-menu-button"]', { timeout: 20_000 });
  await broadcast(false);
  const ev = '[data-testid="engine-vision"]';
  const evParts = { words: '.pd-engine-vision-text', switch: '.pd-switch' };
  const readEngine = async (label) => {
    await page.click('[data-testid="engine-menu-button"]');
    await page.waitForSelector(ev, { timeout: 5000 });
    await sleep(400);
    await shot(label, ev);
    const r = await read(ev, evParts);
    await page.keyboard.press('Escape');
    await sleep(300);
    return r;
  };
  const engineBlind = await readEngine('engine-blind');
  await broadcast(true);
  const engineSees = await readEngine('engine-sees');
  check(
    (await page.$('[data-testid="overview-vision"]')) === null,
    'the Overview has no Vision row',
  );

  console.log(JSON.stringify({ engineBlind, engineSees }));
  writeFileSync(
    path.join(OUT, `${THEME}-read.json`),
    JSON.stringify({ engineBlind, engineSees }, null, 1),
  );
  check(engineBlind?.words === 0.5, `the engine menu's row greys: ${engineBlind?.words}`);
  check(
    engineSees?.words === 1 && engineSees?.switch === 1,
    `under a model that sees, nothing is grey: ${JSON.stringify(engineSees)}`,
  );
} finally {
  await finish();
}
