/**
 * THE CANVAS AND THE OVERVIEW OPENING TOGETHER, AS THE NATIVE PAGE SEES IT
 * (the user, 2026-10-23: "opening the canvas and then attempting to show the
 * overview rail at the same time causes crazy flickering now").
 *
 * A browser tab's page is a native view drawn above the window, so a hidden
 * window's screenshot never shows it — this spies in MAIN on what the renderer
 * asks of it (canvas-browser-slide-probe's way): every `browser:set-bounds`,
 * with its time, width and whether it raises the page. The canvas is opened,
 * then the overview GAP_MS later, and 1.5 s are recorded.
 *
 * The flicker is the page raised again and again at the widths the two slides
 * pass through. Settled, it is raised once, at the final width.
 *
 *   OUT=… GAP_MS=80 node tests/e2e/canvas-overview-native-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'canvas-overview-2026-10-23', 'native');
mkdirSync(OUT, { recursive: true });
const GAP_MS = Number(process.env.GAP_MS ?? 80);
const home = probeHome('canvas-overview-native');
const dir = path.join(home, 'pages');
mkdirSync(dir, { recursive: true });
const PAGE = path.join(dir, 'p.html');
writeFileSync(
  PAGE,
  '<!doctype html><title>page</title><body style="background:#3b7"><h1>page</h1></body>',
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { app, page, check, finish } = await launchApp('canvas-overview-native', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});

const report = {};
try {
  await page.setViewportSize({ width: Number(process.env.W ?? 1512), height: 900 });
  await page.waitForSelector('[data-testid="overview-toggle"]', { timeout: 30_000 });
  await page.evaluate(() => window.__overview_store?.().getState().setOpen(false));
  await page.evaluate(
    (url) => window.__pi_canvas().openTab({ kind: 'browser', title: 'page', url }),
    `file://${PAGE}`,
  );
  await sleep(2500);
  // Closed, so the next open is the canvas's own slide.
  await page.click('[aria-label="Close canvas panel"]');
  await sleep(900);
  await app.evaluate(({ ipcMain }) => {
    globalThis.__nativeLog = [];
    for (const ch of ['browser:set-bounds', 'browser:capture']) {
      const h = ipcMain._invokeHandlers.get(ch);
      ipcMain._invokeHandlers.set(ch, (e, req) => {
        globalThis.__nativeLog.push({
          t: Date.now(),
          ch,
          visible: req?.visible,
          x: req?.bounds?.x,
          y: req?.bounds?.y,
          w: req?.bounds?.width,
          h: req?.bounds?.height,
        });
        return h(e, req);
      });
    }
  });
  const t0 = Date.now();
  await page.click('[data-testid="canvas-toggle"]');
  await sleep(GAP_MS);
  await page.click('[data-testid="overview-toggle"]');
  await sleep(1500);
  const log = (await app.evaluate(() => globalThis.__nativeLog)).map((e) => ({
    ...e,
    t: e.t - t0,
  }));
  const raises = log.filter((e) => e.ch === 'browser:set-bounds' && e.visible === true);
  const widths = [...new Set(raises.map((e) => e.w))];
  const final = await page.evaluate(() => {
    const slot = document.querySelector('[data-testid="canvas-tabs-panel"]');
    const view = document.querySelector(
      '[data-frozen], .pd-canvas-native-slot, [data-native-slot]',
    );
    const ov = document.querySelector('[data-testid="overview-panel"]')?.getBoundingClientRect();
    return {
      frozen: document.querySelector('[data-frozen="true"]') !== null,
      placement: document
        .querySelector('[data-testid="overview-panel"]')
        ?.getAttribute('data-placement'),
      rail: slot ? Math.round(slot.getBoundingClientRect().width) : null,
      railX: slot ? Math.round(slot.getBoundingClientRect().x) : null,
      slotX: view ? Math.round(view.getBoundingClientRect().x) : null,
      overviewX: ov ? Math.round(ov.x) : null,
    };
  });
  Object.assign(report, {
    gapMs: GAP_MS,
    raises: raises.length,
    raisedAtWidths: widths,
    final,
    log,
  });
  console.log(
    `  raises ${raises.length} at ${widths.length} widths ${JSON.stringify(widths)}; final ${JSON.stringify(final)}`,
  );
  console.log(
    `  ${log.map((e) => `${e.t}ms ${e.ch.split(':')[1]}${e.visible === true ? '↑' : e.visible === false ? '↓' : ''}${e.w ?? ''}@${e.x ?? ''}`).join('  ')}`,
  );
  const lastRaise = raises.at(-1);
  report.lastRaiseX = lastRaise?.x;
  // A hidden window's screenshot never shows the native page, so where it was
  // last raised is drawn over the canvas: a dashed box, labelled.
  if (lastRaise !== undefined) {
    await page.evaluate((b) => {
      const box = document.createElement('div');
      box.id = '__native_box';
      Object.assign(box.style, {
        position: 'fixed',
        left: `${b.x}px`,
        top: `${b.y}px`,
        width: `${b.w}px`,
        height: `${b.h}px`,
        border: '3px dashed #e5484d',
        background: 'rgba(229,72,77,0.12)',
        zIndex: 99999,
        pointerEvents: 'none',
        font: '600 14px system-ui',
        color: '#e5484d',
        padding: '8px',
        boxSizing: 'border-box',
      });
      box.textContent = `the page (native view), x=${b.x}`;
      document.body.appendChild(box);
    }, lastRaise);
    await page.screenshot({ path: path.join(OUT, 'where-the-page-is.png') });
    await page.evaluate(() => document.getElementById('__native_box')?.remove());
  }
  check(
    lastRaise === undefined ||
      final.railX === null ||
      Math.abs((lastRaise.x ?? 0) - final.railX) <= 2,
    `the page was last placed at x=${lastRaise?.x}, but the canvas ended at x=${final.railX}`,
  );
  check(raises.length > 0, 'the page was never raised again');
  check(
    widths.length <= 2,
    `the page was raised at ${widths.length} different widths while the panels slid`,
  );
  check(final.frozen === false, 'the still was left in the slot');

  // A DRAG IS THE USER'S OWN HAND: the page follows it live, no still.
  await page.evaluate(() => window.__overview_store?.().getState().setOpen(false));
  await sleep(900);
  const handle = await page.locator('[data-testid="canvas-rail-handle"]').boundingBox();
  if (handle !== null) {
    await app.evaluate(() => {
      globalThis.__nativeLog = [];
    });
    const x0 = handle.x + handle.width / 2;
    const y0 = handle.y + handle.height / 2;
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(x0 - i * 10, y0);
      await sleep(30);
    }
    await page.mouse.up();
    await sleep(600);
    const drag = await app.evaluate(() => globalThis.__nativeLog);
    const dragRaises = drag.filter((e) => e.ch === 'browser:set-bounds' && e.visible === true);
    const dragCaptures = drag.filter((e) => e.ch === 'browser:capture');
    report.drag = {
      raises: dragRaises.length,
      captures: dragCaptures.length,
      widths: [...new Set(dragRaises.map((e) => e.w))],
    };
    console.log(
      `  drag: raised ${dragRaises.length}× at ${report.drag.widths.length} widths, ${dragCaptures.length} captures`,
    );
    check(
      report.drag.widths.length >= 4 && dragCaptures.length === 0,
      'the page did not follow the drag live',
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  await finish();
}
