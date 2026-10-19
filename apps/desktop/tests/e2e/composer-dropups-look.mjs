/**
 * EVERY DROP-UP FROM THE INPUT BAR OPENS AGAINST ITS OWN CONTROL.
 *
 * The user (2026-10-19): "no dropups should ever have an appearing too high
 * issue, eg. dropups in the input bar never pushed to appear above the input
 * bar." A menu that opens upward from a control in the composer or the strip
 * under it must sit just above that control: it may cover the input bar, but it
 * must never be pushed up past it, leaving a gap between menu and control.
 *
 * This opens every menu/popover trigger in `.pd-composer-root` (the composer
 * and its strip), measures the gap between the trigger's top and the menu's
 * bottom, and shoots each one. It asserts gap <= MAX_GAP for every drop-up.
 *
 *   OUT=… node tests/e2e/composer-dropups-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'composer-dropups-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The most air a drop-up may leave above its own control, in px. */
const MAX_GAP = 14;

const { page, check, finish } = await launchApp('composer-dropups-look', {
  env: { PI_E2E_NO_SERVER: '1' },
});
try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('.pd-composer-root', { timeout: 20_000 });
  await sleep(800);
  /* Escape only while a menu is open: with none open, Escape leaves a workspace. */
  const closeMenus = async () => {
    for (let k = 0; k < 3; k++) {
      const open = await page.evaluate(
        () => document.querySelector('[data-radix-popper-content-wrapper]') !== null,
      );
      if (!open) return;
      await page.keyboard.press('Escape');
      await sleep(200);
    }
  };
  const measureAll = async (scene) => {
    const triggers = await page.evaluate(() => {
      const roots = [...document.querySelectorAll('.pd-composer-root, .pd-studio-compose')];
      const els = roots
        .flatMap((root) => [...root.querySelectorAll('[aria-haspopup], [aria-expanded]')])
        .filter(
          (e) =>
            e instanceof HTMLElement &&
            e.offsetParent !== null &&
            !e.closest('[data-radix-popper-content-wrapper]'),
        );
      return [...new Set(els)].map((e, i) => {
        e.setAttribute('data-dropup-probe', String(i));
        return {
          i,
          name: (
            e.getAttribute('aria-label') ??
            e.getAttribute('data-testid') ??
            e.textContent ??
            ''
          )
            .trim()
            .slice(0, 40),
        };
      });
    });
    console.log(`  ${scene}: ${triggers.length} triggers`);
    for (const t of triggers) {
      const sel = `[data-dropup-probe="${t.i}"]`;
      await closeMenus();
      await page.click(sel, { timeout: 3000 }).catch(() => undefined);
      await sleep(450);
      const m = await page.evaluate((s) => {
        const trig = document.querySelector(s)?.getBoundingClientRect();
        const pops = [
          ...document.querySelectorAll('[data-radix-popper-content-wrapper] > *'),
        ].filter((e) => e.getBoundingClientRect().height > 8);
        const pop = pops.at(-1)?.getBoundingClientRect();
        if (!trig || !pop) return null;
        return {
          side: pop.bottom <= trig.top + 2 ? 'top' : pop.top >= trig.bottom - 2 ? 'bottom' : 'over',
          gap: Math.round(trig.top - pop.bottom),
        };
      }, sel);
      const label = t.name || `#${t.i}`;
      if (m === null) {
        console.log(`    ${label}: (no menu opened)`);
        continue;
      }
      console.log(`    ${label}: side=${m.side} gap=${m.gap}px`);
      writeFileSync(
        path.join(
          OUT,
          `${scene}-${String(t.i).padStart(2, '0')}-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 24)}.png`,
        ),
        await page.screenshot({ clip: { x: 280, y: 380, width: 1160, height: 520 } }),
      );
      if (m.side === 'top') {
        check(
          m.gap <= MAX_GAP,
          `${scene} "${label}": the drop-up sits ${m.gap}px above its control`,
        );
      }
    }
    await closeMenus();
  };

  await page.evaluate(() => window.__settings_store?.().getState().update({ userMode: 'power' }));
  await sleep(500);
  await measureAll('chat');
  for (const ws of ['image', 'video', 'audio']) {
    await page.click(`[data-testid="modality-${ws}"]`);
    await sleep(1500);
    for (const layout of ['simple', 'editor']) {
      await page.evaluate(
        ([w, l]) => window.__workspace_layout?.().getState().setLayout(w, l),
        [ws, layout],
      );
      await sleep(1200);
      await measureAll(`${ws}-${layout}`);
    }
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
