/**
 * THE USER'S 2026-11-01 LIST, MEASURED. In one hidden window, no model: Settings over an
 * office tab, the drag regions against the controls in every open/closed state, the
 * project and model menus, a hovered tab beside the selected one, the sidebar's colours,
 * the canvas's reach with the sidebar closed, back and forward.
 *
 *   TAG=after DECK=<pptx> OUT=<dir> THEME=light|dark node tests/e2e/ui-pass-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const OUT = path.join(process.env.OUT ?? '/tmp/ui-pass', process.env.TAG ?? 'after');
mkdirSync(OUT, { recursive: true });
const DECK = process.env.DECK;
const { page, check, finish } = await launchApp('ui-pass-look', {
  env: { HOME: probeHome('ui-pass-look'), PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name) => page.screenshot({ path: path.join(OUT, `${THEME}-${name}.png`) });
const report = {};
let lastTab = null;
const viewShot = async (name) => {
  if (lastTab === null) return;
  const c = await page.evaluate((tabId) => window.piDesktop.invoke('office:capture', { tabId }), lastTab);
  if (c?.dataUrl) writeFileSync(path.join(OUT, `${THEME}-${name}.png`), Buffer.from(c.dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64'));
};
/** Every control on the top row that a live drag region lies across. */
const dragAudit = () =>
  page.evaluate(() => {
    const live = (e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none';
    };
    const drags = [...document.querySelectorAll('*')].filter(
      (e) => live(e) && getComputedStyle(e).webkitAppRegion === 'drag',
    );
    const controls = [
      ...document.querySelectorAll('button, [role="tab"], a, input'),
    ].filter((e) => live(e) && e.getBoundingClientRect().top < 60);
    const hits = [];
    for (const c of controls) {
      const a = c.getBoundingClientRect();
      for (const d of drags) {
        if (d.contains(c)) continue;
        const b = d.getBoundingClientRect();
        const over = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        if (over && getComputedStyle(c).webkitAppRegion !== 'no-drag') {
          hits.push(`${c.getAttribute('data-testid') || c.getAttribute('aria-label') || c.className} under ${d.className}`);
        }
      }
    }
    return { drags: drags.map((d) => d.className).slice(0, 8), hits: [...new Set(hits)].slice(0, 12) };
  });
