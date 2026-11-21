/**
 * U3–U6 (the user, 2026-11-21): quick keys, a blue check, the chip's hover and press,
 * the menu's opening motion and its width. Hidden window, no model.
 *
 *   THEME=light|dark node tests/e2e/model-menu-keys-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stubModelsIpc } from './_models-fixture.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const THEME = process.env.THEME === 'dark' ? 'dark' : 'light';
const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-21', 'ui-model-menu'),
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

const home = probeHome('model-menu-keys-look');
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

const { app, page, check, finish } = await launchApp('model-menu-keys-look', {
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

  const CHIP = '[data-testid="footer-model-chip"]';
  /* U4: the chip at rest, under the pointer, pressed — its box and its fill layer. */
  const chipGeo = () =>
    page.evaluate((sel) => {
      const el = document.querySelector(sel);
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const before = getComputedStyle(el, '::before');
      return {
        w: Math.round(r.width),
        h: Math.round(r.height),
        top: +r.top.toFixed(2),
        transform: cs.transform,
        outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
        fill: before.backgroundColor,
        fillTransform: before.transform,
        focusVisible: el.matches(':focus-visible'),
        focused: document.activeElement === el,
      };
    }, CHIP);
  await page.mouse.move(5, 5);
  await sleep(300);
  const rest = await chipGeo();
  await shotOf('u4-01-chip-rest', [CHIP], 24);
  const cb = await page.locator(CHIP).boundingBox();
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
  await sleep(450);
  const hover = await chipGeo();
  await shotOf('u4-02-chip-hover', [CHIP], 24);
  await page.mouse.down();
  await sleep(60);
  const pressed = await chipGeo();
  await shotOf('u4-03-chip-pressed', [CHIP], 24);
  await page.mouse.up();
  await page.waitForSelector(MENU, { timeout: 5000 });
  /* U5: does the menu move, fade or resize while it opens? Sample it every frame. */
  const opening = await page.evaluate(async (menuSel) => {
    const out = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 400) {
      const m = document.querySelector(menuSel);
      if (m) {
        const r = m.getBoundingClientRect();
        const cs = getComputedStyle(m);
        out.push([
          Math.round(r.width),
          Math.round(r.height),
          Math.round(r.top),
          cs.opacity,
          cs.transform,
          cs.animationName,
        ]);
      }
      await new Promise((res) => requestAnimationFrame(res));
    }
    return out;
  }, MENU);
  await page.mouse.move(5, 5);
  await sleep(300);
  await shotOf('u3-01-menu-rest', [MENU]);
  const menu = await page.evaluate((menuSel) => {
    const m = document.querySelector(menuSel);
    const r = m.getBoundingClientRect();
    const rows = [...m.querySelectorAll('[role="menuitem"]')].map((el) => ({
      text: el.textContent.trim().slice(0, 40),
      shortcut: el.dataset.shortcut ?? null,
      key: el.querySelector('.pd-qm-key')?.textContent ?? null,
      check: el.querySelector('.pd-qm-tick[data-on="true"] svg')
        ? getComputedStyle(el.querySelector('.pd-qm-tick[data-on="true"]')).color
        : null,
    }));
    return { width: Math.round(r.width), rows };
  }, MENU);
  /* U1: does a hovered row's rim follow the menu's corner, evenly all round? */
  const rim = await page.evaluate((menuSel) => {
    const m = document.querySelector(menuSel);
    const mr = m.getBoundingClientRect();
    const mcs = getComputedStyle(m);
    const items = [...m.querySelectorAll('[role="menuitem"]')];
    const one = (el) => {
      const r = el.getBoundingClientRect();
      return {
        top: +(r.top - mr.top).toFixed(1),
        left: +(r.left - mr.left).toFixed(1),
        right: +(mr.right - r.right).toFixed(1),
        bottom: +(mr.bottom - r.bottom).toFixed(1),
        radius: getComputedStyle(el).borderTopLeftRadius,
      };
    };
    return {
      menuRadius: mcs.borderTopLeftRadius,
      menuPadding: mcs.padding,
      border: mcs.borderTopWidth,
      first: one(items[0]),
      last: one(items.at(-1)),
    };
  }, MENU);
  console.log('rim', JSON.stringify(rim));
  {
    const first = page.locator(`${MENU} [role="menuitem"]`).first();
    await first.hover();
    await sleep(250);
    const mb = await page.locator(MENU).boundingBox();
    await page.screenshot({
      path: path.join(OUT, `${THEME}-u1-first-row-hover.png`),
      clip: { x: mb.x - 4, y: mb.y - 4, width: mb.width + 8, height: 60 },
    });
    const last = page.locator(`${MENU} [role="menuitem"]`).last();
    await last.hover();
    await sleep(250);
    await page.screenshot({
      path: path.join(OUT, `${THEME}-u1-last-row-hover.png`),
      clip: { x: mb.x - 4, y: mb.y + mb.height - 56, width: mb.width + 8, height: 60 },
    });
  }
  /* U3: press 2 — the first pickable pin — and see the selection move. */
  await page.keyboard.press('2');
  await sleep(500);
  const afterKey = await page.evaluate(
    () => window.__settings_store?.().getState().settings?.modelSelection ?? null,
  );
  const menuGone = (await page.$(MENU)) === null;
  await sleep(200);
  const afterClose = await chipGeo();
  await shotOf('u4-04-chip-after-menu-closed', [CHIP], 24);
  writeFileSync(
    path.join(OUT, `${THEME}-read.json`),
    JSON.stringify(
      {
        rest,
        hover,
        pressed,
        afterClose,
        opening: opening.slice(0, 6),
        openingFrames: opening.length,
        menu,
        afterKey,
        menuGone,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify(
      {
        rest,
        hover,
        pressed,
        afterClose,
        menuWidth: menu.width,
        keys: menu.rows.map((r) => `${r.text.slice(0, 14)}|${r.key ?? ''}|${r.check ?? ''}`),
        afterKey,
        menuGone,
        openingDistinct: [...new Set(opening.map((o) => o.join(',')))].length,
      },
      null,
      1,
    ),
  );
  /* U4's flicker: sample the chip every frame through pointer-only use — open by
     click, pick a row by click, open again, close by clicking the chip. */
  const sample = (ms) =>
    page.evaluate(
      async ({ sel, ms }) => {
        const out = [];
        const t0 = performance.now();
        while (performance.now() - t0 < ms) {
          const el = document.querySelector(sel);
          const cs = getComputedStyle(el);
          out.push(
            `${Math.round(performance.now() - t0)}:${cs.outlineColor}|${cs.boxShadow.slice(0, 40)}|fv=${el.matches(':focus-visible')}|st=${el.dataset.state}`,
          );
          await new Promise((r) => requestAnimationFrame(r));
        }
        return out;
      },
      { sel: CHIP, ms },
    );
  const distinct = (xs) =>
    xs.filter(
      (x, i) =>
        i === 0 || x.split(':').slice(1).join(':') !== xs[i - 1].split(':').slice(1).join(':'),
    );
  const cb2 = await page.locator(CHIP).boundingBox();
  await page.mouse.click(cb2.x + cb2.width / 2, cb2.y + cb2.height / 2);
  const s1 = sample(500);
  const r1 = await s1;
  await page.waitForSelector(MENU);
  const row = await page
    .locator('[data-testid="footer-favourite"][data-downloaded="true"]')
    .nth(1)
    .boundingBox();
  await page.mouse.click(row.x + 20, row.y + row.height / 2);
  const r2 = await sample(700);
  await shotOf('u4-05-after-pointer-pick', [CHIP], 24);
  await page.mouse.click(cb2.x + cb2.width / 2, cb2.y + cb2.height / 2);
  await page.waitForSelector(MENU);
  await sleep(300);
  await page.mouse.click(cb2.x + cb2.width / 2, cb2.y + cb2.height / 2);
  const r3 = await sample(700);
  await shotOf('u4-06-after-chip-close', [CHIP], 24);
  console.log(
    JSON.stringify(
      { openByClick: distinct(r1), afterPick: distinct(r2), afterChipClose: distinct(r3) },
      null,
      1,
    ),
  );
  /* The click itself, as a person sees it: a burst of shots of the chip from
     the press to just after the release. */
  await page.keyboard.press('Escape');
  await page.mouse.move(5, 5);
  await sleep(500);
  const cb3 = await page.locator(CHIP).boundingBox();
  const clip = {
    x: Math.floor(cb3.x - 16),
    y: Math.floor(cb3.y - 12),
    width: Math.ceil(cb3.width + 32),
    height: Math.ceil(cb3.height + 24),
  };
  await page.mouse.move(cb3.x + cb3.width / 2, cb3.y + cb3.height / 2);
  await sleep(400);
  const burst = [];
  const t0 = Date.now();
  await page.mouse.down();
  for (let i = 0; i < 6; i++)
    burst.push({ t: Date.now() - t0, buf: await page.screenshot({ clip }) });
  await page.mouse.up();
  for (let i = 0; i < 10; i++)
    burst.push({ t: Date.now() - t0, buf: await page.screenshot({ clip }) });
  for (const [i, b] of burst.entries()) {
    writeFileSync(
      path.join(OUT, `${THEME}-burst-${String(i).padStart(2, '0')}-${b.t}ms.png`),
      b.buf,
    );
  }
  /* Every compositor frame through open-by-click and pick-by-click (CDP screencast). */
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', async (f) => {
    frames.push({ t: f.metadata.timestamp, data: f.data });
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await page.keyboard.press('Escape');
  await page.mouse.click(640, 120);
  await sleep(400);
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  await sleep(300);
  await page.mouse.move(cb3.x + cb3.width / 2, cb3.y + cb3.height / 2);
  await sleep(500);
  await page.mouse.down();
  await sleep(120);
  await page.mouse.up();
  await sleep(700);
  const row2 = await page
    .locator('[data-testid="footer-favourite"][data-downloaded="true"]')
    .first()
    .boundingBox();
  await page.mouse.move(row2.x + 20, row2.y + row2.height / 2);
  await sleep(200);
  await page.mouse.down();
  await sleep(80);
  await page.mouse.up();
  await sleep(900);
  await cdp.send('Page.stopScreencast');
  const t00 = frames[0]?.t ?? 0;
  for (const [i, f] of frames.entries()) {
    writeFileSync(
      path.join(
        OUT,
        `${THEME}-cast-${String(i).padStart(3, '0')}-${Math.round((f.t - t00) * 1000)}ms.png`,
      ),
      Buffer.from(f.data, 'base64'),
    );
  }
  console.log('cast frames', frames.length, 'chip clip', JSON.stringify(clip));
  check(
    menu.rows.some((r) => r.key === '1') || menu.rows.some((r) => r.check),
    'quick keys or the check show',
  );
  check(menuGone, 'a digit picks a row and closes the menu');
} finally {
  await finish();
}
