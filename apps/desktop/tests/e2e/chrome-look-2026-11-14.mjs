/**
 * THE NAME OFF THE NEW-CHAT SCREEN, AND THE MODELS SEARCH AS A LINE. 2026-11-14,
 * hidden window, mock pi, stubbed model channels, no model.
 *
 * The user: "remove the 'bobble' text from both the top left and the centered area
 * when starting a new chat" — "also remove the logo/mark beside it". The Models page's
 * search was made a line here and then put back: the user meant the in-chat picker
 * ("no sorry revert this in the dedicated models page, I meant the inline in chat
 * model picker"; that one is measured by model-selector-look.mjs). The search
 * measures below now check the page's own search is as it was.
 *
 * Shots: the new-chat window, the Models page's top. Measures: what is left of the
 * sidebar's identity row and the home lead (text, mark), where the sidebar's first
 * row starts; the search field's fill, border and corner, the line under it against
 * the page's width, and the search's place against the tabs.
 *
 *   PHASE=before|after THEME=light|dark node tests/e2e/chrome-look-2026-11-14.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stubModelsIpc } from './_models-fixture.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const PHASE = process.env.PHASE ?? 'after';
const OUT = path.join(REPO_ROOT, 'deliverables', 'chrome-2026-11-14', PHASE);
mkdirSync(OUT, { recursive: true });

const home = probeHome(`chrome-look-${PHASE}-${THEME}`);
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify({ theme: { flavor: 'bobble', mode: THEME } }, null, 2)}\n`,
);

const { app, page, finish } = await launchApp(`chrome-look-${PHASE}`, {
  args: ['--', '--piE2E=1'],
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name, clip) =>
  page.screenshot({ path: path.join(OUT, `${THEME}-${name}.png`), ...(clip ? { clip } : {}) });
const report = { phase: PHASE, theme: THEME };

try {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.evaluate((t) => window.__pi_theme?.().setMode(t), THEME);
  await sleep(1800);

  // 1. The new-chat screen: the sidebar's top and the centre.
  report.newChat = await page.evaluate(() => {
    const id = document.querySelector('[data-testid="sidebar-identity"]');
    const lead = document.querySelector('[data-testid="home-lead"]');
    const first = document.querySelector('[data-testid="sidebar-pinned"]');
    const tl = document.querySelector('.pd-sidebar-tl');
    return {
      identity:
        id === null
          ? null
          : { text: id.textContent?.trim(), mark: id.querySelector('svg') !== null },
      lead:
        lead === null
          ? null
          : { text: lead.textContent?.trim(), mark: lead.querySelector('svg') !== null },
      firstRowTop: first === null ? null : Math.round(first.getBoundingClientRect().top),
      lightsStripBottom: tl === null ? null : Math.round(tl.getBoundingClientRect().bottom),
    };
  });
  await shot('1-new-chat');

  // 2. The Models page's top.
  await stubModelsIpc(app);
  await page.click('[data-testid="nav-model-management"]');
  await page.waitForSelector('[data-testid="models-search"]', { timeout: 20_000 });
  await sleep(1200);
  report.search = await page.evaluate(() => {
    const input = document.querySelector('[data-testid="models-search"]');
    const field = input.closest('[data-testid="models-search-field"]') ?? input;
    const tabs = document.querySelector('[data-testid="models-tab-discover"]');
    const toolbar = document.querySelector('[data-testid="models-toolbar"]');
    const page = toolbar?.parentElement;
    const s = getComputedStyle(input);
    const line = getComputedStyle(field, '::after');
    const f = field.getBoundingClientRect();
    const p = page?.getBoundingClientRect();
    return {
      fill: s.backgroundColor,
      border: `${s.borderTopWidth} ${s.borderTopStyle} / bottom ${s.borderBottomWidth}`,
      radius: s.borderRadius,
      shadow: s.boxShadow,
      line:
        line.content === 'none' || line.content === 'normal'
          ? null
          : {
              left: line.left,
              right: line.right,
              height: line.height,
              color: line.backgroundColor,
            },
      field: { left: Math.round(f.left), right: Math.round(f.right), top: Math.round(f.top) },
      page: p === undefined ? null : { left: Math.round(p.left), right: Math.round(p.right) },
      tabsTop: tabs === null ? null : Math.round(tabs.getBoundingClientRect().top),
      searchAboveTabs: tabs === null ? null : f.bottom <= tabs.getBoundingClientRect().top,
    };
  });
  const box = await page.locator('[data-testid="models-toolbar"]').boundingBox();
  const top = await page.locator('[data-testid="models-search"]').boundingBox();
  if (box !== null && top !== null) {
    const y = Math.max(0, Math.min(box.y, top.y) - 80);
    await shot('2-models-top', { x: box.x - 40, y, width: box.width + 80, height: 260 });
  }
  await page.locator('[data-testid="models-search"]').click();
  await page.keyboard.type('qwen');
  await sleep(500);
  report.searchFocused = await page.evaluate(() => {
    const input = document.querySelector('[data-testid="models-search"]');
    const field = input.closest('[data-testid="models-search-field"]') ?? input;
    return {
      fill: getComputedStyle(input).backgroundColor,
      line: getComputedStyle(field, '::after').backgroundColor,
    };
  });
  if (box !== null && top !== null) {
    const y = Math.max(0, Math.min(box.y, top.y) - 80);
    await shot('3-models-search-typed', { x: box.x - 40, y, width: box.width + 80, height: 260 });
  }
  await shot('4-models-window');
} finally {
  writeFileSync(path.join(OUT, `${THEME}-report.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await finish();
}
