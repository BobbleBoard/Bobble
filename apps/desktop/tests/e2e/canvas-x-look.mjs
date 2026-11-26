/**
 * THE CANVAS'S X BUTTONS, LOOKED AT (the user's drop-ins, 2026-11-25):
 *  - "resizing canvas with session overview open can sometimes push the X button
 *    offscreen to the right": the overview docked, the canvas dragged wide, and the
 *    canvas's close button must stay inside the window;
 *  - "X button on tabs should be even width and height hover": a tab's close button,
 *    hovered, measured (its box and the hover ground).
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/canvas-x-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'canvas-x-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, check, finish } = await launchApp('canvas-x-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

try {
  const W = 1280;
  await page.setViewportSize({ width: W, height: 800 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForFunction(() => typeof window.__pi_canvas === 'function', undefined, {
    timeout: 30_000,
  });
  await sleep(2500);
  for (let i = 0; i < 6; i++) {
    await page.evaluate(() => {
      const c = window.__pi_canvas();
      if (c.getState().tabs.length >= 2) return;
      c.reset();
      c.openTab({ kind: 'terminal', title: 'Activity', subtitle: 'bash -c "bash"' });
      c.openTab({ kind: 'terminal', title: 'Second' });
    });
    await sleep(600);
    if ((await page.locator('.pd-canvas-tab').count()) >= 2) break;
    await page.click('[data-testid="canvas-toggle"]').catch(() => {});
    await sleep(600);
  }
  await page.click('[data-testid="overview-toggle"]').catch(() => {});
  await sleep(900);

  // 1. A tab's X, hovered.
  const tabX = page.locator('.pd-canvas-tab-close').first();
  await page.locator('.pd-canvas-tab').first().hover();
  await sleep(200);
  await tabX.hover();
  await sleep(350);
  const x = await tabX.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      w: r.width,
      h: r.height,
      x: r.x,
      y: r.y,
      bg: cs.backgroundColor,
      radius: cs.borderRadius,
    };
  });
  console.log('tab X hovered', JSON.stringify(x));
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-1-tab-x.png`),
    clip: { x: x.x - 60, y: x.y - 14, width: 110, height: x.h + 28 },
  });
  check(Math.abs(x.w - x.h) < 0.5, `the tab X's hover box is square (${x.w}×${x.h})`);
  // Crowded: eight tabs, every X measured.
  await page.evaluate(() => {
    const c = window.__pi_canvas();
    for (let i = 0; i < 6; i++)
      c.openTab({ kind: 'terminal', title: `Shell ${i + 3}`, subtitle: 'zsh' });
  });
  await sleep(700);
  const crowd = await page.evaluate(() =>
    [...document.querySelectorAll('.pd-canvas-tab-close')].map((el) => {
      const r = el.getBoundingClientRect();
      return `${Math.round(r.width * 10) / 10}x${Math.round(r.height * 10) / 10}`;
    }),
  );
  console.log('crowded tab X boxes', JSON.stringify(crowd));
  check(
    crowd.every((b) => {
      const [w, h] = b.split('x').map(Number);
      return Math.abs(w - h) < 0.5;
    }),
    `every tab X is square when the tabs are crowded (${crowd.join(', ')})`,
  );
  await page.locator('.pd-canvas-tab').nth(4).hover();
  await sleep(150);
  await page.locator('.pd-canvas-tab-close').nth(4).hover();
  await sleep(350);
  const cx = await page.locator('.pd-canvas-tab-close').nth(4).boundingBox();
  if (cx !== null) {
    await page.screenshot({
      path: path.join(OUT, `${LABEL}-1b-tab-x-crowded.png`),
      clip: { x: cx.x - 70, y: cx.y - 14, width: 120, height: cx.height + 28 },
    });
  }

  // The strip's own buttons: new tab, close the canvas (and any other X on the strip).
  const strip = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.pd-canvas-tabbar-controls button, [aria-label="Close canvas panel"]',
      ),
    ].map((el) => {
      const r = el.getBoundingClientRect();
      return { label: el.getAttribute('aria-label'), w: r.width, h: r.height };
    }),
  );
  console.log('strip buttons', JSON.stringify(strip));
  const closeCanvas = page.locator('[aria-label="Close canvas panel"]').first();
  await closeCanvas.hover();
  await sleep(350);
  const cb = await closeCanvas.boundingBox();
  if (cb !== null) {
    await page.screenshot({
      path: path.join(OUT, `${LABEL}-1c-strip-x.png`),
      clip: { x: cb.x - 50, y: cb.y - 10, width: cb.width + 60, height: cb.height + 20 },
    });
  }

  // 2. The canvas dragged wide with the overview docked — SIDEBAR=closed collapses the
  // sidebar first (the canvas may then grow to 70% of the window).
  if (process.env.SIDEBAR === 'closed') {
    await page.keyboard.press('Meta+B').catch(() => {});
    await sleep(200);
    const still = await page.evaluate(
      () => document.querySelector('.pd-sidebar')?.getAttribute('data-open') ?? null,
    );
    if (still !== 'false') {
      await page
        .click(
          '[aria-label="Hide sidebar"], [aria-label="Collapse sidebar"], [data-testid="sidebar-toggle"]',
        )
        .catch(() => {});
    }
    await sleep(600);
  }
  const handle = page.locator('.pd-canvas-rail-handle').first();
  const hb = await handle.boundingBox();
  if (hb === null) throw new Error('no resize handle');
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  let worst = 0;
  for (let i = 1; i <= 16; i++) {
    await page.mouse.move(hb.x + hb.width / 2 - i * 40, hb.y + hb.height / 2);
    await sleep(40);
    const r = await page.evaluate(
      () =>
        document.querySelector('[aria-label="Close canvas panel"]')?.getBoundingClientRect()
          .right ?? 0,
    );
    worst = Math.max(worst, r);
  }
  console.log('widest the X got during the drag', worst);
  check(worst <= W, `the canvas X stays inside the window all through the drag (${worst})`);
  await page.mouse.up();
  await sleep(800);
  const edge = await page.evaluate(() => {
    const close = document
      .querySelector('[aria-label="Close canvas panel"]')
      ?.getBoundingClientRect();
    const rail = document.querySelector('.pd-canvas-rail')?.getBoundingClientRect();
    const ov = document.querySelector('[data-testid="overview-panel"]');
    return {
      closeRight: close?.right ?? null,
      railRight: rail?.right ?? null,
      railWidth: rail?.width ?? null,
      overview: ov?.getAttribute('data-placement') ?? null,
      overviewOpen: ov?.getAttribute('data-open') ?? null,
      docWidth: document.documentElement.scrollWidth,
    };
  });
  console.log('after the drag', JSON.stringify(edge), 'window', W);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-2-wide.png`) });

  // 3. The window made narrower with the canvas that wide.
  for (const w of [1100, 980, 900]) {
    await page.setViewportSize({ width: w, height: 800 });
    await sleep(700);
    const r = await page.evaluate(() => {
      const close = document
        .querySelector('[aria-label="Close canvas panel"]')
        ?.getBoundingClientRect();
      const rail = document.querySelector('.pd-canvas-rail')?.getBoundingClientRect();
      return {
        closeRight: close?.right ?? null,
        railRight: rail?.right ?? null,
        railWidth: rail?.width ?? null,
      };
    });
    console.log(`window ${w}`, JSON.stringify(r));
    await page.screenshot({ path: path.join(OUT, `${LABEL}-3-window-${w}.png`) });
    check(
      r.closeRight !== null && r.closeRight <= w,
      `at a ${w} px window the canvas X is on screen (${JSON.stringify(r)})`,
    );
  }
  check(
    edge.closeRight !== null && edge.closeRight <= W && (edge.railRight ?? 0) <= W + 0.5,
    `the canvas and its X stay inside the window (${JSON.stringify(edge)})`,
  );
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
