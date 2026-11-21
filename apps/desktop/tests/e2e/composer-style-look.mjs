/**
 * U2 (the user, 2026-11-21): the composer in its two styles, tucked and outlined
 * (Claude's input bar as the reference), light and dark. Hidden window, no model.
 *
 *   node tests/e2e/composer-style-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stubModelsIpc } from './_models-fixture.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const THEME = process.env.THEME === 'dark' ? 'dark' : 'light';
const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ??
    path.join(REPO_ROOT, 'deliverables', 'session-2026-11-21', 'ui-composer-style'),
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
const DEFAULT_SLOTS = [
  { id: 'fast', label: 'Fast', modelId: null, tier: 'fast' },
  { id: 'balanced', label: 'Balanced', modelId: null, tier: 'balanced' },
  { id: 'intelligent', label: 'Intelligent', modelId: null, tier: 'intelligent' },
];

const home = probeHome('composer-style-look');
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

const { app, page, check, finish } = await launchApp('composer-style-look', {
  args: ['--', '--piE2E=1'],
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type('Make a landing page for Tidewell, a smart water-leak sensor for homes');
  const box = async () =>
    page.evaluate(() => {
      const card = document.querySelector('.pd-composer');
      const bar = document.querySelector('[data-testid="composer-bar"]');
      const a = card.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      return {
        x: Math.min(a.left, b.left) - 36,
        y: a.top - 36,
        w: Math.max(a.right, b.right) - Math.min(a.left, b.left) + 72,
        h: Math.max(a.bottom, b.bottom) - a.top + 60,
      };
    });
  const facts = {};
  for (const style of ['tucked', 'outlined']) {
    await page.evaluate(async (s) => {
      await window.__settings_store?.().getState().update({ composerStyle: s });
    }, style);
    for (const mode of ['light', 'dark']) {
      await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
      await sleep(350);
      const b = await box();
      await page.screenshot({
        path: path.join(OUT, `${style}-${mode}.png`),
        clip: { x: Math.max(0, b.x), y: Math.max(0, b.y), width: b.w, height: b.h },
      });
      facts[`${style}-${mode}`] = await page.evaluate(() => {
        const card = document.querySelector('.pd-composer');
        const cs = getComputedStyle(card);
        const chip = document.querySelector('[data-testid="footer-model-chip"]');
        return {
          radius: cs.borderTopLeftRadius,
          shadow: cs.boxShadow.slice(0, 90),
          attr: document.documentElement.dataset.composerStyle,
          chipIn: chip?.closest('[data-testid="composer-bar"]') ? 'ledge' : 'card',
        };
      });
    }
  }
  await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), 'light');
  await sleep(300);
  await page.click('[data-testid="footer-model-chip"]');
  await page.waitForSelector(MENU, { timeout: 5000 });
  await sleep(300);
  await page.mouse.move(5, 5);
  const b = await box();
  const mb = await page.locator(MENU).boundingBox();
  await page.screenshot({
    path: path.join(OUT, 'outlined-light-menu.png'),
    clip: {
      x: Math.max(0, Math.min(b.x, mb.x - 20)),
      y: Math.max(0, mb.y - 20),
      width: b.w + 40,
      height: b.y + b.h - mb.y + 20,
    },
  });
  console.log(JSON.stringify(facts, null, 1));
  check(
    facts['outlined-light'].chipIn === 'ledge' && facts['tucked-light'].chipIn === 'card',
    'the model moves under the card in the outlined style',
  );
} finally {
  await finish();
}
