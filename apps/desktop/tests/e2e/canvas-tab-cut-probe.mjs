/**
 * THE CANVAS TAB STRIP'S END, AGAIN — the user, 2026-10-25, watching corp run 7:
 * "why has the hard cutoff here made a return". The strip showed the contract
 * file, Subagents and `sales_viewer.py` (subtitle "Sales CSV V…"), the last
 * one cut flat at the + button with no fade and no close button.
 *
 * Opens those three tabs, the last one selected, and reads the strip in every
 * state the run went through: the subtitle arriving after the tab (a present
 * sets it later), the window narrower and wider, the Overview opened and closed
 * beside it. In each: is any tab past the strip's right edge, and if so, is the
 * end fade there? Frames of the strip's end at 3x.
 *
 * And the same run's file picker (the folder button over a file): "this
 * rendering below the chat area is also unacceptable" — in a narrow canvas it
 * hung past the canvas's left edge and was cut there. The canvas is dragged to
 * its narrowest, the picker opened, and its box read against the canvas's.
 * Hidden window, no model.
 *
 *   TAG=before|after node tests/e2e/canvas-tab-cut-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'canvas-tab-cut-2026-10-25'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const home = probeHome('canvas-tab-cut');
const { page, check, finish } = await launchApp('canvas-tab-cut', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  colorScheme: 'dark',
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cdp = await page.context().newCDPSession(page);
const crop = async (name) => {
  const box = await page.evaluate(() => {
    const bar = document.querySelector('.pd-canvas-tabbar');
    return bar === null ? null : bar.getBoundingClientRect().toJSON();
  });
  if (box === null) return;
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: box.x, y: box.y, width: box.width, height: box.height + 4, scale: 3 },
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};
/** The strip, read: what is past its right edge and whether the end fade is up. */
const read = () =>
  page.evaluate(() => {
    const list = document.querySelector('.pd-canvas-tablist');
    if (list === null) return null;
    const lr = list.getBoundingClientRect();
    const style = getComputedStyle(list);
    // The visible right edge: the box less its padding (where the flare room is).
    const right = lr.right - Number.parseFloat(style.paddingRight);
    const tabs = [...list.querySelectorAll('.pd-canvas-tab')].map((t) => {
      const r = t.getBoundingClientRect();
      return {
        title: t.querySelector('.pd-canvas-tab-label')?.textContent ?? '',
        right: Math.round(r.right),
        past: Math.round(r.right - lr.right),
      };
    });
    const max = list.scrollWidth - list.clientWidth;
    return {
      width: Math.round(lr.width),
      scrollLeft: Math.round(list.scrollLeft),
      max: Math.round(max),
      cut: tabs.some((t) => t.past > 0),
      endFade: document.querySelector('.pd-canvas-tabfade--end') !== null,
      visibleRight: Math.round(right),
      tabs,
    };
  });
