/**
 * THE CHAT'S MODEL SELECTOR AND THE PRESET EDITOR, OPENED AND SHOT.
 *
 * The user (2026-10-20): "manage models has a > as if it's a hover to expand …
 * no distinction between downloaded or not in the more. the search bar is
 * akward and there's no collapsing or easily changing right there the 'fast'
 * 'balanced' and 'intelligent' presets or adding your own … these aren't
 * sorted or indicated whether they're downloaded or not and the whole
 * dropdown becomes scrollable if too many are pinned rather than just the
 * pinned section".
 *
 * Opens the dropdown with 0, 3 and 12 pinned models over a catalog of twenty
 * chat models (fourteen on disk, six not), measures what scrolls, and shoots
 * the menu and the "More models" flyout. In the AFTER phase it also asserts
 * the fixes and drives the Models page's preset editor: remove a preset with
 * its minus badge, drag a model onto a preset, drag one off, add a preset.
 *
 * Every Models-page channel is stubbed in main (_models-fixture.mjs), and the
 * catalog is replaced by the one below: no network, no disk, no download.
 *
 *   THEME=light|dark PHASE=before|after node tests/e2e/model-selector-look.mjs
 * Build first (`pnpm exec vite build` in apps/desktop).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stubModelsIpc } from './_models-fixture.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const THEME = process.env.THEME === 'dark' ? 'dark' : 'light';
const PHASE = process.env.PHASE === 'before' ? 'before' : 'after';
const AFTER = PHASE === 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'model-selector-2026-10-21'),
  PHASE,
);
mkdirSync(OUT, { recursive: true });

const GB = 1e9;
/** One chat model, shaped like an LlmCatalogEntry. */
const entry = (id, displayName, repo, gb, downloaded, tier = 'balanced') => ({
  id,
  displayName,
  quants: [{ quant: 'UD-Q4_K_XL', bytes: gb * GB }],
  minRamGB: Math.ceil(gb * 1.3),
  contextWindow: 32768,
  input: ['text'],
  license: 'apache-2.0',
  mtp: false,
  vision: false,
  downloaded,
  ...(downloaded
    ? { downloadedBytes: gb * GB, downloadedQuants: ['UD-Q4_K_XL'] }
    : { downloadedBytes: 0 }),
  recommended: false,
  hfRepo: repo,
  engine: 'llamacpp',
  publisher: { handle: repo.split('/')[0], reliable: true },
  tier,
  source: 'curated',
});

/* Fourteen on disk, six not — a machine some weeks in. */
const CATALOG = [
  entry('qwen3.8-27b', 'Qwen3.8 27B', 'unsloth/Qwen3.8-27B-GGUF', 16.8, true, 'intelligent'),
  entry('bonsai-2-27b', 'Bonsai 2 27B', 'prism-ml/Bonsai-2-27B-GGUF', 7.2, true, 'intelligent'),
  entry('gemma-4-12b', 'Gemma 4 12B', 'unsloth/gemma-4-12b-it-GGUF', 7.9, true),
  entry('gemma-4-e4b', 'Gemma 4 E4B', 'unsloth/gemma-4-E4B-it-GGUF', 5.9, true),
  entry('qwen3.5-9b', 'Qwen3.5 9B', 'unsloth/Qwen3.5-9B-GGUF', 5.6, true),
  entry('qwen3.5-4b-mtp', 'Qwen3.5 4B', 'unsloth/Qwen3.5-4B-MTP-GGUF', 3.8, true, 'fast'),
  entry('phi-5-mini', 'Phi 5 mini', 'unsloth/Phi-5-mini-GGUF', 2.4, true, 'fast'),
  entry('lfm2.5-1.2b', 'LFM2.5 1.2B', 'LiquidAI/LFM2.5-1.2B-GGUF', 0.8, true, 'fast'),
  entry('granite-4-tiny', 'Granite 4 Tiny', 'unsloth/granite-4-tiny-GGUF', 4.1, true, 'fast'),
  entry('smollm3-3b', 'SmolLM3 3B', 'unsloth/SmolLM3-3B-GGUF', 1.9, true, 'fast'),
  entry('ministral-4-8b', 'Ministral 4 8B', 'unsloth/Ministral-4-8B-GGUF', 5.0, true),
  entry('qwen3.5-14b', 'Qwen3.5 14B', 'unsloth/Qwen3.5-14B-GGUF', 9.1, true),
  entry('gemma-4-27b', 'Gemma 4 27B', 'unsloth/gemma-4-27b-it-GGUF', 16.2, true, 'intelligent'),
  entry('olmo-3-7b', 'OLMo 3 7B', 'unsloth/OLMo-3-7B-GGUF', 4.6, true),
  entry('qwen3.8-35b-a3b', 'Qwen3.8 35B A3B', 'unsloth/Qwen3.8-35B-A3B-GGUF', 21, false),
  entry('lfm2.5-24b-a2b', 'LFM2.5 24B A2B', 'LiquidAI/LFM2.5-24B-A2B-GGUF', 13.6, false),
  entry('mistral-small-4', 'Mistral Small 4', 'unsloth/Mistral-Small-4-GGUF', 14.2, false),
  entry('granite-4-small', 'Granite 4 Small', 'unsloth/granite-4-small-GGUF', 9.8, false),
  entry('llama-4.2-8b', 'Llama 4.2 8B', 'unsloth/Llama-4.2-8B-GGUF', 5.1, false),
  entry('deepseek-r2-lite', 'DeepSeek R2 Lite', 'unsloth/DeepSeek-R2-Lite-GGUF', 10.4, false),
];
const pick = (id) => {
  const e = CATALOG.find((m) => m.id === id);
  return {
    modelId: id,
    displayName: e.displayName,
    quant: 'UD-Q4_K_XL',
    launchMode: 'fast-text',
    vision: false,
    bytes: e.quants[0].bytes,
    downloaded: e.downloaded,
  };
};
const RECOMMENDATION = {
  modelId: 'gemma-4-12b',
  quant: 'UD-Q4_K_XL',
  tier: 'balanced',
  rationale: 'fits this Mac',
  simpleSet: [],
  // The Intelligent pick is NOT on disk, so one preset shows the download state.
  tierModels: {
    fast: pick('qwen3.5-4b-mtp'),
    balanced: pick('gemma-4-12b'),
    intelligent: pick('qwen3.8-35b-a3b'),
  },
};

