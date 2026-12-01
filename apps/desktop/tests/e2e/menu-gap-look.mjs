/**
 * HOW FAR A MENU OPENS FROM ITS BUTTON (D82, the user, 2026-11-30: "dropdowns all
 * including below the main composer and the top left chat down arrow, need to have
 * their menus to be uniformly close to their buttons, currently they feel too far").
 * Headless, mock pi.
 *
 * Opens each one — the composer's +, its model button, the folder chip, the
 * permission chip, Effort, and the ▾ by the chat's name — and measures the gap
 * between the button's own visible box and the menu's edge. They should all be
 * the same, and small (GAP_MAX px).
 *
 *   OUT=<dir> node apps/desktop/tests/e2e/menu-gap-look.mjs
 */
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(tmpdir(), 'menu-gap-look');
mkdirSync(OUT, { recursive: true });
const GAP_MAX = Number(process.env.GAP_MAX ?? 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = probeHome('menu-gap');

const { page, check, shot, finish } = await launchApp('menu-gap', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

/** The gap between the button and the menu that opened from it, and which side. */
const measure = (trigger) =>
  page.evaluate((sel) => {
    const t = document.querySelector(sel)?.getBoundingClientRect();
    const menus = [...document.querySelectorAll('[data-radix-popper-content-wrapper] > *')];
    const m = menus.at(-1)?.getBoundingClientRect();
    if (t === undefined || m === undefined) return null;
    const above = m.bottom <= t.top + 1;
    return {
      side: above ? 'top' : 'bottom',
      gap: Math.round((above ? t.top - m.bottom : m.top - t.bottom) * 10) / 10,
      trigger: { top: Math.round(t.top), bottom: Math.round(t.bottom), h: Math.round(t.height) },
    };
  }, trigger);

const MENUS = [
  { name: 'the + menu', trigger: '[data-testid="composer-add"]' },
  { name: 'the model button', trigger: '[data-testid="footer-model-chip"]' },
  { name: 'the folder chip', trigger: '[data-testid="composer-folders"]' },
  { name: 'the permission chip', trigger: '[data-testid="composer-permission"]' },
  { name: 'Effort', trigger: '[data-testid="composer-effort"]' },
  { name: 'the chat menu (▾ by the name)', trigger: '[data-testid="chat-menu-trigger"]' },
];

try {
  await sleep(800);
  const gaps = [];
  for (const m of MENUS) {
    if ((await page.$(m.trigger)) === null) {
      console.log(`(${m.name}: not on screen)`);
      continue;
    }
    await page.click(m.trigger);
    await sleep(450);
    const g = await measure(m.trigger);
    await shot(`gap-${m.trigger.match(/testid="([^"]+)"/)?.[1]}`);
    console.log(`${m.name}: ${JSON.stringify(g)}`);
    if (g !== null) gaps.push({ ...m, ...g });
    await page.keyboard.press('Escape');
    await sleep(300);
  }
  for (const g of gaps) {
    check(
      g.gap >= 0 && g.gap <= GAP_MAX,
      `${g.name} opens ${g.gap}px from its button (≤ ${GAP_MAX})`,
    );
  }
  const spread = Math.max(...gaps.map((g) => g.gap)) - Math.min(...gaps.map((g) => g.gap));
  check(spread <= 2, `every menu the same distance from its button (spread ${spread}px)`);
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
