/**
 * THE CANVAS TAB LIST (D31, the user 2026-11-26, with Claude's own terminal tab
 * dropdown as the picture: "add to canvas: dropdown w/ tabs in case only one can fit
 * horizontally, if 2+ can fit then hscroll should still work along with the dropdown
 * to the left of the + button, however if only 1 can fit, show active only no hscroll
 * and keep dropdown as the only way to change").
 *
 * Six file tabs with long names (DOM surfaces, no native views), the canvas 700 px
 * wide and 330 px wide. Read and shot (the strip at 3x, the menu at 2x):
 *   1-wide          — 700 px: several tabs fit, the strip scrolls, the dropdown sits left of +;
 *   2-wide-menu     — the dropdown open: every tab, the selected one marked;
 *   3-wide-picked   — a tab picked from the menu is selected and in view;
 *   4-narrow        — 330 px: only one fits, the selected tab alone, nothing to scroll;
 *   5-narrow-menu   — the dropdown, the one way to change tab there;
 *   6-narrow-picked — another tab picked: it is the one shown;
 *   7-menu-close    — a tab closed from its row (the menu stays open);
 *   8-wide-again    — wide again: the strip is back.
 * Light, plus the narrow menu in dark. Hidden window, no model.
 *
 *   TAG=before|after OUT=… node tests/e2e/canvas-tab-menu-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd31-canvas-tabs'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG === 'after';
const home = probeHome('canvastabmenu');
const { page, check, finish } = await launchApp('canvas-tab-menu-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cdp = await page.context().newCDPSession(page);

/** The tab bar (and the open menu, when there is one) at `scale`. */
async function shot(name, scale = 3) {
  const box = await page.evaluate(() => {
    const bar = document.querySelector('.pd-canvas-tabbar')?.getBoundingClientRect();
    if (bar === undefined) return null;
    const menu = document.querySelector('[data-testid="canvas-tab-menu"]')?.getBoundingClientRect();
    const left = Math.min(bar.left, menu?.left ?? bar.left);
    const right = Math.max(bar.right, menu?.right ?? bar.right);
    const bottom = Math.max(bar.bottom + 4, (menu?.bottom ?? 0) + 12);
    return { x: left, y: bar.top, width: right - left, height: bottom - bar.top };
  });
  if (box === null) return;
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: { ...box, scale: box.height > 60 ? 2 : scale },
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
}

/** The strip, read. */
const read = () =>
  page.evaluate(() => {
    const list = document.querySelector('.pd-canvas-tablist');
    if (list === null) return null;
    const lr = list.getBoundingClientRect();
    const bar = document.querySelector('.pd-canvas-tabbar');
    const kids = [...(bar?.children ?? [])];
    const at = (sel) => kids.findIndex((k) => k.matches(sel) || k.querySelector(sel) !== null);
    const shown = [...list.querySelectorAll('.pd-canvas-tab')].filter((t) => {
      const r = t.getBoundingClientRect();
      return (
        getComputedStyle(t.closest('.pd-canvas-tab-slot')).visibility !== 'hidden' &&
        r.width > 0 &&
        r.right > lr.left &&
        r.left < lr.right
      );
    });
    const menu = document.querySelector('[data-testid="canvas-tab-menu"]');
    return {
      width: Math.round(lr.width),
      single: list.hasAttribute('data-single'),
      scrolls: list.scrollWidth - list.clientWidth > 1,
      overflowX: getComputedStyle(list).overflowX,
      shown: shown.map((t) => t.querySelector('.pd-canvas-tab-label')?.textContent ?? ''),
      active:
        list.querySelector('.pd-canvas-tab[data-active] .pd-canvas-tab-label')?.textContent ?? null,
      dropdownIdx: at('[data-testid="canvas-tab-menu-button"]'),
      plusIdx: at('.pd-canvas-newtab'),
      menu:
        menu === null
          ? null
          : [...menu.querySelectorAll('[data-testid="canvas-tab-menu-row"]')].map((r) => ({
              title: r.querySelector('.pd-canvas-tabmenu-title')?.textContent ?? '',
              sub: r.querySelector('.pd-canvas-tabmenu-sub')?.textContent ?? '',
              current: r.hasAttribute('data-current'),
            })),
    };
  });

const states = {};
async function take(name) {
  await sleep(600);
  states[name] = await read();
  await shot(name);
  console.log(name, JSON.stringify(states[name]));
  return states[name];
}

/** Drag the canvas's edge until the canvas is `target` px wide. */
async function setCanvasWidth(target) {
  for (let i = 0; i < 3; i += 1) {
    const w = await page.evaluate(
      () =>
        document.querySelector('[data-testid="canvas-tabs-panel"]')?.getBoundingClientRect()
          .width ?? 0,
    );
    if (Math.abs(w - target) < 4) return;
    const h = await (await page.$('[data-testid="canvas-rail-handle"]'))?.boundingBox();
    if (h == null) return;
    const x = h.x + h.width / 2;
    const y = h.y + h.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (w - target), y, { steps: 12 });
    await page.mouse.up();
    await sleep(500);
  }
}

