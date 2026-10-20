/**
 * A TERMINAL SELECTION READS AS A HIGHLIGHT (the user, 2026-10-19: "I just
 * tried to highlight in the terminal and it was totally black highlight").
 *
 * Opens a terminal in the canvas, prints a line, drags across it as a person
 * would, and in light and dark reads the colour xterm fills the selection with
 * against the panel it sits on and the text drawn over it. It asserts the
 * selection is visible (it differs from the panel) and the text on it stays
 * readable (4.5:1), and shoots each mode.
 *
 *   OUT=… node tests/e2e/terminal-selection-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'terminal-selection-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, check, finish } = await launchApp('terminal-selection-look', {
  env: { PI_E2E_NO_SERVER: '1' },
});

async function setMode(label) {
  await page.click('[data-testid="profile-button"]');
  await page.waitForSelector('[data-testid="profile-menu"]', { timeout: 8000 });
  await page.click('[data-testid="open-settings"]');
  await page.waitForSelector('[data-testid="settings-view"]', { timeout: 8000 });
  await page.click('[data-testid="settings-nav-appearance"]');
  await page.waitForSelector('[data-testid="settings-mode"]', { timeout: 8000 });
  await page.click(`[data-testid="settings-mode"] >> text=${label}`);
  await page.waitForFunction(
    (m) => document.documentElement.getAttribute('data-mode') === m,
    label.toLowerCase(),
    { timeout: 5000 },
  );
  await page.click('[data-testid="settings-back"]');
  await page.waitForSelector('[data-testid="settings-view"]', { state: 'detached', timeout: 8000 });
  await sleep(600);
}

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('[data-testid="profile-button"]', { timeout: 20_000 });
  await page.evaluate(() => window.__pi_canvas().openTab({ kind: 'terminal', title: 'Terminal' }));
  await page.waitForSelector('.xterm-rows', { timeout: 15_000 });
  await sleep(1500);
  await page.click('.xterm-screen');
  await page.keyboard.type('echo the quick brown fox jumps over the lazy dog');
  await page.keyboard.press('Enter');
  await sleep(800);

  for (const mode of ['Light', 'Dark']) {
    await setMode(mode);
    const box = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.xterm-rows > div')];
      const row = rows.find(
        (r) => r.textContent.includes('the quick brown fox') && !r.textContent.includes('echo'),
      );
      const r = (row ?? rows[1]).getBoundingClientRect();
      return { x: r.x, y: r.y + r.height / 2 };
    });
    await page.mouse.move(box.x + 2, box.y);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y, { steps: 8 });
    await page.mouse.move(box.x + 330, box.y, { steps: 4 });
    await page.mouse.up();
    await sleep(300);
    const m = await page.evaluate(() => {
      const solid = (value) => {
        const p = document.createElement('span');
        p.style.backgroundColor = value;
        document.body.append(p);
        const c = getComputedStyle(p).backgroundColor;
        p.remove();
        return c;
      };
      const cs = getComputedStyle(document.documentElement);
      const sel = document.querySelector('.xterm-selection div');
      const panel = document.querySelector('.pd-canvas-tabs');
      return {
        selection: sel ? getComputedStyle(sel).backgroundColor : null,
        panel: panel ? getComputedStyle(panel).backgroundColor : null,
        text: solid(cs.getPropertyValue('--pd-terminal-fg').trim()),
        selectedText: window.getSelection()?.toString() ?? '',
      };
    });
    const parse = (c) => (c?.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lum = ([r, g, b]) => {
      const f = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const contrast = (a, b) => {
      const [x, y] = [lum(parse(a)), lum(parse(b))].sort((p, q) => q - p);
      return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
    };
    const textOnSelection = m.selection ? contrast(m.text, m.selection) : 0;
    const selectionOnPanel = m.selection && m.panel ? contrast(m.selection, m.panel) : 0;
    console.log(
      `  ${mode}: selection=${m.selection} panel=${m.panel} text=${m.text} text-on-selection=${textOnSelection}:1 selection-vs-panel=${selectionOnPanel}:1`,
    );
    const clip = await page.evaluate(() => {
      const r = document.querySelector('.xterm-screen').getBoundingClientRect();
      return {
        x: Math.max(0, r.x - 24),
        y: Math.max(0, r.y - 24),
        width: Math.min(620, r.width + 48),
        height: 160,
      };
    });
    writeFileSync(
      path.join(OUT, `terminal-selection-${mode.toLowerCase()}.png`),
      await page.screenshot({ clip }),
    );
    check(m.selection !== null, `${mode}: no selection was drawn`);
    check(textOnSelection >= 4.5, `${mode}: text on the selection is ${textOnSelection}:1 (< 4.5)`);
    check(
      selectionOnPanel >= 1.1,
      `${mode}: the selection barely differs from the panel (${selectionOnPanel}:1)`,
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
