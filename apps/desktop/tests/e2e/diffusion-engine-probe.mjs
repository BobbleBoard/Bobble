/**
 * DIFFUSIONGEMMA, from the Recommended tab to a chat reply, on its own engine.
 *
 * The same shape as engine-variant-probe.mjs, for the MLX side: the row says
 * which engine comes with it; Quick Download fetches the repo into the library
 * on the job bar (not left for a server to pull on first launch); relaunched
 * with it chosen, the app starts mlx-vlm's server on that folder and the model
 * answers, calls a tool, and remembers it.
 *
 * DG_DIR (a verified copy of mlx-community/diffusiongemma-26B-A4B-it-4bit) is
 * cloned into the home's library and its last shard cut 4 MB short, so the
 * store's own download fetches the tail from Hugging Face and checks every
 * file's sha — the real path, 4 MB of it.
 *
 *   DG_DIR=/path/DG-base-mlx-4bit OUT=… node tests/e2e/diffusion-engine-probe.mjs
 */
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const SRC = process.env.DG_DIR ?? '';
const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'diffusion-engine');
const MODEL = 'diffusiongemma-26b-a4b';
const REPO = 'mlx-community/diffusiongemma-26B-A4B-it-4bit';
if (!existsSync(SRC)) {
  console.error('diffusion-engine-probe: set DG_DIR to a verified copy of the repo');
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });
const APP_LOG = path.join(OUT, 'app.log');
writeFileSync(APP_LOG, '');
const DIAG = path.join(OUT, 'prompts.log');
writeFileSync(DIAG, '');
const usage = () =>
  readFileSync(DIAG, 'utf8')
    .split('\n')
    .filter((l) => l.startsWith('[pi-diag-usage]'))
    .map((l) => ({
      prompt: Number(/prompt_tokens=(\d+)/.exec(l)?.[1] ?? Number.NaN),
      cached: Number(/cached_tokens=(\d+)/.exec(l)?.[1] ?? Number.NaN),
    }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const home = probeHome('diffusion-engine');
process.env.PI_E2E_KEEP_HOME = '1'; // two launches share it; removed at the end
const store = path.join(
  home,
  'Bobble',
  'Models',
  'LLM',
  'MLX',
  'mlx-community__diffusiongemma-26b-a4b-it-4bit',
);
mkdirSync(store, { recursive: true });
for (const name of readdirSync(SRC))
  execFileSync('cp', ['-c', path.join(SRC, name), path.join(store, name)]);
const shard = path.join(store, 'model-00004-of-00004.safetensors');
truncateSync(shard, statSync(shard).size - 4 * 1024 * 1024);
renameSync(shard, `${shard}.part`);
// The uv cache is the machine's, so the mlx-vlm environment is not re-fetched.
const UV_CACHE_DIR = process.env.UV_CACHE_DIR ?? path.join(homedir(), '.cache', 'uv');

const setMode = (page, m) =>
  page.evaluate((mode) => document.documentElement.setAttribute('data-mode', mode), m);
async function clipShot(page, name, selector, pad = 8) {
  for (const mode of ['light', 'dark']) {
    await setMode(page, mode);
    await sleep(300);
    const r = await page.evaluate((s) => {
      const b = document.querySelector(s)?.getBoundingClientRect();
      return b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null;
    }, selector);
    const clip = r
      ? {
          x: Math.max(0, r.x - pad),
          y: Math.max(0, r.y - pad),
          width: r.width + pad * 2,
          height: r.height + pad * 2,
        }
      : undefined;
    writeFileSync(
      path.join(OUT, `${name}-${mode}.png`),
      await page.screenshot(clip ? { clip } : {}),
    );
  }
  await setMode(page, 'light');
}

// ── A: the row, then Quick Download ─────────────────────────────────────────
{
  const { app, page, check, finish } = await launchApp('diffusion-engine', {
    env: { HOME: home, UV_CACHE_DIR },
    timeout: 120_000,
  });
  for (const s of [app.process().stderr, app.process().stdout]) {
    s?.on('data', (c) => appendFileSync(APP_LOG, c));
  }
  try {
    await page.setViewportSize({ width: 1500, height: 940 });
    await page.click('[data-testid="nav-model-management"]');
    await page.waitForSelector('[data-testid="curated-families"]', { timeout: 20_000 });
    await sleep(1500);
    const card = '[data-testid="family-card-diffusiongemma"]';
    await page.locator(card).scrollIntoViewIfNeeded();
    await sleep(400);
    const note = await page
      .locator('[data-testid="family-engine-note-diffusiongemma"]')
      .textContent()
      .catch(() => null);
    log('header says:', JSON.stringify(note));
    check(note === 'Comes with its own engine: mlx-vlm, set up on first start.', 'no engine line');
    await clipShot(page, '01-dg-row', card);

    await page.click('[data-testid="family-toggle-diffusiongemma"]');
    await page.waitForSelector('[data-testid="detail-engine-note"]', { timeout: 15_000 });
    const ladder = await page.locator('[data-testid="quant-picker"]').count();
    check(ladder === 0, 'an MLX repo still shows a GGUF quant ladder');
    await sleep(600);
    await clipShot(page, '02-dg-detail', '[data-testid="models-view"]', 0);

    await page.locator(card).scrollIntoViewIfNeeded();
    const t0 = Date.now();
    await page.click('[data-testid="family-quick-diffusiongemma"]');
    log('Quick Download pressed');
    // The row's own bar, at once: an indeterminate sweep until bytes move.
    await page
      .waitForSelector('[data-testid="family-quick-progress-diffusiongemma"]', { timeout: 3_000 })
      .then(() => log('the row shows its progress bar'))
      .catch(() => check(false, 'no progress bar on the row'));
    await page.waitForFunction(
      (id) => window.__llm_store?.().getState().status.downloadedModelIds?.includes(id) === true,
      MODEL,
      { timeout: 900_000, polling: 1000 },
    );
    log(`downloaded in ${Math.round((Date.now() - t0) / 1000)} s`);
    const manifest = JSON.parse(readFileSync(path.join(store, 'model.json'), 'utf8')).model ?? {};
    log(
      'manifest:',
      JSON.stringify({
        repo: manifest.repo,
        incomplete: manifest.incomplete,
        files: manifest.files?.length,
      }),
    );
    check(
      manifest.repo === REPO && manifest.incomplete !== true,
      'the store manifest is not complete',
    );
    check(existsSync(shard) && !existsSync(`${shard}.part`), 'the cut shard was not finished');
    await sleep(1200);
    await page.locator(card).scrollIntoViewIfNeeded();
    await clipShot(page, '03-dg-on-disk', card);
  } catch (e) {
    check(false, `phase A threw: ${e instanceof Error ? e.message : e}`);
    await page.screenshot({ path: path.join(OUT, 'a-failure.png') }).catch(() => undefined);
  } finally {
    await finish();
  }
}

// ── B: relaunched with it chosen — mlx-vlm's server, then a chat ────────────
{
  writeFileSync(
    path.join(home, '.pi', 'desktop', 'settings.json'),
    JSON.stringify({ userMode: 'power', modelSelection: { mode: 'model', modelId: MODEL } }),
  );
  const { app, page, check, finish } = await launchApp('diffusion-engine-run', {
    env: { HOME: home, PI_BIN: undefined, PI_DIAG_PROMPTS: DIAG, UV_CACHE_DIR },
    waitFor: '[data-testid="composer-input"]',
    timeout: 120_000,
  });
  for (const s of [app.process().stderr, app.process().stdout]) {
    s?.on('data', (c) => appendFileSync(APP_LOG, c));
  }
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
      timeout: 60_000,
    });
    const t0 = Date.now();
    await page.waitForFunction(
      (m) => {
        const s = window.__llm_store?.().getState().status;
        return s?.model?.id === m && s.phase === 'ready' && s.serverRunning === true;
      },
      MODEL,
      { timeout: 900_000, polling: 1000 },
    );
    const st = await page.evaluate(() => {
      const s = window.__llm_store().getState().status;
      return { profile: s.profile, served: s.servedModelId, args: s.launchArgs };
    });
    log(`ready in ${Math.round((Date.now() - t0) / 1000)} s:`, JSON.stringify(st).slice(0, 700));
    check(st.profile?.engine === 'mlx-vlm', 'not launched on mlx-vlm');
    check((st.args ?? []).includes('mlx_vlm.server'), 'the argv does not run mlx_vlm.server');
    check(st.served === store, 'the server was not pointed at the library folder');
    await page.waitForFunction(
      () => (window.__pi_store().getState().agent.model?.id ?? '').length > 0,
      undefined,
      { timeout: 120_000 },
    );
    await sleep(Number(process.env.PRE_SEND_MS ?? 15_000));

    const turn = async (text, label) => {
      const before = await page.evaluate(
        () =>
          window
            .__pi_store()
            .getState()
            .messages.filter((m) => m.kind === 'assistant').length,
      );
      const used = usage().length;
      await page.click('[data-testid="composer-input"]');
      await page.keyboard.type(text);
      const t = Date.now();
      await page.keyboard.press('Enter');
      await page.waitForFunction(
        (n) => {
          const rows = window
            .__pi_store()
            .getState()
            .messages.filter((m) => m.kind === 'assistant');
          if (rows.length <= n) return false;
          return (rows[rows.length - 1].blocks ?? []).some((b) =>
            b.type === 'text'
              ? (b.text ?? '').length > 0
              : b.type === 'thinking'
                ? (b.thinking ?? '').length > 0
                : b.type === 'toolCall',
          );
        },
        before,
        { timeout: 300_000, polling: 50 },
      );
      const ttft = Date.now() - t;
      await page.waitForFunction(
        () => {
          const s = window.__pi_store().getState();
          return s.agent.isStreaming !== true && s.promptInFlight !== true;
        },
        undefined,
        { timeout: 600_000, polling: 500 },
      );
      await sleep(800);
      const reply = await page.evaluate(() => {
        const rows = window
          .__pi_store()
          .getState()
          .messages.filter((m) => m.kind === 'assistant');
        return (rows[rows.length - 1]?.blocks ?? [])
          .filter((b) => b.type === 'text')
          .map((b) => b.text)
          .join('')
          .trim();
      });
      log(
        `${label} (${Math.round((Date.now() - t) / 1000)} s, first token ${ttft} ms):`,
        JSON.stringify(reply.slice(0, 240)),
      );
      for (const u of usage().slice(used)) {
        log(`  request: prompt ${u.prompt}, cached ${u.cached}, computed ${u.prompt - u.cached}`);
      }
      await page.screenshot({ path: path.join(OUT, `${label}.png`) });
      return reply;
    };

    const hello = await turn('In one sentence: what are you good at?', '04-chat-hello');
    check(hello.length > 10, 'no answer to a plain question');
    const made = await turn(
      'Create a file named diffusion.txt containing the single word canvas, then tell me it is done.',
      '05-chat-tool',
    );
    const files = execFileSync('find', [
      home,
      '-name',
      'diffusion.txt',
      '-not',
      '-path',
      '*/node_modules/*',
    ])
      .toString()
      .trim()
      .split('\n')
      .filter(Boolean);
    log('diffusion.txt at:', files.join(', ') || '(nowhere)');
    check(files.length > 0, 'the tool call did not write the file');
    if (files[0]) {
      const body = readFileSync(files[0], 'utf8').trim();
      log('diffusion.txt says:', JSON.stringify(body));
      check(/canvas/i.test(body), 'the file does not say canvas');
    }
    check(made.length > 0, 'no reply after the tool call');
    const recall = await turn('What word did you put in the file?', '06-chat-recall');
    check(/canvas/i.test(recall), 'it does not remember the file it wrote');
  } catch (e) {
    check(false, `phase B threw: ${e instanceof Error ? e.message : e}`);
    await page.screenshot({ path: path.join(OUT, 'b-failure.png') }).catch(() => undefined);
  } finally {
    await finish();
  }
}
if (process.env.KEEP !== '1') execFileSync('rm', ['-rf', home]);
log(process.exitCode ? 'FAILED' : 'ok');
