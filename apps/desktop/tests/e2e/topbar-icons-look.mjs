/**
 * CANDIDATES: the top bar's right-hand icons (the user, 2026-10-18).
 *
 * The overview's list icon and Advanced parameters' sliders read as the same
 * mark side by side. The user likes the sliders, asks for a new overview icon,
 * a divider between groups, and somewhere Advanced parameters belongs. This
 * shoots the REAL app, power mode, with the candidates laid over it in the DOM
 * (icons from the app's own set, @hugeicons/core-free-icons):
 *   glyphs.png   six overview glyphs beside the sliders and the canvas icon
 *   a-today      as it is
 *   b-divider    sliders | overview canvas (tuning, then the two side panels)
 *   c-by-model   sliders beside the running model's chip at the top-left
 *   d-in-panel   sliders gone from the bar: a "Model settings" row in the
 *                overview's Environment card opens the same panel
 *
 *   OUT=… node tests/e2e/topbar-icons-look.mjs
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const require = createRequire(new URL('../../../../packages/ui/package.json', import.meta.url));
const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'topbar-icons-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const inner = (name) => {
  const mod = require(`@hugeicons/core-free-icons/${name}`);
  const data = mod.default ?? mod;
  return data
    .map(([tag, attrs]) => {
      const a = Object.entries(attrs)
        .filter(
          ([k, v]) =>
            k !== 'key' && k !== 'strokeWidth' && !(k === 'stroke' && v === 'currentColor'),
        )
        .map(([k, v]) => `${kebab(k)}="${v}"`)
        .join(' ');
      return `<${tag} ${a}/>`;
    })
    .join('');
};
const GLYPHS = [
  ['DashboardSquare02Icon', 'Tiles'],
  ['DashboardSquare01Icon', 'Tiles, uneven'],
  ['InformationCircleIcon', 'Info'],
  ['DashboardSpeed01Icon', 'Gauge'],
  ['ChartRingIcon', 'Ring'],
  ['Radar01Icon', 'Radar'],
];
const ICONS = Object.fromEntries(GLYPHS.map(([n]) => [n, inner(n)]));
const PICK = 'DashboardSquare02Icon';

const { page, check, finish } = await launchApp('topbar-icons-look', {
  env: { PI_E2E_NO_SERVER: '1' },
});
try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('[data-testid="profile-button"]', { timeout: 20_000 });
  await page.evaluate(() => window.__settings_store?.().getState().update({ userMode: 'power' }));
  await page.evaluate(() => {
    const st = window.__pi_store?.().getState();
    st?.appendUser('How often should I water the juniper?');
    st?.appendAssistantText('Junipers want the soil to **almost** dry between waterings.');
  });
  await page.waitForSelector('[data-testid="advanced-params-toggle"]', { timeout: 10_000 });
  await sleep(600);
  const bar = { x: 0, y: 0, width: 1440, height: 56 };
  const right = { x: 1180, y: 0, width: 260, height: 56 };

  // Six glyphs beside the sliders and the canvas icon, zoomed.
  const tiles = [];
  for (const [name, label] of GLYPHS) {
    await page.evaluate((svg) => {
      const s = document.querySelector('[data-testid="overview-toggle"] svg');
      if (s) s.innerHTML = svg;
    }, ICONS[name]);
    await sleep(150);
    const buf = await page.screenshot({ clip: right, scale: 'device' });
    writeFileSync(path.join(OUT, `glyph-${name}.png`), buf);
    tiles.push([name, label]);
  }
  check(tiles.length === GLYPHS.length, 'glyph shots missing');

  const reset = () =>
    page.evaluate(() => {
      for (const e of document.querySelectorAll('[data-probe]')) e.remove();
    });
  const swapOverview = (svg) =>
    page.evaluate((s) => {
      const el = document.querySelector('[data-testid="overview-toggle"] svg');
      if (el) el.innerHTML = s;
    }, svg);

  // A: today — reload the real icon by remount: just shoot before any swap? Re-render it.
  await page.reload();
  await page.waitForSelector('[data-testid="advanced-params-toggle"]', { timeout: 20_000 });
  await page.evaluate(() => {
    const st = window.__pi_store?.().getState();
    st?.appendUser('How often should I water the juniper?');
    st?.appendAssistantText('Junipers want the soil to **almost** dry between waterings.');
  });
  await sleep(800);
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(300);
    writeFileSync(path.join(OUT, `a-today-${mode}.png`), await page.screenshot({ clip: bar }));
  }

  // B: sliders | overview canvas.
  await swapOverview(ICONS[PICK]);
  await page.evaluate(() => {
    const ov = document.querySelector('[data-testid="overview-toggle"]');
    const adv = document.querySelector('[data-testid="advanced-params-toggle"]');
    const cluster = ov?.closest('.pd-topbar-right-cluster');
    if (!ov || !adv || !cluster) return;
    const advWrap = adv.parentElement === cluster ? adv : adv;
    cluster.insertBefore(advWrap, cluster.firstChild);
    const rule = document.createElement('span');
    rule.dataset.probe = '1';
    rule.style.cssText =
      'width:1px;height:18px;background:var(--pd-border-default);margin:0 2px;flex:none';
    cluster.insertBefore(rule, advWrap.nextSibling);
  });
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(300);
    writeFileSync(path.join(OUT, `b-divider-${mode}.png`), await page.screenshot({ clip: bar }));
  }

  // C: sliders beside the model chip, top-left.
  await reset();
  await page.evaluate(() => {
    const adv = document.querySelector('[data-testid="advanced-params-toggle"]');
    const chip = document.querySelector('[aria-label="Engines and speed"]');
    const host = chip?.parentElement;
    if (!adv || !host) return;
    host.insertBefore(adv, chip.nextSibling);
    adv.style.marginLeft = '2px';
  });
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(300);
    writeFileSync(path.join(OUT, `c-by-model-${mode}.png`), await page.screenshot({ clip: bar }));
  }

  // D: a "Model settings" row in the overview's Environment card.
  await page.evaluate(() => {
    const adv = document.querySelector('[data-testid="advanced-params-toggle"]');
    if (adv) adv.style.display = 'none';
    window.__overview_store?.().getState().setOpen(true);
  });
  await sleep(900);
  await page.evaluate((svg) => {
    const row = document.querySelector('[data-testid="overview-vision"]');
    if (!row) return;
    const rows = row.parentElement;
    const clone = document.createElement('div');
    clone.dataset.probe = '1';
    clone.className = 'pd-overview-row pd-overview-row--control';
    clone.innerHTML = `<span class="pd-overview-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">${svg}</svg></span><span class="pd-overview-row-main"><span class="pd-overview-row-line"><span class="pd-overview-row-text">Model settings</span><span class="pd-overview-row-side">›</span></span><span class="pd-overview-row-sub">Temperature, sampling and reasoning</span></span>`;
    rows.insertBefore(clone, rows.firstChild);
  }, inner('SlidersHorizontalIcon'));
  await sleep(300);
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(300);
    writeFileSync(
      path.join(OUT, `d-in-panel-${mode}.png`),
      await page.screenshot({ clip: { x: 1040, y: 0, width: 400, height: 520 } }),
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
