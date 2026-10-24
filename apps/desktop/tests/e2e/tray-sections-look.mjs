/**
 * THE BELL'S SECTIONS, LOOKED AT (the user, 2026-10-23: "the bell button in the
 * top left should contain sections w/ arrows, eg. a grey bar that says
 * Downloads, in slightly bigger text, and then a down arrow> (if there's too
 * much) that collapses/expands downloads and then maybe alerts or needs input
 * etc.").
 *
 * The real app, hidden, on a throwaway home with nothing downloaded: the tray's
 * stores are put in the states their sources report — a chat waiting on you, a
 * chat running, a failed 3D job, a finished picture, six downloads, a finished
 * and a refused download, a model loading — and the card is shot in dark and
 * light, then with Downloads collapsed. Runs on any build: on one without the
 * sections it shoots what is there (the BEFORE).
 *
 *   PHASE=before|after SHOT_DIR=… node tests/e2e/tray-sections-look.mjs
 */
import path from 'node:path';
import { launchApp } from './harness.mjs';

const PHASE = process.env.PHASE ?? 'after';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish, shotDir } = await launchApp('tray-sections', {
  env: { PI_E2E_NO_SERVER: '1' },
  waitFor: '[data-testid="composer-input"]',
});
const GIB = 1024 ** 3;

const setMode = (mode) =>
  page.evaluate((mode) => {
    const t = window.__pi_theme?.();
    t?.setFlavor?.('bobble');
    t?.setMode?.(mode);
  }, mode);

const cardShot = async (label) => {
  const panel = await page.locator('[data-testid="task-tray-panel"]').boundingBox();
  const pad = 36;
  await page.screenshot({
    path: path.join(shotDir, `${PHASE}-${label}.png`),
    ...(panel === null
      ? {}
      : {
          clip: {
            x: 0,
            y: 0,
            width: panel.x + panel.width + pad,
            height: panel.y + panel.height + pad,
          },
        }),
  });
};

