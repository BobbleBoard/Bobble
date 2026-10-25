/**
 * THE MODEL MENU, CLEANED UP — the user, 2026-10-25, beside Anthropic's model
 * menu: "remove the model manager link from the model selector modal and just
 * clean it up … show a download on hover of a not downloaded model rather than
 * right there, ensure the hover highlight isn't lopsided in it's right margin
 * being too big … and the text being pushed to the left a bit on the pinned
 * model sizes. the dividing lines … don't need to go all the way edge to edge
 * and if there's going to be a button in a button, make sure it's clear which
 * one is hovered … grey out the ones that need download and don't highlight on
 * hover."
 *
 * Opens the chat's model menu over a stubbed catalog (three pins, one not on
 * disk; the Intelligent preset not on disk), measures each of those, and shoots
 * the menu at rest and under the pointer. Hidden window, no model.
 *
 *   THEME=light|dark TAG=before|after node tests/e2e/model-menu-clean-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stubModelsIpc } from './_models-fixture.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const THEME = process.env.THEME === 'dark' ? 'dark' : 'light';
const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'model-menu-2026-10-25'),
  TAG,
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

const home = probeHome('model-menu-clean-look');
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify(
    {
      modelSelection: { mode: 'model', modelId: 'qwen3.8-27b' },
      theme: { flavor: 'bobble', mode: THEME },
      onboardingComplete: true,
    },
    null,
    2,
  )}\n`,
);

const { app, page, check, finish } = await launchApp('model-menu-clean-look', {
  args: ['--', '--piE2E=1'],
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

  await page.evaluate(
    async (c) => {
      await window.__settings_store?.().getState().update({ modelQuickMenu: c });
    },
    { favourites: ['lfm2.5-24b-a2b', 'qwen3.8-27b', 'phi-5-mini'], slots: DEFAULT_SLOTS },
  );
  await sleep(300);
  await page.evaluate(() => window.__llm_store?.().getState().refreshCatalog());
  await page.click('[data-testid="footer-model-chip"]');
  await page.waitForSelector(MENU, { timeout: 5000 });
  await sleep(500);
  await page.mouse.move(5, 5);
  await sleep(300);
  await shotOf('01-rest', [MENU]);

  const geo = await page.evaluate((menuSel) => {
    const menu = document.querySelector(menuSel);
    const m = menu.getBoundingClientRect();
    const gaps = (el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left - m.left), right: Math.round(m.right - r.right) };
    };
    const auto = menu.querySelector('[data-testid="footer-auto"]');
    const pins = [...menu.querySelectorAll('[data-testid="footer-favourite"]')];
    const onDisk = pins.find((p) => p.getAttribute('data-downloaded') === 'true');
    const notOnDisk = pins.find((p) => p.getAttribute('data-downloaded') === 'false');
    const sizeRight = (row) => {
      const s = row?.querySelector('.pd-qm-size');
      return s === null || s === undefined
        ? null
        : Math.round(m.right - s.getBoundingClientRect().right);
    };
    const presets = [...menu.querySelectorAll('[data-testid="footer-tier"]')];
    const presetOnDisk = presets.find((p) => p.getAttribute('data-downloaded') === 'true');
    const seps = [...menu.querySelectorAll('.pd-menu-separator')].map((s) => {
      const r = s.getBoundingClientRect();
      return { left: Math.round(r.left - m.left), right: Math.round(m.right - r.right) };
    });
    const dl = notOnDisk?.querySelector('button[data-testid^="tier-download-"]');
    const dlStyle = dl === null || dl === undefined ? null : getComputedStyle(dl);
    return {
      manage: menu.querySelector('[data-testid="footer-open-manager"]') !== null,
      more: menu.querySelector('[data-testid="footer-more-models"]') !== null,
      autoGaps: gaps(auto),
      pinGaps: onDisk === undefined ? null : gaps(onDisk),
      pinSizeRight: sizeRight(onDisk),
      presetSizeRight: sizeRight(presetOnDisk),
      seps,
      dlAtRest:
        dlStyle === null
          ? 'none'
          : dlStyle.visibility === 'hidden' || Number(dlStyle.opacity) === 0
            ? 'hidden'
            : 'shown',
    };
  }, MENU);
  console.log('geometry', JSON.stringify(geo));

  // Under the pointer: a model that runs, one that does not, and its button.
  const hoverRow = async (sel) => {
    const el = await page.$(sel);
    // The pinned list scrolls; a row below its fold has to be brought up first.
    await el.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
    await sleep(150);
    const b = await el.boundingBox();
    await page.mouse.move(b.x + 30, b.y + b.height / 2);
    await sleep(350);
  };
  await hoverRow('[data-testid="footer-favourite"][data-downloaded="true"]');
  await shotOf('02-hover-on-disk', [MENU]);
  await hoverRow('[data-testid="footer-favourite"][data-downloaded="false"]');
  const offDisk = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="footer-favourite"][data-downloaded="false"]');
    const dl = row?.querySelector('button[data-testid^="tier-download-"]');
    const s = dl === null || dl === undefined ? null : getComputedStyle(dl);
    return {
      rowBg: getComputedStyle(row).backgroundColor,
      dl:
        s === null
          ? 'none'
          : s.visibility === 'hidden' || Number(s.opacity) === 0
            ? 'hidden'
            : 'shown',
      dlBg: s?.backgroundColor ?? null,
    };
  });
  await shotOf('03-hover-not-downloaded', [MENU]);
  const btn = await page.$(
    '[data-testid="footer-favourite"][data-downloaded="false"] button[data-testid^="tier-download-"]',
  );
  let onButton = null;
  if (btn !== null) {
    const b = await btn.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await sleep(350);
    onButton = await page.evaluate(() => {
      const row = document.querySelector(
        '[data-testid="footer-favourite"][data-downloaded="false"]',
      );
      const dl = row?.querySelector('button[data-testid^="tier-download-"]');
      const s = getComputedStyle(dl);
      return {
        rowBg: getComputedStyle(row).backgroundColor,
        dlBg: s.backgroundColor,
        dlShadow: s.boxShadow,
      };
    });
    await shotOf('04-hover-download-button', [MENU]);
  }
  console.log('off disk', JSON.stringify({ offDisk, onButton }));
  writeFileSync(
    path.join(OUT, `${THEME}-read.json`),
    JSON.stringify({ geo, offDisk, onButton }, null, 1),
  );

  check(!geo.manage, 'no Manage models in the menu');
  check(geo.more, 'More models is still there');
  check(
    geo.pinGaps !== null && Math.abs(geo.pinGaps.right - geo.autoGaps.right) <= 1,
    `a pinned row's right margin matches Auto's: ${JSON.stringify({ pin: geo.pinGaps, auto: geo.autoGaps })}`,
  );
  check(
    geo.pinSizeRight !== null &&
      geo.presetSizeRight !== null &&
      Math.abs(geo.pinSizeRight - geo.presetSizeRight) <= 1,
    `pinned sizes line up with the presets': ${geo.pinSizeRight} vs ${geo.presetSizeRight}`,
  );
  check(
    geo.seps.every((s) => s.left >= 8 && s.right >= 8),
    `dividers are inset: ${JSON.stringify(geo.seps)}`,
  );
  check(geo.dlAtRest === 'hidden', `no Download button at rest: ${geo.dlAtRest}`);
  check(
    offDisk.rowBg === 'rgba(0, 0, 0, 0)' || offDisk.rowBg === 'transparent',
    `a row that needs a download does not highlight: ${offDisk.rowBg}`,
  );
  check(offDisk.dl === 'shown', 'its Download button shows on hover');
  check(
    onButton !== null && onButton.dlBg !== offDisk.dlBg,
    `the button shows its own hover: ${JSON.stringify(onButton)} vs ${offDisk.dlBg}`,
  );
} finally {
  await finish();
}
