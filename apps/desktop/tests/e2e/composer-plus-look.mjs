/**
 * THE + MENU, FOLDERS AND SKETCH (D74–D77, the user, 2026-11-29). Headless, mock pi.
 *
 *   D76  the + holds real things: Sketch, Add a folder…, Full Access, Extensions ›
 *        (one "Manage extensions", not two rows to one page); no Generate / Find rows.
 *   D74  a tooltip never opens on focus a menu hands back, or the window's return.
 *   D77  the chip says Sandbox; two folders → "<first> +1", the menu lists both, a
 *        folder comes off with its ×; Full Access turns the chip red with the shield
 *        and its !; Bypass wears the same shield.
 *   D75  Sketch: a drawing pad on dotted paper; two lines at two weights; the paper
 *        changes and the lines stay; Attach to chat hands the composer a picture.
 *
 *   OUT=<dir> node apps/desktop/tests/e2e/composer-plus-look.mjs
 */
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(tmpdir(), 'composer-plus-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = probeHome('composer-plus');
const siteDir = path.join(home, 'Desktop', 'site');
const assetsDir = path.join(home, 'Desktop', 'assets');
mkdirSync(siteDir, { recursive: true });
mkdirSync(assetsDir, { recursive: true });

const { page, check, finish } = await launchApp('composer-plus', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const menuRows = () =>
  page.$$eval('[role="menu"]', (ms) =>
    ms.map((m) =>
      [...m.querySelectorAll('[role^="menuitem"]')].map((e) => e.textContent?.trim() ?? ''),
    ),
  );
const tip = async () => (await page.$('[role="tooltip"]')) !== null;
const chip = async () =>
  (await page.textContent('[data-testid="composer-folders"]'))?.replace(/\s+/g, ' ').trim();

try {
  await page.waitForSelector('[data-testid="composer-input"]', { timeout: 30_000 });
  await sleep(600);

  // ── D76: the + menu ──
  await page.click('[data-testid="composer-add"]');
  await sleep(400);
  await shot('1-plus');
  const rows = (await menuRows())[0] ?? [];
  check(
    ['Sketch', 'Add a folder…', 'Full Access', 'Extensions'].every((r) =>
      rows.some((x) => x.startsWith(r)),
    ),
    `the + holds Sketch, Add a folder…, Full Access, Extensions (${rows.join(' | ')})`,
  );
  check(
    !rows.some((r) => /Generate|Motion graphics|Find \/ segment/.test(r)),
    'no Generate / Motion graphics / Find rows',
  );
  await page.hover('[data-testid="add-connectors"]');
  await sleep(400);
  const sub = (await menuRows())[1] ?? [];
  check(
    sub.filter((r) => /extensions|connectors/i.test(r)).length === 1 &&
      sub.includes('Manage extensions'),
    `Extensions › has one row to the page (${sub.join(' | ')})`,
  );
  await shot('1b-plus-extensions');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await sleep(300);

  // ── D74: no tooltip from focus handed back ──
  // As in the recording: words in the composer, then the permission menu by click,
  // then a click away. (A text field's focus is "visible", and a script moving focus
  // from it passes that on — the menu's hand-back included.)
  const tipText = async () =>
    (await page.$('[role="tooltip"]')) === null
      ? ''
      : ((await page.textContent('[role="tooltip"]'))?.trim() ?? '');
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type('a few words');
  await page.click('[data-testid="composer-permission"]');
  await sleep(400);
  await page.mouse.click(40, 600);
  let seen = 0;
  let seenText = '';
  for (let i = 0; i < 15; i++) {
    await sleep(100);
    const t = await tipText();
    if (t !== '') {
      seen += 1;
      seenText = t;
    }
  }
  check(
    seen === 0,
    `no tooltip after the menu closes, the pointer away (${seen}/15${seenText ? `: ${seenText}` : ''})`,
  );
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    const el = document.activeElement;
    if (el instanceof HTMLElement) {
      el.blur();
      el.focus();
    }
  });
  await sleep(1200);
  check(!(await tip()), `no tooltip when the window comes back (${await tipText()})`);
  // Tab still names what it lands on.
  await page.evaluate(() => document.querySelector('[data-testid="composer-folders"]')?.focus());
  await page.keyboard.press('Tab');
  await sleep(500);
  const tabbedTo = await page.evaluate(
    () => document.activeElement?.getAttribute('data-testid') ?? '',
  );
  check(
    (await tip()) && tabbedTo === 'composer-permission',
    `Tab onto a button still shows its name (${tabbedTo}: ${await tipText()})`,
  );
  await page.mouse.click(40, 600);
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="composer-input"]');
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLElement) el.focus();
  });
  await page.keyboard.press('Meta+a');
  await page.keyboard.press('Backspace');
  await sleep(300);

  // ── D77: folders ──
  check((await chip())?.includes('Sandbox') === true, `the chip says Sandbox (${await chip()})`);
  await page.evaluate(
    (dirs) => window.__pi_project().getState().addFolders(dirs),
    [siteDir, assetsDir],
  );
  await sleep(900);
  check((await chip()) === 'site +1', `two folders: "${await chip()}"`);
  await page.click('[data-testid="composer-folders"]');
  await sleep(400);
  await shot('2-folders-menu');
  const folderRows = await page.$$eval('[data-testid="composer-folder-row"]', (els) =>
    els.map((e) => e.textContent?.replace(/\s+/g, ' ').trim()),
  );
  check(folderRows.length === 2, `the menu lists both folders (${folderRows.join(' | ')})`);
  const removes = await page.$$('[data-testid="composer-folder-remove"]');
  await removes[1]?.click();
  await sleep(900);
  await page.keyboard.press('Escape');
  await sleep(300);
  check((await chip()) === 'site', `the × takes a folder off ("${await chip()}")`);

  await page.click('[data-testid="composer-add"]');
  await sleep(300);
  await page.click('[data-testid="add-full-access"]');
  await sleep(900);
  await page.keyboard.press('Escape');
  await sleep(300);
  const full = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="composer-folders"]');
    return {
      text: el?.textContent?.replace(/\s+/g, ' ').trim(),
      on: el?.getAttribute('data-full-access'),
      color: el === null ? '' : getComputedStyle(el).color,
    };
  });
  check(
    full.on === 'true' && full.text?.startsWith('Full access') === true,
    `Full Access turns the chip red (${full.text}, ${full.color})`,
  );
  await shot('3-full-access');
  await page.evaluate(() => window.__pi_project().getState().setFullAccess(false));
  // Bypass, picked from its menu (the chip reads the page's settings store).
  const shieldOf = () =>
    page.$eval('[data-testid="composer-permission"] svg', (svg) => svg.innerHTML);
  const autoIcon = await shieldOf();
  const pickMode = async (mode) => {
    await page.click('[data-testid="composer-permission"]');
    await sleep(300);
    await page.click(`[data-testid="composer-permission-${mode}"]`);
    await sleep(600);
  };
  await pickMode('bypass');
  await shot('4-bypass');
  const bypassIcon = await shieldOf();
  const modeNow = await page.evaluate(() => {
    const m = document.querySelector('[data-testid="composer-permission"]');
    return m?.getAttribute('data-mode') ?? '';
  });
  check(
    bypassIcon !== autoIcon && modeNow === 'bypass',
    `Bypass wears a different shield (the one with the !) (${modeNow})`,
  );
  await pickMode('reviewer');
  await page.evaluate(() => window.__pi_project().getState().clearProject());
  await sleep(600);

  // ── D75: Sketch ──
  await page.click('[data-testid="composer-add"]');
  await sleep(300);
  await page.click('[data-testid="add-sketch"]');
  await page.waitForSelector('[data-testid="sketch-paper"]', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="markup-layer"]', { timeout: 10_000 });
  await sleep(500);
  const area = await (await page.$('[data-testid="markup-layer"]')).boundingBox();
  const line = async (y, n = 12) => {
    await page.mouse.move(area.x + area.width * 0.2, area.y + y);
    await page.mouse.down();
    for (let i = 1; i <= n; i++) {
      await page.mouse.move(area.x + area.width * (0.2 + 0.05 * i), area.y + y + Math.sin(i) * 20, {
        steps: 2,
      });
    }
    await page.mouse.up();
  };
  await line(area.height * 0.3);
  await page.fill('[data-testid="sketch-weight"]', '20');
  await line(area.height * 0.6);
  await sleep(200);
  const widths = await page.$$eval('[data-mark="pen"]', (els) =>
    els.map((e) => Number(e.getAttribute('stroke-width'))),
  );
  check(
    widths.length === 2 && (widths[1] ?? 0) > (widths[0] ?? 0),
    `two lines at two weights (${widths.join(', ')})`,
  );
  await shot('5-sketch-dots');
  await page.click('[data-testid="sketch-paper-grid"]');
  await sleep(800);
  const kept = await page.$$eval('[data-mark]', (els) => els.length);
  check(kept === 2, `the paper changes and the lines stay (${kept})`);
  await shot('6-sketch-grid');
  await page.click('[data-testid="markup-attach"]');
  await sleep(1500);
  const attached = await page.$$eval('[data-testid="composer-attachments"] *', (els) => els.length);
  check(
    (await page.$('[data-testid="sketch-pad"]')) === null && attached > 0,
    'Attach to chat hands the composer the sketch',
  );
  await shot('7-sketch-attached');
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