try {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await setMode('dark');
  await page.waitForFunction(
    () =>
      typeof window.__llm_store === 'function' &&
      typeof window.__gen_modules_store === 'function' &&
      typeof window.__task_tray === 'function',
    undefined,
    { timeout: 20_000 },
  );
  await page.evaluate(
    ({ GIB }) => {
      const now = Date.now();
      const chat = (file) => ({ kind: 'chat', sessionFile: file });
      window.__task_tray().setState({
        surface: { kind: 'elsewhere' },
        live: {
          'chat:/s/news': {
            key: 'chat:/s/news',
            place: chat('/s/news'),
            title: 'Draft the newsletter',
            state: 'needs-input',
            startedAt: now - 240_000,
          },
          'chat:/s/lisbon': {
            key: 'chat:/s/lisbon',
            place: chat('/s/lisbon'),
            title: 'Plan a Lisbon weekend',
            state: 'running',
            startedAt: now - 95_000,
          },
        },
        ended: {
          'studio:3d': {
            key: 'studio:3d',
            place: { kind: 'studio', modality: '3d' },
            title: 'A wooden fox',
            state: 'failed',
            startedAt: now - 400_000,
            endedAt: now - 60_000,
            error: 'Out of memory while baking the texture',
          },
          'studio:image': {
            key: 'studio:image',
            place: { kind: 'studio', modality: 'image' },
            title: 'A lighthouse at dusk',
            state: 'done',
            startedAt: now - 300_000,
            endedAt: now - 120_000,
          },
        },
      });
      window
        .__llm_store()
        .getState()
        .applyDownloadProgress({
          modelId: 'spark-x2.6-4b',
          file: 'Spark-X2.6-4B-Q8_0.gguf',
          received: 1.2 * GIB,
          total: 4.1 * GIB,
          fraction: 0.29,
          fileIndex: 0,
          fileCount: 1,
          jobReceived: 1.2 * GIB,
          jobTotal: 4.1 * GIB,
        });
      const repos = [
        ['mlx-community/Qwen-Image-2.1-4bit', 0.4, 31],
        ['mlx-community/FLUX.2-klein-4bit', 0.12, 9],
        ['unsloth/Qwen3.5-9B-GGUF', 0.66, 6],
        ['nvidia/NVIDIA-Nemotron-Labs-Dory1.0-4B-GGUF', 0.08, 3.4],
      ];
      window.__store_models?.().setState({
        progress: Object.fromEntries(
          repos.map(([repo, f, gb]) => [
            repo,
            {
              repo,
              file: 'model.safetensors',
              fileIndex: 0,
              fileCount: 1,
              received: f * gb * GIB,
              total: gb * GIB,
              fraction: f,
            },
          ]),
        ),
      });
      window.__gen_modules_store().setState({
        loaded: true,
        modules: [
          {
            id: 'image',
            label: 'Image module',
            blurb: '',
            approxGB: 2.5,
            ready: false,
            installing: true,
            wanted: false,
            detail: 'Installing mflux',
            percent: 0.62,
          },
        ],
      });
      const tray = window.__download_tray?.().getState();
      tray?.note({ key: 'llm:nanbeige', name: 'Nanbeige 4.1 3B', kind: 'finished' });
      tray?.note({
        key: 'llm:qwen3.5-27b',
        name: 'Qwen3.5 27B',
        kind: 'failed',
        detail: 'Not enough space — 17 GB needed, 9 GB free.',
      });
      const llm = window.__llm_store();
      const load = { modelId: 'gemma-4-e4b', displayName: 'Gemma 4 E4B', since: now - 4000 };
      const pin = () => {
        const status = llm.getState().status;
        if (status.loading?.modelId === load.modelId && status.phase === 'starting') return;
        llm.setState({ status: { ...status, phase: 'starting', loading: load } });
      };
      pin();
      llm.subscribe(pin);
      const tt = window.__task_tray();
      tt.subscribe(() => {
        if (tt.getState().surface.kind !== 'elsewhere')
          tt.setState({ surface: { kind: 'elsewhere' } });
      });
    },
    { GIB },
  );
  await sleep(800);
  await page.click('[data-testid="task-tray"]');
  await sleep(500);
  const heads = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '[data-testid="task-tray-panel"] [data-testid^="tray-section-head"]',
      ),
    ].map((h) => ({
      id: h.getAttribute('data-section'),
      text: h.textContent?.trim(),
      size: getComputedStyle(h.querySelector('.pd-tray-head-title') ?? h).fontSize,
      bg: getComputedStyle(h).backgroundColor,
      toggle: h.tagName === 'BUTTON',
    })),
  );
  console.log('  heads', JSON.stringify(heads));
  await cardShot('01-card-dark');
  // ACCENTS=#6b78ff,#4e7ffd … : the same card in dark with each candidate
  // accent set at runtime (palette-look's way: no rebuild).
  for (const accent of (process.env.ACCENTS ?? '').split(',').filter(Boolean)) {
    await page.evaluate((a) => {
      const r = document.documentElement.style;
      r.setProperty('--pd-accent-primary', a);
      r.setProperty('--pd-accent-subtle', `${a}2e`);
    }, accent);
    await sleep(200);
    await cardShot(`accent-${accent.slice(1)}-dark`);
  }
  await page.evaluate(() => {
    document.documentElement.style.removeProperty('--pd-accent-primary');
    document.documentElement.style.removeProperty('--pd-accent-subtle');
  });
  await setMode('light');
  await sleep(1500); // past the theme's tile cascade
  await cardShot('02-card-light');
  if (PHASE === 'after') {
    check(
      heads.map((h) => h.id).join(',') === 'needs-input,alerts,tasks,downloads,loading',
      `sections in order: ${heads.map((h) => h.id).join(',')}`,
    );
    const dl = heads.find((h) => h.id === 'downloads');
    check(dl?.toggle === true, 'Downloads (six rows) has the arrow');
    check(heads.find((h) => h.id === 'tasks')?.toggle === false, 'a short section has no arrow');
    check(dl !== undefined && dl.bg !== 'rgba(0, 0, 0, 0)', 'the head is a grey bar');
    const rowsIn = () =>
      page.evaluate(
        () =>
          document.querySelectorAll('[data-section-body="downloads"] [data-testid="transfer-row"]')
            .length,
      );
    const visibleRows = () =>
      page.evaluate(
        () =>
          [
            ...document.querySelectorAll(
              '[data-section-body="downloads"] [data-testid="transfer-row"]',
            ),
          ].filter((r) => r.getBoundingClientRect().height > 0 && r.closest('[inert]') === null)
            .length,
      );
    check((await visibleRows()) === 6, `six downloads shown (${await visibleRows()})`);
    await page.click('[data-testid="tray-section-head-downloads"]');
    await sleep(400);
    await cardShot('03-downloads-collapsed-light');
    const shut = await page.evaluate(() => ({
      expanded: document
        .querySelector('[data-testid="tray-section-head-downloads"]')
        ?.getAttribute('aria-expanded'),
      height: Math.round(
        document.querySelector('[data-section-body="downloads"]')?.getBoundingClientRect().height ??
          -1,
      ),
    }));
    check(shut.expanded === 'false' && shut.height === 0, `collapsed: ${JSON.stringify(shut)}`);
    check((await rowsIn()) === 6, 'collapsed rows stay mounted (their progress keeps updating)');
    await setMode('dark');
    await sleep(1500); // past the theme's tile cascade
    await cardShot('04-downloads-collapsed-dark');
    await page.click('[data-testid="tray-section-head-downloads"]');
    await sleep(400);
    check((await visibleRows()) === 6, 'expanded again: six downloads shown');
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