const states = {};
const take = async (name) => {
  await sleep(700);
  states[name] = await read();
  await crop(name);
  const s = states[name];
  console.log(name, JSON.stringify({ cut: s?.cut, endFade: s?.endFade, sl: s?.scrollLeft, max: s?.max }));
};

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => typeof window.__pi_canvas === 'function', { timeout: 30_000 });
  await page.evaluate(() => {
    const c = window.__pi_canvas();
    c.openTab({ kind: 'browser', title: 'sales-viewer-contract.md' });
    c.openTab({ kind: 'browser', title: 'Subagents' });
    // The present: the tab first, its note a moment later.
    const id = c.openTab({ kind: 'browser', title: 'sales_viewer.py' });
    c.focusTab(id);
    window.__lastTab = id;
  });
  await take('1-three-tabs');
  await page.evaluate(() => {
    window.__pi_canvas().updateTab(window.__lastTab, {
      subtitle: 'Sales CSV Viewer — self-contained stdlib-only CLI at workspace root',
    });
  });
  await take('2-subtitle-arrives');
  for (const w of [1280, 1100, 980]) {
    await page.setViewportSize({ width: w, height: 900 });
    await take(`3-window-${w}`);
  }
  const toggle = await page.$('[data-testid="overview-toggle"]');
  if (toggle !== null) {
    await toggle.click();
    await take('4-overview-open');
    await toggle.click();
    await take('5-overview-closed');
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await take('6-window-back');
  // The strip scrolled back by hand: the selected tab is the one cut at the
  // end now, and it has to fade there like any other (it is raised over the
  // seam, and it used to paint over its fade too).
  await page.evaluate(() => {
    document.querySelector('.pd-canvas-tablist').scrollLeft = 0;
  });
  await take('6b-scrolled-back');
  states['6b-scrolled-back'].fadeOverSelected = await page.evaluate(() => {
    const fade = document.querySelector('.pd-canvas-tabfade--end');
    const slot = document.querySelector('.pd-canvas-tab[data-active]')?.parentElement;
    if (fade === null || slot === null || slot === undefined) return null;
    return Number(getComputedStyle(fade).zIndex) > Number(getComputedStyle(slot).zIndex);
  });
  // The 10-22 case: the FIRST tab selected, so the ones cut at the end are not.
  await page.evaluate(() => {
    const c = window.__pi_canvas();
    c.focusTab(c.getState().tabs[0].id);
  });
  await take('6c-first-selected');
  // ── the file picker in a narrow canvas ───────────────────────────────────
  const handle = await page.$('[data-testid="canvas-rail-handle"]');
  if (handle !== null) {
    const h = await handle.boundingBox();
    if (h !== null) {
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
      await page.mouse.down();
      await page.mouse.move(h.x + 900, h.y + h.height / 2, { steps: 12 });
      await page.mouse.up();
    }
  }
  await page.evaluate(() => {
    const c = window.__pi_canvas();
    const root = '/tmp/sales-data-tool';
    c.openTab({
      kind: 'file',
      title: 'sales_viewer.py',
      filePath: `${root}/sales_viewer.py`,
      content: '#!/usr/bin/env python3\n# Sales CSV Viewer: read a sales export CSV.\n',
      fileTreeRootLabel: 'sales-data-tool',
      fileTree: [
        {
          name: 'sales-data-tool',
          path: root,
          kind: 'dir',
          children: [{ name: 'sales_viewer.py', path: `${root}/sales_viewer.py`, kind: 'file' }],
        },
      ],
    });
  });
  await sleep(800);
  await page.click('[aria-label="Toggle file tree"]');
  await sleep(500);
  const picker = await page.evaluate(() => {
    const panel = document.querySelector('.pd-canvas-tree-panel');
    const rail = document.querySelector('[data-testid="canvas-tabs-panel"]');
    if (panel === null || rail === null) return null;
    const p = panel.getBoundingClientRect();
    const r = rail.getBoundingClientRect();
    // What is drawn at the picker's own left edge, a little in.
    const at = document.elementFromPoint(p.left + 6, p.top + 20);
    return {
      panel: { left: Math.round(p.left), right: Math.round(p.right), width: Math.round(p.width) },
      canvas: { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) },
      pastLeft: Math.round(r.left - p.left),
      ownsItsEdge: at !== null && panel.contains(at),
    };
  });
  states.picker = picker;
  console.log('picker', JSON.stringify(picker));
  const railBox = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="canvas-tabs-panel"]')?.getBoundingClientRect();
    return r === undefined ? null : { x: r.x, y: r.y, width: r.width };
  });
  if (railBox !== null) {
    const x = Math.max(0, railBox.x - 160);
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x, y: railBox.y, width: railBox.x + railBox.width - x, height: 260, scale: 2 },
    });
    writeFileSync(path.join(OUT, '7-file-picker.png'), Buffer.from(data, 'base64'));
  }
  check(picker !== null, 'the file picker opened');
  check(
    picker !== null && picker.pastLeft <= 0 && picker.ownsItsEdge,
    `the file picker stays inside the canvas, drawn whole: ${JSON.stringify(picker)}`,
  );

  writeFileSync(path.join(OUT, 'states.json'), JSON.stringify(states, null, 1));
  for (const [name, s] of Object.entries(states)) {
    if (s === null || name === 'picker') continue;
    check(!s.cut || s.endFade, `${name}: a tab runs past the strip with no end fade`);
  }
} finally {
  await finish();
}