try {
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_canvas === 'function', { timeout: 30_000 });
  await page.evaluate((t) => window.__pi_theme?.().setMode(t), THEME);
  await sleep(2000);
  report.dragOpen = await dragAudit();

  // Sidebar's words.
  report.sidebarText = await page.evaluate(() => {
    const out = {};
    for (const [k, sel] of [['row', '.pd-sidebar [data-testid="sidebar-identity"] ~ * button'], ['word', '.pd-wordmark']]) {
      const e = document.querySelector(sel);
      if (e) out[k] = getComputedStyle(e).color;
    }
    out.bg = getComputedStyle(document.querySelector('.pd-sidebar')).backgroundColor;
    return out;
  });

  // An office tab, then Settings over it: is the view lowered?
  if (DECK !== undefined) {
    const railWidth = () => page.evaluate(() => document.querySelector('.pd-canvas-rail')?.getBoundingClientRect().width ?? 0);
    await page.click('[data-testid="canvas-toggle"]').catch(() => undefined);
    await sleep(900);
    report.railOpened = await railWidth();
    const addTab = async (file) => {
      const tabId = await page.evaluate(
        ({ filePath, title }) => window.__pi_canvas().openTab({ kind: 'office', title, filePath }),
        { filePath: file, title: path.basename(file) },
      );
      await sleep(800);
      await page.evaluate(
        ({ tabId, filePath }) => window.piDesktop.invoke('office:create', { tabId, kind: 'slides', filePath }),
        { tabId, filePath: file },
      );
      return tabId;
    };
    await addTab(DECK);
    await sleep(800);
    lastTab = await addTab(DECK);
    await sleep(6000);
    await shot('canvas');
    report.dragCanvas = await dragAudit();
    await page.click('[data-testid="footer-settings"]');
    await sleep(1500);
    report.covered = await page.evaluate(() => !!document.querySelector('[role="dialog"][aria-modal="true"]'));
    report.railUnderSettings = await railWidth();
    await shot('settings-over-canvas');
    await page.keyboard.press('Escape');
    await sleep(800);
    report.railAfterSettings = await railWidth();
    report.settingsGone = await page.evaluate(() => !document.querySelector('[role="dialog"][aria-modal="true"]'));
  }

  // The tab strip: hover the neighbour of the selected tab, and look closely.
  const tabs = await page.$$('.pd-canvas-tab');
  if (tabs.length > 1) {
    const other = await page.$('.pd-canvas-tab:not([data-active])');
    await other?.hover();
    await sleep(400);
    const strip = await page.$('.pd-canvas-tabs');
    await strip?.screenshot({ path: path.join(OUT, `${THEME}-tabs-hover.png`), scale: 'device' });
  }

  // The project menu, with nothing to find.
  const chip = await page.$('.pd-project-chip');
  if (chip !== null) {
    await chip.click();
    await sleep(500);
    await shot('project-menu');
    report.projectMenu = await page.evaluate(() => {
      const m = document.querySelector('.pd-project-menu');
      return m ? { empty: !!m.querySelector('.pd-project-empty'), search: !!m.querySelector('.pd-project-search'), text: m.innerText.slice(0, 120) } : null;
    });
    await page.keyboard.press('Escape');
    await sleep(400);
    report.railAfterMenu = await page.evaluate(() => document.querySelector('.pd-canvas-rail')?.getBoundingClientRect().width ?? 0);
    if (report.railAfterMenu < 10) { await page.click('[data-testid="canvas-toggle"]').catch(() => undefined); await sleep(900); }
  }

  // The model menu, and a row's Download under the pointer.
  const opened = await page
    .click('.pd-composer button:has-text("Balanced")', { timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  if (opened) {
    await sleep(600);
    const row = await page.$('.pd-qm .pd-menu-item');
    await row?.hover();
    await sleep(400);
    await shot('model-menu');
    report.download = await page.evaluate(() => {
      const d = document.querySelector('.pd-qm-dl');
      if (!d) return null;
      const r = d.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    });
    await page.keyboard.press('Escape');
    await sleep(300);
  }

  // The sidebar closed: the canvas's reach, the drag strips, the slides on the left.
  await page.click('[data-testid="collapse-sidebar"]');
  await sleep(700);
  report.dragClosed = await dragAudit();
  report.railAfterCollapse = await page.evaluate(() => document.querySelector('.pd-canvas-rail')?.getBoundingClientRect().width ?? 0);
  report.handleThere = !!(await page.$('[data-testid="canvas-rail-handle"]'));
  const handle = await page.$('[data-testid="canvas-rail-handle"]');
  if (handle !== null) {
    const b = await handle.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + 200);
    await page.mouse.down();
    await page.mouse.move(100, b.y + 200, { steps: 10 });
    await page.mouse.up();
    await sleep(1500);
    report.canvasWide = await page.evaluate(() => Math.round(document.querySelector('.pd-canvas-rail')?.getBoundingClientRect().width ?? 0));
    await shot('canvas-wide');
    await sleep(1500);
    await viewShot('deck-wide');
  }
  await page.click('[data-testid="expand-sidebar"]');
  await sleep(700);
  report.canvasBack = await page.evaluate(() => Math.round(document.querySelector('.pd-canvas-rail')?.getBoundingClientRect().width ?? 0));

  // Back and forward.
  await page.evaluate(() => window.__app_nav?.().getState().navigate?.({ kind: 'view', view: 'scheduled' }));
  await sleep(800);
  report.nav1 = await page.evaluate(() => ({ back: !document.querySelector('[data-testid="nav-back"]').disabled, forward: !document.querySelector('[data-testid="nav-forward"]').disabled }));
  await page.click('[data-testid="nav-back"]');
  await sleep(800);
  report.nav2 = await page.evaluate(() => ({ back: !document.querySelector('[data-testid="nav-back"]').disabled, forward: !document.querySelector('[data-testid="nav-forward"]').disabled }));
  await shot('nav');

  console.log(JSON.stringify(report, null, 1));
  writeFileSync(path.join(OUT, `${THEME}-read.json`), JSON.stringify(report, null, 1));
  check((report.dragOpen?.hits ?? []).length === 0, `no control under a drag strip, sidebar open: ${report.dragOpen?.hits}`);
  check((report.dragClosed?.hits ?? []).length === 0, `no control under a drag strip, sidebar closed: ${report.dragClosed?.hits}`);
  check((report.dragCanvas?.hits ?? []).length === 0, `no control under a drag strip, canvas open: ${report.dragCanvas?.hits}`);
  check(report.projectMenu === undefined || report.projectMenu?.empty === false, 'no empty "No matching projects" row');
  check(Math.abs((report.canvasWide ?? 0) - 1008) < 4, `the canvas reaches 70% with the sidebar closed: ${report.canvasWide}`);
  check((report.canvasBack ?? 999) <= 760, `and comes back to 760 with it open: ${report.canvasBack}`);
  check(report.nav1?.back === true, 'Back is live after moving');
  check(report.nav2?.forward === true, 'Forward is live after going back');
} finally {
  await finish();
}