/* Pinned sets, mixed on purpose: a not-downloaded pin sits FIRST in the user's
   order, so a menu that does not sort shows it above the ones that run. */
const PINS = {
  0: [],
  3: ['lfm2.5-24b-a2b', 'qwen3.8-27b', 'phi-5-mini'],
  12: [
    'mistral-small-4',
    'qwen3.8-27b',
    'bonsai-2-27b',
    'llama-4.2-8b',
    'gemma-4-27b',
    'qwen3.5-14b',
    'ministral-4-8b',
    'olmo-3-7b',
    'qwen3.5-9b',
    'granite-4-tiny',
    'smollm3-3b',
    'lfm2.5-1.2b',
  ],
};
const DEFAULT_SLOTS = [
  { id: 'fast', label: 'Fast', modelId: null, tier: 'fast' },
  { id: 'balanced', label: 'Balanced', modelId: null, tier: 'balanced' },
  { id: 'intelligent', label: 'Intelligent', modelId: null, tier: 'intelligent' },
];

const home = probeHome('model-selector-look');
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify(
    {
      modelSelection: { mode: 'tier', tier: 'balanced' },
      theme: { flavor: 'bobble', mode: THEME },
      onboardingComplete: true,
    },
    null,
    2,
  )}\n`,
);

const { app, page, check, finish } = await launchApp('model-selector-look', {
  args: ['--', '--piE2E=1'],
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { theme: THEME, phase: PHASE };
const shots = [];

/** Shoot the union of the boxes of `selectors` (whatever is on screen), padded. */
async function shotOf(name, selectors, pad = 14) {
  const box = await page.evaluate((sels) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const s of sels) {
      for (const el of document.querySelectorAll(s)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        x0 = Math.min(x0, r.left);
        y0 = Math.min(y0, r.top);
        x1 = Math.max(x1, r.right);
        y1 = Math.max(y1, r.bottom);
      }
    }
    return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
  }, selectors);
  const file = path.join(OUT, `${THEME}-${name}.png`);
  const vp = page.viewportSize() ?? { width: 1280, height: 800 };
  if (box === null) {
    await page.screenshot({ path: file });
  } else {
    const x = Math.max(0, Math.floor(box.x0 - pad));
    const y = Math.max(0, Math.floor(box.y0 - pad));
    await page.screenshot({
      path: file,
      clip: {
        x,
        y,
        width: Math.min(vp.width - x, Math.ceil(box.x1 - box.x0 + pad * 2)),
        height: Math.min(vp.height - y, Math.ceil(box.y1 - box.y0 + pad * 2)),
      },
    });
  }
  shots.push(file);
  return file;
}

const MENU = '[data-testid="footer-model-menu"]';
const FLYOUT = '[data-testid="footer-more-models-panel"]';

/** What scrolls in the open menu, and where its fixed parts sit. */
const measureMenu = () =>
  page.evaluate(
    ([menuSel]) => {
      const menu = document.querySelector(menuSel);
      if (menu === null) return null;
      const list = menu.querySelector('[data-testid="quick-pinned-list"]');
      const top = (sel) => {
        const el = menu.querySelector(sel);
        return el === null ? null : Math.round(el.getBoundingClientRect().top);
      };
      const manage = menu.querySelector('[data-testid="footer-open-manager"]');
      const pinned = [...menu.querySelectorAll('[data-testid="footer-favourite"]')];
      const presets = [...menu.querySelectorAll('[data-testid="footer-tier"]')];
      return {
        menuH: Math.round(menu.getBoundingClientRect().height),
        menuScroll: menu.scrollHeight - menu.clientHeight,
        menuOverflowY: getComputedStyle(menu).overflowY,
        listScroll: list === null ? null : list.scrollHeight - list.clientHeight,
        listH: list === null ? null : Math.round(list.getBoundingClientRect().height),
        listOverflowY: list === null ? null : getComputedStyle(list).overflowY,
        autoTop: top('[data-testid="footer-auto"]'),
        manageTop: top('[data-testid="footer-open-manager"]'),
        moreTop: top('[data-testid="footer-more-models"]'),
        // A chevron is a trailing glyph slot; the old row drew it in the hint.
        manageHasChevron:
          manage === null
            ? null
            : manage.querySelector('.pd-menu-hint .pd-icon, .pd-menu-check .pd-icon') !== null,
        manageHasPopup: manage?.getAttribute('aria-haspopup') ?? null,
        pinnedCount: pinned.length,
        pinnedDownloaded: pinned.map((r) => r.getAttribute('data-downloaded')),
        pinnedMarked: pinned.filter((r) => r.querySelector('[data-testid="model-state"]') !== null)
          .length,
        presetsCount: presets.length,
        presetsMarked: presets.filter(
          (r) => r.querySelector('[data-testid="model-state"]') !== null,
        ).length,
        presetsDownloaded: presets.map((r) => r.getAttribute('data-downloaded')),
        // The real rows, as drawn: "name | state".
        pinnedRows: pinned.map((r) => r.innerText.replace(/\s+/g, ' ').trim()),
        presetRows: presets.map((r) => r.innerText.replace(/\s+/g, ' ').trim()),
        menuRect: (() => {
          const b = menu.getBoundingClientRect();
          return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)];
        })(),
      };
    },
    [MENU],
  );

async function openMenu() {
  await page.evaluate(() => window.__llm_store?.().getState().refreshCatalog());
  await page.click('[data-testid="footer-model-chip"]');
  await page.waitForSelector(MENU, { timeout: 5000 });
  await sleep(500);
}
async function closeMenus() {
  for (let i = 0; i < 3; i++) {
    if ((await page.$(MENU)) === null) break;
    await page.keyboard.press('Escape');
    await sleep(250);
  }
}
const setQuickMenu = (cfg) =>
  page.evaluate(async (c) => {
    await window.__settings_store?.().getState().update({ modelQuickMenu: c });
  }, cfg);
const quickMenu = () =>
  page.evaluate(() => window.__settings_store?.().getState().settings.modelQuickMenu ?? null);

/** Downloaded flags must read 'true…true false…false' — downloaded first. */
const sortedDownloadedFirst = (flags) => {
  const firstNot = flags.indexOf('false');
  return firstNot === -1 || flags.slice(firstNot).every((f) => f === 'false');
};

try {
  await page.setViewportSize({ width: 1280, height: 800 });
  await stubModelsIpc(app);
  // This probe's catalog and recommendation, over the fixture's.
  await app.evaluate(
    ({ ipcMain }, data) => {
      ipcMain.removeHandler('llm:list-catalog');
      ipcMain.handle('llm:list-catalog', () => ({
        models: data.catalog,
        hardware: data.hardware,
        recommendedModelId: data.recommendation.modelId,
        recommendation: data.recommendation,
      }));
    },
    {
      catalog: CATALOG,
      recommendation: RECOMMENDATION,
      hardware: {
        totalRamGB: 24,
        chip: 'Apple M4 Pro',
        isAppleSilicon: true,
        platform: 'darwin',
        gpuVendor: 'apple',
        unifiedMemory: true,
        usableMemoryGB: 18,
      },
    },
  );
  await page.evaluate(async () => {
    const st = window.__llm_store?.().getState();
    await st?.refreshCatalog();
    st?.applyStatus({
      ...st.status,
      phase: 'ready',
      serverRunning: true,
      model: {
        id: 'gemma-4-12b',
        displayName: 'Gemma 4 12B',
        quant: 'UD-Q4_K_XL',
        contextWindow: 32768,
      },
    });
  });
  // The theme the run asked for, whatever the settings round trip did.
  await page.evaluate((t) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', t);
  }, THEME);
  await sleep(600);

  // ── the dropdown at 0, 3 and 12 pinned ──────────────────────────────────
  for (const n of [0, 3, 12]) {
    await setQuickMenu({ favourites: PINS[n], slots: DEFAULT_SLOTS });
    await sleep(300);
    await openMenu();
    const m = await measureMenu();
    results[`pinned${n}`] = m;
    console.log(`  ${n} pinned: ${JSON.stringify(m)}`);
    await shotOf(`menu-pinned-${n}`, [MENU]);

    if (n === 12) {
      // Scroll whatever scrolls; the fixed parts must not move.
      const scroller = AFTER ? `${MENU} [data-testid="quick-pinned-list"]` : MENU;
      const s = await page.$(scroller);
      if (s !== null) {
        const b = await s.boundingBox();
        if (b !== null) {
          await page.mouse.move(b.x + b.width / 2, b.y + Math.min(40, b.height / 2));
          await page.mouse.wheel(0, 600);
          await sleep(400);
        }
      }
      const scrolled = await measureMenu();
      results.pinned12Scrolled = scrolled;
      console.log(`  12 pinned, scrolled: ${JSON.stringify(scrolled)}`);
      await shotOf('menu-pinned-12-scrolled', [MENU]);
      if (AFTER) {
        check(m.menuScroll <= 1, `12 pinned: the whole menu scrolls (${m.menuScroll}px)`);
        check(
          (m.listScroll ?? 0) > 20,
          `12 pinned: the pinned list does not scroll (${m.listScroll})`,
        );
        check(
          scrolled.autoTop === m.autoTop && scrolled.manageTop === m.manageTop,
          `12 pinned: scrolling moved the header or footer (${m.autoTop}/${m.manageTop} → ${scrolled.autoTop}/${scrolled.manageTop})`,
        );
      }
      await page.mouse.move(5, 5);
    }

    if (AFTER) {
      check(m.manageHasChevron === false, `${n} pinned: "Manage models" still draws a chevron`);
      check(m.manageHasPopup === null, `${n} pinned: "Manage models" claims a submenu`);
      check(m.menuScroll <= 1, `${n} pinned: the whole menu scrolls (${m.menuScroll}px)`);
      check(
        n === 0 || (m.listH ?? 0) >= 26,
        `${n} pinned: the pinned list is shorter than a row (${m.listH}px)`,
      );
      check(
        m.pinnedCount === PINS[n].length,
        `${n} pinned: ${m.pinnedCount} pinned rows shown (a pin that is not on disk vanished?)`,
      );
      check(
        m.pinnedMarked === m.pinnedCount,
        `${n} pinned: ${m.pinnedCount - m.pinnedMarked} pinned rows do not say whether they are downloaded`,
      );
      check(
        m.presetsMarked === m.presetsCount,
        `${n} pinned: ${m.presetsCount - m.presetsMarked} presets do not say whether they are downloaded`,
      );
      check(
        sortedDownloadedFirst(m.pinnedDownloaded),
        `${n} pinned: pinned rows are not downloaded-first (${m.pinnedDownloaded.join(',')})`,
      );
    }

    // ── More models: hover, never click ──
    if (n !== 0) {
      await page.hover('[data-testid="footer-more-models"]');
      await page.waitForSelector(FLYOUT, { timeout: 5000 }).catch(() => undefined);
      await sleep(700);
      const more = await page.evaluate((sel) => {
        const panel = document.querySelector(sel);
        if (panel === null) return null;
        const rows = [...panel.querySelectorAll('[data-testid="quick-menu-row"]')];
        const search = panel.querySelector('[data-testid="quick-menu-search"]');
        const searchBox = search?.closest('.pd-quickmenu-search') ?? search;
        return {
          rows: rows.length,
          downloaded: rows.map((r) => r.getAttribute('data-downloaded')),
          names: rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()),
          side: panel.getAttribute('data-side'),
          rect: (() => {
            const b = panel.getBoundingClientRect();
            return [
              Math.round(b.left),
              Math.round(b.top),
              Math.round(b.right),
              Math.round(b.bottom),
            ];
          })(),
          panelScroll: panel.scrollHeight - panel.clientHeight,
          marked: rows.filter((r) => r.querySelector('[data-testid="model-state"]') !== null)
            .length,
          searchH: searchBox === null ? null : Math.round(searchBox.getBoundingClientRect().height),
          // 2026-11-14: the search is words over an inset hairline, no fill; and a
          // model on this Mac shows no size (one that is not still says what it fetches).
          searchFill: searchBox === null ? null : getComputedStyle(searchBox).backgroundColor,
          searchLine: (() => {
            if (searchBox === null) return null;
            const a = getComputedStyle(searchBox, '::after');
            if (a.content === 'none' || a.content === 'normal') return null;
            const b = searchBox.getBoundingClientRect();
            const p = panel.getBoundingClientRect();
            return {
              color: a.backgroundColor,
              insetLeft: Math.round(b.left + Number.parseFloat(a.left) - p.left),
              insetRight: Math.round(p.right - (b.right - Number.parseFloat(a.right))),
            };
          })(),
          onDiskSizes: rows
            .filter((r) => r.getAttribute('data-downloaded') === 'true')
            .map((r) => r.querySelector('[data-state="on-disk"]')?.textContent?.trim() ?? '')
            .filter((t) => t !== '').length,
          remoteSizes: rows
            .filter((r) => r.getAttribute('data-downloaded') === 'false')
            .map((r) => r.querySelector('[data-state="not-downloaded"]')?.textContent?.trim() ?? '')
            .filter((t) => t !== '').length,
          menuOnDiskSizes: [
            ...document.querySelectorAll(
              '[data-testid="footer-model-menu"] [data-testid="model-state"][data-state="on-disk"]',
            ),
          ].filter((e) => (e.textContent ?? '').trim() !== '').length,
          rowH:
            rows[0] === undefined
              ? null
              : Math.round(
                  (rows[0].querySelector('.pd-quickmenu-pick') ?? rows[0]).getBoundingClientRect()
                    .height,
                ),
        };
      }, FLYOUT);
      results[`more${n}`] = more;
      console.log(`  ${n} pinned, More models: ${JSON.stringify(more)}`);
      await shotOf(`more-models-pinned-${n}`, [MENU, FLYOUT]);
      if (AFTER && more !== null) {
        check(
          more.rows === CATALOG.length,
          `More models lists ${more.rows} of ${CATALOG.length} models`,
        );
        check(more.marked === more.rows, `More models: ${more.rows - more.marked} rows unmarked`);
        check(
          sortedDownloadedFirst(more.downloaded),
          `More models is not downloaded-first (${more.downloaded.join(',')})`,
        );
        check(
          more.searchH !== null && more.rowH !== null && Math.abs(more.searchH - more.rowH) <= 6,
          `the search row (${more.searchH}px) is not a menu row's height (${more.rowH}px)`,
        );
      }
      if (!AFTER && n === 3 && (await page.$('[data-testid="quick-menu-edit-toggle"]')) !== null) {
        // The old way to change a preset: a second mode at the foot of the flyout.
        // A DOM click: the pointer's path to the flyout crosses other rows.
        await page.$eval('[data-testid="quick-menu-edit-toggle"]', (el) => el.click());
        await sleep(400);
        await shotOf('more-models-customise', [MENU, FLYOUT]);
      }
      if (n === 12) {
        await page.fill('[data-testid="quick-menu-search"]', 'qwen').catch(() => undefined);
        await sleep(400);
        await shotOf('more-models-search', [MENU, FLYOUT]);
      }
    }
    await closeMenus();
  }

  if (AFTER) {
    // ── presets: collapse, then change one right there ─────────────────────
    await setQuickMenu({ favourites: PINS[3], slots: DEFAULT_SLOTS });
    await sleep(300);
    await openMenu();
    await page.click('[data-testid="presets-collapse"]');
    await sleep(350);
    const collapsed = await page.evaluate(() => ({
      rows: document.querySelectorAll('[data-testid="footer-tier"]').length,
      saved:
        window.__settings_store?.().getState().settings.modelQuickMenu?.presetsCollapsed ?? null,
    }));
    results.collapsed = collapsed;
    check(
      collapsed.rows === 0 && collapsed.saved === true,
      `collapsing the presets: ${collapsed.rows} rows left, saved ${collapsed.saved}`,
    );
    await shotOf('menu-presets-collapsed', [MENU]);
    await page.click('[data-testid="presets-collapse"]');
    await sleep(350);
    const expanded = await page.evaluate(() => ({
      rows: document.querySelectorAll('[data-testid="footer-tier"]').length,
      saved:
        window.__settings_store?.().getState().settings.modelQuickMenu?.presetsCollapsed ?? null,
    }));
    results.expanded = expanded;
    check(
      expanded.rows === 3 && expanded.saved !== true,
      `expanding the presets: ${expanded.rows} rows, saved ${expanded.saved}`,
    );
    await shotOf('menu-presets-expanded', [MENU]);

    await page.click('[data-testid="presets-edit"]');
    await sleep(350);
    await shotOf('menu-presets-editing', [MENU]);
    const editingM = await measureMenu();
    results.editing = editingM;
    check(editingM.menuScroll <= 1, `edit mode: the whole menu scrolls (${editingM.menuScroll}px)`);
    check(
      (editingM.listH ?? 0) >= 28,
      `edit mode: the pinned list shrank below a row (${editingM.listH}px)`,
    );
    // Re-point Fast at another model, from the row's own flyout.
    await page.hover('[data-testid="preset-edit-fast"]');
    await page.waitForSelector('[data-testid="preset-flyout-fast"]', { timeout: 5000 });
    await sleep(500);
    await shotOf('menu-preset-flyout', [MENU, '[data-testid="preset-flyout-fast"]']);
    await page.click(
      '[data-testid="preset-flyout-fast"] [data-testid="quick-menu-pick"][data-model="phi-5-mini"]',
    );
    await sleep(400);
    let cfg = await quickMenu();
    check(
      cfg?.slots.find((s) => s.id === 'fast')?.modelId === 'phi-5-mini',
      `re-pointing Fast in the menu did not persist (${JSON.stringify(cfg?.slots)})`,
    );
    // Add a preset right there.
    await page.hover('[data-testid="preset-add-menu"]');
    await page.waitForSelector('[data-testid="preset-flyout-new"]', { timeout: 5000 });
    await sleep(400);
    await page.fill('[data-testid="preset-flyout-new"] [data-testid="preset-name"]', 'Writing');
    await page.click(
      '[data-testid="preset-flyout-new"] [data-testid="quick-menu-pick"][data-model="gemma-4-27b"]',
    );
    await sleep(400);
    cfg = await quickMenu();
    const writing = cfg?.slots.find((s) => s.label === 'Writing');
    check(
      writing?.modelId === 'gemma-4-27b',
      `adding a preset in the menu did not persist (${JSON.stringify(cfg?.slots)})`,
    );
    await shotOf('menu-presets-added', [MENU]);
    const added4 = await page.evaluate((sel) => {
      const menu = document.querySelector(sel);
      return {
        menuScroll: menu.scrollHeight - menu.clientHeight,
        rowHeights: [...menu.querySelectorAll('[data-testid^="preset-edit-"]')].map((r) =>
          Math.round(r.getBoundingClientRect().height),
        ),
      };
    }, MENU);
    results.editingFourPresets = added4;
    console.log(`  four presets in edit mode: ${JSON.stringify(added4)}`);
    check(
      added4.menuScroll <= 1 && added4.rowHeights.every((h) => h >= 36),
      `four presets in edit mode: squashed rows or a scrolling menu (${JSON.stringify(added4)})`,
    );
    await closeMenus();

    // ── the Models page's preset editor ─────────────────────────────────────
    await setQuickMenu({ favourites: PINS[3], slots: DEFAULT_SLOTS });
    await sleep(300);
    await page.click('[data-testid="nav-model-management"]');
    await page.waitForSelector('[data-testid="models-tab-device"]', { timeout: 15_000 });
    await page.click('[data-testid="models-tab-device"]');
    await page.waitForSelector('[data-testid="preset-editor"]', { timeout: 10_000 });
    await sleep(700);
    const EDITOR = '[data-testid="preset-editor"]';
    await shotOf('editor-0-start', [EDITOR]);
    await page.screenshot({ path: path.join(OUT, `${THEME}-editor-page.png`) });
    shots.push(path.join(OUT, `${THEME}-editor-page.png`));
    const slotOf = (c, id) => c?.slots.find((s) => s.id === id);

    /**
     * A REAL DRAG: press on the source, move in steps (past the 4px threshold,
     * then across), optionally shoot mid-air, release over the target. Pointer
     * events all the way, the same path a trackpad takes.
     */
    async function drag(fromSel, toSel, { shoot = null, toPoint = null } = {}) {
      // The source on screen first, as a person would scroll to it.
      await page.$eval(fromSel, (el) => el.scrollIntoView({ block: 'nearest' }));
      await sleep(200);
      const fb = await (await page.$(fromSel))?.boundingBox();
      if (fb === undefined || fb === null) throw new Error(`no drag source ${fromSel}`);
      const sx = fb.x + Math.min(40, fb.width / 2);
      const sy = fb.y + fb.height / 2;
      await page.mouse.move(sx, sy);
      await page.mouse.down();
      await page.mouse.move(sx + 6, sy + 3, { steps: 3 });
      let tx;
      let ty;
      if (toPoint !== null) {
        [tx, ty] = toPoint;
      } else {
        /* A target above the fold: carry the model to the scroll area's top
           edge and hold it there until the page has scrolled the target in —
           the editor's edge scroll, driven for real. */
        const area = await (await page.$('[data-testid="models-content"]')).boundingBox();
        for (let i = 0; i < 60; i++) {
          const tb = await (await page.$(toSel))?.boundingBox();
          if (tb !== undefined && tb !== null && tb.y >= area.y + 60) break;
          await page.mouse.move(sx, area.y + 8, { steps: 4 });
          await sleep(120);
        }
        // Out of the edge zone before aiming, or the page keeps scrolling under the aim.
        await page.mouse.move(sx, area.y + area.height / 2, { steps: 4 });
        await sleep(250);
        const tb = await (await page.$(toSel))?.boundingBox();
        if (tb === undefined || tb === null) throw new Error(`no drop target ${toSel}`);
        tx = tb.x + tb.width / 2;
        ty = tb.y + tb.height / 2;
      }
      await page.mouse.move(tx, ty, { steps: 14 });
      await sleep(250);
      let mid = null;
      if (shoot !== null) {
        mid = await page.evaluate(() => {
          const g = document.querySelector('[data-testid="preset-drag-ghost"]');
          const over = document.querySelector('[data-qe-drop][data-over="true"]');
          return {
            ghost: g === null ? null : g.textContent,
            over: over?.getAttribute('data-qe-drop') ?? null,
            editorDragging: document
              .querySelector('[data-testid="preset-editor"]')
              ?.getAttribute('data-dragging'),
          };
        });
        await shotOf(shoot, [EDITOR, '[data-testid="preset-drag-ghost"]']);
      }
      await page.mouse.up();
      await sleep(450);
      return mid;
    }

    // 1. Drag a chat model from the list onto Fast — shot mid-air.
    const mid = await drag(
      '[data-testid="model-row-qwen3.8-27b"] .pd-mac-open',
      '[data-testid="preset-slot-fast"]',
      {
        shoot: 'editor-1-drag-in-progress',
      },
    );
    results.dragMidAir = mid;
    console.log(`  mid-drag: ${JSON.stringify(mid)}`);
    check(
      mid?.ghost?.includes('Qwen3.8 27B') === true && mid?.over === 'preset:fast',
      `mid-drag: no ghost or no highlighted target (${JSON.stringify(mid)})`,
    );
    cfg = await quickMenu();
    check(
      slotOf(cfg, 'fast')?.modelId === 'qwen3.8-27b',
      `dragging Qwen3.8 27B onto Fast did not bind it (${JSON.stringify(cfg?.slots)})`,
    );
    check(
      (await page.$('[data-testid="preset-drag-ghost"]')) === null,
      'the drag ghost stayed after the drop',
    );
    await shotOf('editor-2-dragged-in', [EDITOR]);

    // 2. The minus badge, measured: the minus's ink box centred on the disc.
    const badge = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="preset-remove-fast"]');
      const p = b?.querySelector('path');
      if (b === null || p === null || p === undefined) return null;
      const br = b.getBoundingClientRect();
      const pr = p.getBoundingClientRect();
      return {
        disc: { w: br.width, h: br.height },
        dx: Math.round((pr.left + pr.width / 2 - (br.left + br.width / 2)) * 100) / 100,
        dy: Math.round((pr.top + pr.height / 2 - (br.top + br.height / 2)) * 100) / 100,
        inkW: Math.round(pr.width * 100) / 100,
        box: { x: br.left, y: br.top },
      };
    });
    results.minusBadge = badge;
    console.log(`  minus badge: ${JSON.stringify(badge)}`);
    check(
      badge !== null && Math.abs(badge.dx) <= 0.5 && Math.abs(badge.dy) <= 0.5,
      `the minus is off the disc centre (${JSON.stringify(badge)})`,
    );
    if (badge !== null) {
      const f = path.join(OUT, `${THEME}-editor-minus-badge-zoom.png`);
      await page.screenshot({
        path: f,
        clip: { x: badge.box.x - 10, y: badge.box.y - 10, width: 38, height: 38 },
      });
      shots.push(f);
    }

    // 3. Take it off with the minus badge: Fast goes back to the app's pick.
    await page.click('[data-testid="preset-remove-fast"]');
    await sleep(400);
    cfg = await quickMenu();
    check(
      slotOf(cfg, 'fast')?.modelId === null && slotOf(cfg, 'fast')?.label === 'Fast',
      `the minus badge did not hand Fast back to the app (${JSON.stringify(cfg?.slots)})`,
    );
    check(cfg?.slots.length === 3, `a default preset was deleted (${cfg?.slots.length})`);
    await shotOf('editor-3-minus-removed', [EDITOR]);

    // 4. Drag one onto Balanced, then drag the chip OFF onto the list heading.
    await drag(
      '[data-testid="model-row-gemma-4-27b"] .pd-mac-open',
      '[data-testid="preset-slot-balanced"]',
    );
    cfg = await quickMenu();
    check(
      slotOf(cfg, 'balanced')?.modelId === 'gemma-4-27b',
      `dragging Gemma 4 27B onto Balanced did not bind it (${JSON.stringify(cfg?.slots)})`,
    );
    const offMid = await drag(
      '[data-testid="preset-chip-balanced"]',
      '[data-testid="device-group-text"] h2',
      { shoot: 'editor-4-drag-off-in-progress' },
    );
    results.dragOffMidAir = offMid;
    check(offMid?.over === null, `dragging off: a target lit up (${JSON.stringify(offMid)})`);
    cfg = await quickMenu();
    check(
      slotOf(cfg, 'balanced')?.modelId === null,
      `dragging the model off Balanced did not clear it (${JSON.stringify(cfg?.slots)})`,
    );

    // 5. Escape mid-drag cancels: nothing changes.
    const before = JSON.stringify(await quickMenu());
    {
      await page.$eval('[data-testid="preset-editor"]', (el) => el.scrollIntoView());
      await sleep(200);
      const fb = await (
        await page.$('[data-testid="model-row-bonsai-2-27b"] .pd-mac-open')
      ).boundingBox();
      const tb = await (await page.$('[data-testid="preset-slot-intelligent"]')).boundingBox();
      await page.mouse.move(fb.x + 30, fb.y + fb.height / 2);
      await page.mouse.down();
      await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 12 });
      await sleep(200);
      await page.keyboard.press('Escape');
      await sleep(150);
      await page.mouse.up();
      await sleep(350);
    }
    check(JSON.stringify(await quickMenu()) === before, 'Escape did not cancel the drag');

    // 6. Add a preset: its name is under the cursor; type, Enter; drop a model on it.
    await page.click('[data-testid="preset-add"]');
    await sleep(400);
    await page.keyboard.type('Long reads');
    await page.keyboard.press('Enter');
    await sleep(400);
    cfg = await quickMenu();
    const added = cfg?.slots.find((s) => s.label === 'Long reads');
    check(added !== undefined, `adding a preset did not persist (${JSON.stringify(cfg?.slots)})`);
    check(
      added?.id === 'new-preset' && added?.tier === undefined,
      `the new preset's id is not derived from its first label (${JSON.stringify(added)})`,
    );
    if (added !== undefined) {
      await drag(
        '[data-testid="model-row-qwen3.5-14b"] .pd-mac-open',
        `[data-testid="preset-slot-${added.id}"]`,
      );
      cfg = await quickMenu();
      check(
        slotOf(cfg, added.id)?.modelId === 'qwen3.5-14b',
        `dropping Qwen3.5 14B on the new preset did not bind it (${JSON.stringify(cfg?.slots)})`,
      );
      // Move it from the new preset onto Intelligent: it leaves where it was.
      await drag(
        `[data-testid="preset-chip-${added.id}"]`,
        '[data-testid="preset-slot-intelligent"]',
      );
      cfg = await quickMenu();
      check(
        slotOf(cfg, 'intelligent')?.modelId === 'qwen3.5-14b' &&
          slotOf(cfg, added.id)?.modelId === null,
        `moving a chip between presets did not move it (${JSON.stringify(cfg?.slots)})`,
      );
      await shotOf('editor-5-added-and-moved', [EDITOR]);
      // And back again, so the chat's menu shows the new preset with a model.
      await drag(
        '[data-testid="preset-chip-intelligent"]',
        `[data-testid="preset-slot-${added.id}"]`,
      );
    }

    // 7. Pinned: drag a model in, unpin one with its badge, drag one off.
    await drag(
      '[data-testid="model-row-bonsai-2-27b"] .pd-mac-open',
      '[data-testid="preset-pinned"]',
    );
    cfg = await quickMenu();
    check(
      cfg?.favourites.includes('bonsai-2-27b') === true,
      `dragging Bonsai into Pinned did not pin it (${JSON.stringify(cfg?.favourites)})`,
    );
    await page.click('[data-testid="pinned-remove-phi-5-mini"]');
    await sleep(400);
    await drag('[data-testid="pinned-chip-qwen3.8-27b"]', null, { toPoint: [40, 760] });
    cfg = await quickMenu();
    check(
      !cfg?.favourites.includes('phi-5-mini') && !cfg?.favourites.includes('qwen3.8-27b'),
      `unpinning from the editor failed (${JSON.stringify(cfg?.favourites)})`,
    );
    const pinOrder = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid^="pinned-chip-"]')].map((c) => [
        c.getAttribute('data-testid'),
        c.getAttribute('data-downloaded'),
      ]),
    );
    results.editorPins = pinOrder;
    console.log(`  editor pins: ${JSON.stringify(pinOrder)}`);
    check(
      sortedDownloadedFirst(pinOrder.map((p) => p[1])),
      `editor pins not downloaded-first (${JSON.stringify(pinOrder)})`,
    );

    // 8. Keyboard path: choose Intelligent's model from its chevron list.
    await page.focus('[data-testid="preset-choose-intelligent"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-testid="preset-choose-menu-intelligent"]', { timeout: 5000 });
    await sleep(300);
    await shotOf('editor-6-choose-menu', [
      EDITOR,
      '[data-testid="preset-choose-menu-intelligent"]',
    ]);
    await page.click(
      '[data-testid="preset-choose-menu-intelligent"] [data-testid="quick-menu-pick"][data-model="qwen3.8-27b"]',
    );
    await sleep(400);
    cfg = await quickMenu();
    check(
      slotOf(cfg, 'intelligent')?.modelId === 'qwen3.8-27b',
      `choosing Intelligent's model from its list failed (${JSON.stringify(cfg?.slots)})`,
    );
    await shotOf('editor-7-final', [EDITOR]);
    results.finalQuickMenu = cfg;

    // The persisted file in the throwaway HOME says the same.
    const onDisk = JSON.parse(readFileSync(path.join(home, '.bobble', 'settings.json'), 'utf8'));
    results.persisted = onDisk.modelQuickMenu;
    check(
      JSON.stringify(onDisk.modelQuickMenu?.slots) === JSON.stringify(cfg?.slots) &&
        JSON.stringify(onDisk.modelQuickMenu?.favourites) === JSON.stringify(cfg?.favourites),
      `settings.json differs from the store (${JSON.stringify(onDisk.modelQuickMenu)})`,
    );

    // And the chat's menu reads the result.
    await page.click('[data-testid="new-chat"]').catch(() => undefined);
    await page.waitForSelector('[data-testid="footer-model-chip"]', { timeout: 10_000 });
    await sleep(500);
    await openMenu();
    await shotOf('menu-after-editor', [MENU]);
    const labels = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="footer-tier"]')].map((r) =>
        r.querySelector('.pd-menu-item-title')?.textContent?.trim(),
      ),
    );
    results.menuAfterEditor = labels;
    const afterM = await measureMenu();
    results.menuAfterEditorMeasure = afterM;
    check(
      afterM.menuScroll <= 1 && (afterM.listH ?? 0) >= 26,
      `after the editor: the menu scrolls or the pins vanished (${JSON.stringify(afterM)})`,
    );
    console.log(`  menu presets after the editor: ${labels.join(', ')}`);
    check(
      labels.join('|') === 'Fast|Balanced|Intelligent|Long reads',
      `the chat menu does not reflect the editor (${labels.join(', ')})`,
    );
    await closeMenus();
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.stack : e}`);
} finally {
  writeFileSync(
    path.join(OUT, `${THEME}-results.json`),
    `${JSON.stringify({ ...results, shots: shots.map((f) => path.relative(REPO_ROOT, f)) }, null, 2)}\n`,
  );
  await finish();
}
