/**
 * THE MODELS PAGE AND STORAGE, USED THE WAY A PERSON USES THEM — and shot.
 *
 * The user (2026-10-19): "model manager needs to be actually usable and storage
 * management UI needs to be much more in line with the rest of the app … more
 * user friendly unless they want it to be technical." And the four problems
 * that came with it: awkward snaps when things open, a running download that
 * loses its bar when you leave the page and come back, search that does
 * nothing on Recommended, and a Quick Download that opens the model card
 * instead of just downloading.
 *
 * Every channel is stubbed in main (_models-fixture.mjs): no network, no disk,
 * no download, no delete. The jobs it walks:
 *   find a model (Discover, search on Recommended) · does it fit · download it
 *   and watch progress · leave and come back · what is on this Mac · switch the
 *   model in use · Storage · free space safely (the delete confirmation).
 *
 * It prints the measurements that decide each finding (content top per tab,
 * per-frame jumps after a click, the detail pane before/after Quick Download,
 * family counts while searching, the bar after a remount) into results.json.
 *
 *   MODE=user|power THEME=light|dark PHASE=before|after \
 *     node apps/desktop/tests/e2e/models-ux-look.mjs
 * Build first (`pnpm exec vite build` in apps/desktop).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stubModelsIpc } from './_models-fixture.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const MODE = process.env.MODE === 'power' ? 'power' : 'user';
const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const PHASE = process.env.PHASE ?? 'after';
const OUT = path.join(REPO_ROOT, 'deliverables', 'models-ux-2026-10-19', PHASE);
mkdirSync(OUT, { recursive: true });
const tag = `${MODE}-${THEME}`;

const home = probeHome('models-ux-look');
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify(
    {
      modelSelection: { mode: 'tier', tier: 'balanced' },
      userMode: MODE,
      theme: { flavor: 'bobble', mode: THEME },
    },
    null,
    2,
  )}\n`,
);

const { app, page, check, finish } = await launchApp('models-ux-look', {
  args: ['--', '--piE2E=1'],
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { mode: MODE, theme: THEME, phase: PHASE };
const shot = async (name, clip) => {
  const file = path.join(OUT, `${tag}-${name}.png`);
  if (clip !== undefined) {
    const b = await clip.boundingBox();
    if (b !== null) {
      const pad = 12;
      await page.screenshot({
        path: file,
        clip: {
          x: Math.max(0, b.x - pad),
          y: Math.max(0, b.y - pad),
          width: b.width + pad * 2,
          height: b.height + pad * 2,
        },
      });
      return file;
    }
  }
  await page.screenshot({ path: file });
  return file;
};
const exists = async (sel) => (await page.$(sel)) !== null;
const count = (sel) => page.locator(sel).count();

/** Sample `selector`'s top every frame for `ms` while `act` runs: the biggest single-frame jump. */
async function frames(selector, act, ms = 700) {
  await page.evaluate(
    ([sel, dur]) => {
      const out = [];
      window.__frames = out;
      const t0 = performance.now();
      const tick = () => {
        const el = document.querySelector(sel);
        out.push(el === null ? null : Math.round(el.getBoundingClientRect().top));
        if (performance.now() - t0 < dur) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    [selector, ms],
  );
  await act();
  await sleep(ms + 100);
  const tops = await page.evaluate(() => window.__frames);
  let maxJump = 0;
  for (let i = 1; i < tops.length; i++) {
    if (tops[i] === null || tops[i - 1] === null) continue;
    maxJump = Math.max(maxJump, Math.abs(tops[i] - tops[i - 1]));
  }
  const known = tops.filter((t) => t !== null);
  return {
    from: known[0] ?? null,
    to: known.at(-1) ?? null,
    maxJump,
    frames: tops.length,
  };
}

/**
 * The y where a tab's content starts — the same on every tab when nothing
 * snaps: the scroll area's own top (after), else the scroll container holding
 * the list or Storage (before).
 */
const contentTop = () =>
  page.evaluate(() => {
    const el =
      document.querySelector('[data-testid="models-content"]') ??
      document.querySelector('[data-testid="storage-scroll"]') ??
      document.querySelector('[data-testid="models-layout"]')?.closest('.pd-scroll') ??
      null;
    return el === null ? null : Math.round(el.getBoundingClientRect().top);
  });

/** Open a family card if it is closed (a second click would close it). */
async function openFamily(id) {
  const open = await page.getAttribute(`[data-testid="family-card-${id}"]`, 'data-open');
  if (open !== 'true') {
    await page.click(`[data-testid="family-toggle-${id}"]`);
    await sleep(450);
  }
}

const detailName = () =>
  page.evaluate(
    () =>
      document.querySelector('[data-testid="model-detail"] h3')?.textContent?.trim() ??
      document
        .querySelector('[data-testid="model-detail"] [data-testid="detail-title"]')
        ?.textContent?.trim() ??
      null,
  );

try {
  const stub = await stubModelsIpc(app);
  // The chat model in use, as the supervisor's status would say.
  await page.evaluate(async () => {
    const st = window.__llm_store?.().getState();
    await st?.refreshStatus().catch(() => undefined);
    st?.applyStatus({
      ...st.status,
      phase: 'ready',
      serverRunning: true,
      model: {
        id: 'qwen3.5-4b-mtp',
        displayName: 'Qwen3.5 4B',
        quant: 'UD-Q4_K_XL',
        contextWindow: 32768,
      },
    });
  });
  const mode = await page.evaluate(() => document.documentElement.getAttribute('data-mode'));
  if (mode !== THEME) {
    await page.evaluate((t) => {
      document.documentElement.setAttribute('data-flavor', 'bobble');
      document.documentElement.setAttribute('data-mode', t);
    }, THEME);
  }
  await page.click('[data-testid="nav-model-management"]');
  await page.waitForSelector('[data-testid="family-card-qwen3.5"]', { timeout: 20_000 });
  await sleep(1200);
  await shot('01-discover');
  results.discoverTop = await contentTop();

  // ── Quick Download: its hover, and whether a click opens the card ─────────
  const quickSel = '[data-testid="family-quick-qwen3.5"]';
  const quick = page.locator(quickSel);
  if ((await quick.count()) > 0) {
    const rest = await quick.evaluate((n) => getComputedStyle(n).backgroundColor);
    await quick.hover();
    await sleep(350);
    const hover = await quick.evaluate((n) => {
      const s = getComputedStyle(n);
      const b = getComputedStyle(n, '::before');
      return { bg: s.backgroundColor, before: b.backgroundColor, cursor: s.cursor };
    });
    results.quickHover = { rest, hover };
    await shot('02-quick-hover', page.locator('[data-testid="family-card-qwen3.5"]'));
    await page.mouse.move(5, 400);
  }

  // ── search on Recommended ────────────────────────────────────────────────
  const familiesBefore = await count('[data-testid^="family-card-"]');
  await page.fill('[data-testid="models-search"]', 'qwen3-tts');
  await sleep(700);
  const familiesKokoro = await count('[data-testid^="family-card-"]');
  await shot('03-search-recommended');
  await page.fill('[data-testid="models-search"]', 'video');
  await sleep(700);
  const familiesVideo = await count('[data-testid^="family-card-"]');
  await page.fill('[data-testid="models-search"]', 'zzzz');
  await sleep(700);
  const familiesNone = await count('[data-testid^="family-card-"]');
  const emptyText = await page.evaluate(
    () =>
      document.querySelector('[data-testid="curated-empty"], [data-testid="models-empty"]')
        ?.textContent ?? null,
  );
  await shot('03b-search-empty');
  await page.fill('[data-testid="models-search"]', '');
  await sleep(700);
  results.search = { familiesBefore, familiesKokoro, familiesVideo, familiesNone, emptyText };
  check(
    familiesKokoro >= 1 && familiesKokoro < familiesBefore,
    `search "qwen3-tts" filters Recommended (${familiesBefore} → ${familiesKokoro})`,
  );
  check(
    familiesNone === 0 && emptyText !== null,
    `a search with no match says so (${familiesNone}, "${emptyText}")`,
  );

  // ── a family opening: does what is below it slide or snap? ───────────────
  await page.locator('[data-testid="family-toggle-gemma4"]').scrollIntoViewIfNeeded();
  await sleep(250);
  results.familyOpen = await frames('[data-testid="family-card-qwen3.8"]', () =>
    page.click('[data-testid="family-toggle-gemma4"]'),
  );
  await shot('04-family-open');

  // ── pick a model: the detail pane ────────────────────────────────────────
  const gemma = page
    .locator('[data-testid^="family-variant-unsloth/gemma-4-E4B-it-GGUF:"] button')
    .first();
  await gemma.click();
  await sleep(900);
  results.detailAfterPick = await detailName();
  // And the Qwen 9B, which is not on disk: the fit and the download.
  await openFamily('qwen3.5');
  results.detailOpen = await frames(
    '[data-testid="model-detail"] [data-testid="quant-picker"], [data-testid="model-detail"] [data-testid="detail-download"]',
    () =>
      page
        .locator('[data-testid^="family-variant-unsloth/Qwen3.5-9B-MTP-GGUF:"] button')
        .first()
        .click(),
  );
  await page.waitForSelector('[data-testid="model-detail"]', { timeout: 5000 });
  await sleep(800);
  await shot('05-detail');
  if (await exists('[data-testid="quant-details"]')) {
    await page.click('[data-testid="quant-details"]');
    await sleep(450);
    await shot('05c-show-details', page.locator('[data-testid="model-pane"]'));
  }
  if (await exists('[data-testid="quant-current"]')) {
    await page.click('[data-testid="quant-current"]').catch(() => {});
    await sleep(400);
    if (await exists('[data-testid="quant-menu"]')) await shot('05b-quant-menu');
    await page.keyboard.press('Escape');
    await sleep(200);
  }
  // Back to Gemma so a Quick Download that steals the pane would show.
  await openFamily('gemma4');
  await page
    .locator('[data-testid^="family-variant-unsloth/gemma-4-E4B-it-GGUF:"] button')
    .first()
    .click();
  await sleep(700);
  const paneBefore = await detailName();

  // ── Quick Download: one click, and nothing else ──────────────────────────
  if ((await quick.count()) > 0) {
    await quick.click();
    await sleep(1200);
    const paneAfter = await detailName();
    results.quickDownload = {
      paneBefore,
      paneAfter,
      calls: (await stub.calls()).map((c) => c.ch),
    };
    check(
      paneBefore === paneAfter,
      `Quick Download leaves the detail pane alone ("${paneBefore}" → "${paneAfter}")`,
    );
  }
  // A tick of progress, as main would send it.
  const tick = (received) =>
    page.evaluate(
      (r) =>
        window
          .__llm_store?.()
          .getState()
          .applyDownloadProgress({
            modelId: 'hf-qwen3.5-9b-mtp',
            file: 'Qwen3.5-9B-MTP-UD-Q4_K_XL.gguf',
            received: r,
            total: 5.58e9,
            fraction: r / 5.58e9,
            fileIndex: 0,
            fileCount: 2,
            jobReceived: r,
            jobTotal: 6.48e9,
          }),
      received,
    );
  await tick(2.1e9);
  await sleep(500);
  results.barOnPage = await exists('[data-testid="family-quick-progress-qwen3.5"]');
  await shot('06-downloading');
  await shot('06b-downloading-card', page.locator('[data-testid="family-card-qwen3.5"]'));

  // ── leave and come back ──────────────────────────────────────────────────
  await page.click('[data-testid="nav-connectors"]');
  await sleep(900);
  await page.click('[data-testid="nav-model-management"]');
  await page.waitForSelector('[data-testid="family-card-qwen3.5"]', { timeout: 10_000 });
  await tick(2.6e9);
  await sleep(800);
  results.barAfterReturn = await exists('[data-testid="family-quick-progress-qwen3.5"]');
  await shot('07-return');
  check(
    results.barAfterReturn,
    'after leaving and coming back, the running download still shows its bar',
  );
  if (!results.barAfterReturn && (await quick.count()) > 0) {
    await quick.click();
    await sleep(900);
    results.secondClick = await page.evaluate(
      () => document.querySelector('[data-testid="models-error"]')?.textContent ?? null,
    );
    await shot('07b-second-click');
  }
  // Another model's Download while this one runs: words naming what is running.
  const other = page.locator('[data-testid="family-quick-lfm2.5"]');
  if (results.barAfterReturn && (await other.count()) > 0) {
    await other.click();
    await sleep(700);
    results.otherWhileRunning = await page.evaluate(
      () => document.querySelector('[data-testid="models-error"]')?.textContent ?? null,
    );
    await shot('07c-another-while-running');
  }
  // Stop it.
  await page.evaluate(() => window.__llm_store?.().getState().cancelDownload());
  await sleep(500);

  // ── On this Mac ──────────────────────────────────────────────────────────
  // Ask for the status again (the stub says Qwen3.5 4B is serving): the first
  // ask can race the app's own boot-time read in a busy run.
  await page.evaluate(() => window.__llm_store?.().getState().refreshStatus());
  await page.click('[data-testid="models-tab-device"]');
  await sleep(1000);
  results.deviceTop = await contentTop();
  await shot('08-device');
  const firstRow = page
    .locator('[data-testid^="model-row-"], [data-testid^="device-row-"]')
    .first();
  if ((await firstRow.count()) > 0) {
    results.deviceRowClick = await frames(
      '[data-testid^="model-row-"], [data-testid^="device-row-"]',
      () => firstRow.click(),
    );
    await sleep(600);
    await shot('09-device-detail');
  }
  results.deviceUse = (await page.locator('[data-testid="device-use-gemma-4-e4b"]').count()) > 0;
  const gemmaRow = page.locator('[data-testid="model-row-gemma-4-e4b"] .pd-mac-open');
  if ((await gemmaRow.count()) > 0) {
    await gemmaRow.click();
    await sleep(500);
    const removeBtn = page.locator('[data-testid="device-remove"]');
    if ((await removeBtn.count()) > 0) {
      await removeBtn.click();
      await page
        .waitForSelector('[data-testid="delete-model-dialog"]', { timeout: 3000 })
        .catch(() => {});
      await sleep(400);
      await shot('09b-device-remove');
      await page.keyboard.press('Escape');
      await sleep(300);
    }
  }

  // ── Storage ──────────────────────────────────────────────────────────────
  results.tabSwitch = await frames('[data-testid="models-tab-storage"]', () =>
    page.click('[data-testid="models-tab-storage"]'),
  );
  await page.waitForSelector('[data-testid="storage-view"]', { timeout: 10_000 });
  await sleep(1200);
  results.storageTop = await contentTop();
  await shot('10-storage');
  const llmTwisty = page.locator('[aria-label="Expand Chat"], [aria-label="Expand LLM"]').first();
  if ((await llmTwisty.count()) > 0) {
    results.storageExpand = await frames(
      MODE === 'power' || PHASE === 'before'
        ? '[data-testid="storage-row-modality"][data-path$="/Unsorted"]'
        : '[data-testid="storage-cat-image"]',
      () => llmTwisty.click(),
    );
    await sleep(400);
  }
  await shot('11-storage-open');
  const model = page
    .locator(
      '[data-testid="storage-row-model"][data-path$="/gemma-4-e4b"] [data-testid="storage-name"]',
    )
    .first();
  if ((await model.count()) > 0) {
    await model.click();
    await sleep(600);
    await shot('12-storage-model');
    const del = page.locator('[data-testid="inspector-delete"]');
    if ((await del.count()) > 0) {
      await del.click();
      await page
        .waitForSelector('[data-testid="delete-model-dialog"]', { timeout: 3000 })
        .catch(() => {});
      await sleep(400);
      await shot('13-delete-confirm');
      await page.keyboard.press('Escape');
      await sleep(300);
    }
  }
  // Reduced motion: a family opens in place, with no animation to sit through.
  await page.click('[data-testid="models-tab-discover"]');
  await page.waitForSelector('[data-testid="family-card-ltx"]', { timeout: 10_000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await sleep(300);
  const below = await page.evaluate(() => {
    const next = document.querySelector('[data-testid="family-card-ltx"]')?.nextElementSibling;
    return next?.getAttribute('data-testid') ?? null;
  });
  if (below !== null) {
    await page.locator('[data-testid="family-toggle-ltx"]').scrollIntoViewIfNeeded();
    await sleep(250);
    results.reducedMotionOpen = await frames(`[data-testid="${below}"]`, () =>
      page.click('[data-testid="family-toggle-ltx"]'),
    );
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const calls = await stub.calls();
  results.trashCalls = calls.filter((c) => c.ch === 'storage:trash').length;
  check(results.trashCalls === 0, 'the probe never asked to delete anything');
  writeFileSync(path.join(OUT, `${tag}-results.json`), `${JSON.stringify(results, null, 2)}\n`);
  console.log(JSON.stringify(results, null, 2));
} finally {
  await finish();
}