const openMenu = async () => {
  await page.click('[data-testid="canvas-tab-menu-button"]');
  await sleep(300);
};
const pickRow = async (title) => {
  await page
    .locator('[data-testid="canvas-tab-menu-row"]', { hasText: title })
    .locator('.pd-canvas-tabmenu-main')
    .click();
  await sleep(400);
};

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForFunction(() => typeof window.__pi_canvas === 'function', undefined, {
    timeout: 30_000,
  });
  await page.evaluate(() => {
    const c = window.__pi_canvas();
    const root = '/tmp/proj/deliverables/session-2026-11-25';
    for (const [name, dir] of [
      ['session-2026-11-25-LIST.md', root],
      ['canvas-tab-menu-look.mjs', '/tmp/proj/apps/desktop/tests/e2e'],
      ['reconstruction-targets.md', `${root}/reconstruct`],
      ['freeze-guard-2026-11-26.log', root],
      ['run-staged-medium.sh', '/tmp/proj/scripts'],
      ['frame-04-at-8s-notes.md', `${root}/video/frames`],
    ]) {
      c.openTab({
        kind: 'file',
        title: name,
        filePath: `${dir}/${name}`,
        content: `# ${name}\n\nA file on the canvas.\n`,
      });
    }
    c.focusTab(c.getState().tabs[2].id);
  });
  await sleep(800);

  // 1–3. A wide canvas: several tabs fit.
  await setCanvasWidth(700);
  const s1 = await take('1-wide');
  if (AFTER) {
    check(s1 !== null && !s1.single, `wide (strip ${s1?.width}px), the strip shows several tabs`);
    check(s1 !== null && s1.shown.length >= 2, `two or more tabs on screen (${s1?.shown.length})`);
    check(s1 !== null && s1.scrolls && s1.overflowX === 'auto', 'and it still scrolls sideways');
    check(
      s1 !== null && s1.dropdownIdx >= 0 && s1.dropdownIdx === s1.plusIdx - 1,
      'the dropdown sits just left of +',
    );
    await openMenu();
    const s2 = await take('2-wide-menu');
    check(s2?.menu?.length === 6, `the menu lists every tab (${s2?.menu?.length})`);
    check(
      s2?.menu
        ?.filter((r) => r.current)
        .map((r) => r.title)
        .join() === 'reconstruction-targets.md',
      'the selected tab is the one marked',
    );
    check(
      (s2?.menu?.find((r) => r.title === 'session-2026-11-25-LIST.md')?.sub ?? '').includes(
        'session-2026-11-25',
      ),
      'each row says where the file is',
    );
    await pickRow('frame-04-at-8s-notes.md');
    const s3 = await take('3-wide-picked');
    check(s3?.menu === null, 'picking a row closes the menu');
    check(s3?.active === 'frame-04-at-8s-notes.md', 'the picked tab is selected');
    check((s3?.shown ?? []).includes('frame-04-at-8s-notes.md'), 'and scrolled into view');
  }

  // 4–7. A narrow canvas: only one fits.
  await setCanvasWidth(330);
  const s4 = await take('4-narrow');
  if (AFTER) {
    check(s4 !== null && s4.single, `narrow (strip ${s4?.width}px), only one tab fits`);
    check(
      s4 !== null && s4.shown.length === 1 && s4.shown[0] === s4.active,
      `only the selected tab shows (${s4?.shown.join(', ')})`,
    );
    check(s4 !== null && !s4.scrolls && s4.overflowX === 'hidden', 'nothing scrolls sideways');
    await openMenu();
    const s5 = await take('5-narrow-menu');
    check(s5?.menu?.length === 6, 'the menu still lists every tab');
    await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
    await sleep(300);
    await shot('5-narrow-menu-dark');
    await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
    await pickRow('session-2026-11-25-LIST.md');
    const s6 = await take('6-narrow-picked');
    check(
      s6?.active === 'session-2026-11-25-LIST.md' &&
        s6.shown.length === 1 &&
        s6.shown[0] === 'session-2026-11-25-LIST.md',
      'the picked tab is the one shown',
    );
    await openMenu();
    await page
      .locator('[data-testid="canvas-tab-menu-row"]', { hasText: 'run-staged-medium.sh' })
      .locator('.pd-canvas-tabmenu-close')
      .click();
    await sleep(400);
    const s7 = await take('7-menu-close');
    check(
      s7?.menu?.length === 5 && !s7.menu.some((r) => r.title === 'run-staged-medium.sh'),
      'a tab closes from its row and the menu stays open',
    );
    await page.keyboard.press('Escape');
    await sleep(300);
    check((await read())?.menu === null, 'Escape closes the menu');
  }

  // 8. Wide again.
  await setCanvasWidth(700);
  const s8 = await take('8-wide-again');
  if (AFTER)
    check(s8 !== null && !s8.single && s8.shown.length >= 2, 'wider again, the strip is back');
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  writeFileSync(path.join(OUT, 'states.json'), JSON.stringify(states, null, 2));
  await finish();
}
