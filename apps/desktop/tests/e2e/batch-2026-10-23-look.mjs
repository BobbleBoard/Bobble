/**
 * THE 2026-10-22 UI BATCH, LOOKED AT — each change on screen, with the
 * invariant it promises checked in the page rather than read off the code.
 *
 *   1. the canvas tab strip runs into the + button with a FADE (the user: "that
 *      border in the canvas from the tabs to + button needs to be a fade,
 *      absolutely no hard cutoff") — a long tab title, the end fade mounted,
 *      the strip's right end photographed at 4x;
 *   2. the engine menu's Low power switch (the user: "low power mode should be
 *      easily toggleable from the gpu icon") — on, flipped off, the setting;
 *   3. Settings → Appearance → Motion (the snappy trial) — the attribute on
 *      <html>, a button's real transition duration under Snappy and Standard;
 *   4. Connectors → Google: the official G, the name "Google", the accounts
 *      list with Add account; switching Google on leaves Apple apps OFF;
 *   5. the first-run card names Spark-X2.6 4B, the new fast default.
 *
 * Headless (harness.mjs), a throwaway HOME, the mock pi, no model server.
 *
 *   pnpm build && SHOT_DIR=<dir> node tests/e2e/batch-2026-10-23-look.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = probeHome('batch-look');
const { page, check, shot, shotDir, finish } = await launchApp('batch-2026-10-23-look', {
  env: {
    HOME: home,
    PI_E2E_NO_SERVER: '1',
    // What Mail would answer: a Google account added in Internet Accounts.
    PI_E2E_GOOGLE_ACCOUNT: 'you@gmail.com',
  },
});
const cdp = await page.context().newCDPSession(page);
async function crop(name, box, scale = 4) {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: { ...box, scale },
    captureBeyondViewport: false,
  });
  writeFileSync(path.join(shotDir, `${name}.png`), Buffer.from(data, 'base64'));
}
const settingsFile = path.join(home, '.bobble', 'settings.json');
const settings = () => {
  try {
    return JSON.parse(readFileSync(settingsFile, 'utf8'));
  } catch {
    return {};
  }
};
const report = {};

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });

  // ── 5. the first-run card ────────────────────────────────────────────────
  const first = await page
    .waitForSelector('[data-testid="first-model-card"]', { timeout: 8000 })
    .then((el) => el.textContent())
    .catch(() => null);
  report.firstCard = first;
  check(first !== null && /Spark-X2\.6 4B/.test(first), `first-run card: ${first}`);
  await shot('5-first-model-card');

  // ── 1. the canvas tab strip's end ────────────────────────────────────────
  await page.waitForFunction(() => typeof window.__pi_canvas === 'function', { timeout: 8000 });
  // Enough tabs that the strip cannot show them all: the case the user saw,
  // the last one running into the + button.
  await page.evaluate(() => {
    const c = window.__pi_canvas();
    for (const t of ['Activity', 'notes.md', 'chart.svg', 'brief.txt'])
      c.openTab({ kind: 'browser', title: t });
    c.openTab({
      kind: 'browser',
      title: 'solar-power-decade-presentation-final.pptx',
      subtitle: 'a 4-slide deck about the growth of solar power',
    });
    // The first tab selected, so the strip is scrolled to its start and its
    // end is hidden behind the + button.
    c.focusTab(c.getState().tabs[0].id);
  });
  await sleep(1500);
  const strip = await page.evaluate(() => {
    const list = document.querySelector('.pd-canvas-tablist');
    const plus = document.querySelector(
      '.pd-canvas-tabbar [aria-label*="New tab"], .pd-canvas-tabbar [data-testid*="new-tab"]',
    );
    const bar = document.querySelector('.pd-canvas-tabbar');
    const r = (el) => (el ? el.getBoundingClientRect().toJSON() : null);
    return {
      overflowing: list ? list.scrollWidth > list.clientWidth + 1 : null,
      endFade: document.querySelector('.pd-canvas-tabfade--end') !== null,
      list: r(list),
      plus: r(plus),
      bar: r(bar),
    };
  });
  report.strip = strip;
  check(strip.bar !== null, 'no canvas tab bar');
  check(strip.overflowing === true, 'the probe meant the strip to overflow and it did not');
  check(strip.endFade, 'the tab list is clipped at the + button with no end fade');
  await shot('1-canvas-strip');
  if (strip.bar !== null && strip.list !== null) {
    const x = Math.max(strip.bar.x, strip.list.x + strip.list.width - 150);
    await crop('1-canvas-strip-end-x4', {
      x,
      y: strip.bar.y,
      width: Math.min(260, strip.bar.x + strip.bar.width - x),
      height: strip.bar.height + 6,
    });
  }
  // The last tab, scrolled to: its own right edge and flare against the +.
  await page.evaluate(() => {
    const c = window.__pi_canvas();
    const tabs = c.getState().tabs;
    c.focusTab(tabs[tabs.length - 1].id);
  });
  await sleep(1000);
  if (strip.bar !== null && strip.list !== null) {
    const x = Math.max(strip.bar.x, strip.list.x + strip.list.width - 150);
    await crop('1-canvas-strip-last-tab-x4', {
      x,
      y: strip.bar.y,
      width: Math.min(260, strip.bar.x + strip.bar.width - x),
      height: strip.bar.height + 6,
    });
  }
  await page.evaluate(() => window.__pi_canvas().reset());
  await sleep(600);

  // ── 2. the engine menu's Low power switch ────────────────────────────────
  await page.click('[data-testid="engine-menu-button"]');
  await page.waitForSelector('[data-testid="engine-low-power"]', { timeout: 8000 });
  await sleep(400);
  const lowBefore = await page.getAttribute('[data-testid="engine-low-power"]', 'data-on');
  await shot('2-engine-menu-low-power-on');
  await page.click('[data-testid="engine-low-power-switch"]');
  await sleep(800);
  const lowAfter = await page.getAttribute('[data-testid="engine-low-power"]', 'data-on');
  report.lowPower = { before: lowBefore, after: lowAfter, setting: settings().powerMode };
  check(lowBefore === 'yes', `low power should start on (default), was ${lowBefore}`);
  check(
    lowAfter === 'no' && settings().powerMode === 'auto',
    `flip: ${JSON.stringify(report.lowPower)}`,
  );
  await shot('2-engine-menu-low-power-off');
  await page.click('[data-testid="engine-low-power-switch"]');
  await sleep(500);
  await page.keyboard.press('Escape');
  await sleep(300);

  // ── 3. motion ─────────────────────────────────────────────────────────────
  const motionNow = async () =>
    page.evaluate(() => {
      const probe = document.createElement('button');
      probe.className = 'pd-btn';
      document.body.append(probe);
      const cs = getComputedStyle(probe);
      const out = {
        attr: document.documentElement.getAttribute('data-motion'),
        base: getComputedStyle(document.documentElement)
          .getPropertyValue('--pd-duration-base')
          .trim(),
        press: getComputedStyle(document.documentElement)
          .getPropertyValue('--pd-press-scale')
          .trim(),
        lift: getComputedStyle(document.documentElement).getPropertyValue('--pd-hover-lift').trim(),
        buttonTransition: cs.transitionDuration,
      };
      probe.remove();
      return out;
    });
  report.motionSnappy = await motionNow();
  check(report.motionSnappy.attr === 'snappy', `data-motion: ${report.motionSnappy.attr}`);
  check(report.motionSnappy.base === '90ms', `snappy base duration: ${report.motionSnappy.base}`);
  await page.click('[data-testid="profile-button"]');
  await page.click('[data-testid="open-settings"]');
  await page.click('[data-testid="settings-nav-appearance"]');
  await page.waitForSelector('[data-testid="settings-motion"]', { timeout: 8000 });
  await sleep(400);
  await shot('3-settings-motion-snappy');
  await page.click('[data-testid="settings-motion"] >> text=Standard');
  await sleep(800);
  report.motionStandard = await motionNow();
  check(
    report.motionStandard.attr === 'standard',
    `data-motion after Standard: ${report.motionStandard.attr}`,
  );
  check(
    report.motionStandard.base !== '90ms',
    `standard base duration: ${report.motionStandard.base}`,
  );
  await shot('3-settings-motion-standard');
  await page.click('[data-testid="settings-motion"] >> text=Snappy');
  await sleep(500);
  await page.click('[data-testid="settings-back"]').catch(() => page.keyboard.press('Escape'));
  await sleep(500);

  // ── 4. the Google connector ──────────────────────────────────────────────
  await page.click('[data-testid="nav-connectors"]');
  await page.waitForSelector('[data-testid="connectors-search"]', { timeout: 10_000 });
  await page.fill('[data-testid="connectors-search"]', 'Google');
  await sleep(800);
  const card = await page.$('[data-testid="connector-card-google-workspace"]');
  check(card !== null, 'no Google card');
  await shot('4-connectors-google-card');
  await card?.click();
  await page.waitForSelector('[data-testid="connector-detail-status"]', { timeout: 10_000 });
  await sleep(500);
  // Switch it on from the page's own switch.
  const name = await page.textContent('.pdc-detail-name');
  report.googleName = name;
  check(name?.trim() === 'Google', `the connector is called "${name}"`);
  const sw = await page.$('.pdc-detail-actions [role="switch"]');
  if (sw !== null && (await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  await page.waitForSelector('[data-testid="google-accounts"]', { timeout: 8000 });
  await page.waitForSelector('[data-testid="google-account"]', { timeout: 8000 }).catch(() => null);
  await sleep(600);
  const accounts = await page.$$eval('[data-testid="google-account"]', (els) =>
    els.map((e) => e.getAttribute('data-address')),
  );
  report.googleAccounts = accounts;
  check(accounts.includes('you@gmail.com'), `accounts listed: ${JSON.stringify(accounts)}`);
  check((await page.$('[data-testid="google-add-account"]')) !== null, 'no Add account button');
  const s = settings();
  report.appleAfterGoogle = s.appleApps;
  check(s.googleWorkspace?.enabled === true, 'Google did not switch on');
  check(
    s.appleApps?.enabled !== true,
    `Google switched Apple apps on: ${JSON.stringify(s.appleApps)}`,
  );
  await shot('4-connectors-google-detail');
  const mark = await page.$('.pdc-detail-head svg');
  if (mark !== null) {
    const b = await mark.boundingBox();
    if (b !== null)
      await crop('4-google-mark-x4', {
        x: b.x - 4,
        y: b.y - 4,
        width: b.width + 8,
        height: b.height + 8,
      });
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  writeFileSync(path.join(shotDir, 'report.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
  await finish();
}
