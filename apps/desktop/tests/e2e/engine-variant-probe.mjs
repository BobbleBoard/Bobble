/**
 * A MODEL THAT BRINGS ITS OWN ENGINE, from the Recommended tab to a chat reply.
 *
 * The user: "if we add a specialized inference engine that model is in the
 * recommended tab ... just note right there on download". This drives the
 * whole of that in a throwaway home, against the real Hugging Face and the real
 * GitHub release:
 *
 *   A. Recommended shows Ternary Bonsai 2 and K2 Horizon, each saying on its
 *      Download which engine comes with it (header line and detail pane).
 *   B. Quick Download lands on the CURATED entry (no bare hub registration),
 *      fetches the weights, the projector and Prism ML's engine (.built.json).
 *   C. Relaunched with Bonsai chosen, it starts on that engine and answers,
 *      including a tool call that writes a file.
 *
 * The weights are NOT pulled whole: BONSAI_GGUF (a copy already verified
 * against the catalog sha) is cloned into the home's library as a `.part` cut
 * 4 MB short, so the downloader's own resume fetches the tail from Hugging Face
 * and checks the sha of the whole file — the real path, 4 MB of it.
 *
 *   BONSAI_GGUF=/path/Ternary-Bonsai-2-27B-PQ2_0.gguf OUT=… node tests/e2e/engine-variant-probe.mjs
 */
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const SRC = process.env.BONSAI_GGUF ?? '';
const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'engine-variant');
const MODEL = 'ternary-bonsai-2-27b';
const FILE = 'Ternary-Bonsai-2-27B-PQ2_0.gguf';
if (!existsSync(SRC)) {
  console.error('engine-variant-probe: set BONSAI_GGUF to a verified PQ2_0 file');
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });
const APP_LOG = path.join(OUT, 'app.log');
writeFileSync(APP_LOG, '');
// Every request's prompt and cached tokens (provider-llamacpp's diagnostics):
// the prefill each turn pays, and whether the cache carried the last one.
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

const home = probeHome('engine-variant');
// The two launches share this home; the harness would delete it at the first
// finish(). Removed at the end instead (it holds the clone of the weights).
process.env.PI_E2E_KEEP_HOME = '1';
const libDir = path.join(home, 'Bobble', 'Models', 'LLM', MODEL);
mkdirSync(libDir, { recursive: true });
const part = path.join(libDir, `${FILE}.part`);
execFileSync('cp', ['-c', SRC, part]); // APFS clone: no second 7 GB on disk
truncateSync(part, statSync(SRC).size - 4 * 1024 * 1024);
const engineMarker = path.join(
  home,
  '.cache',
  'bobble',
  'llamacpp',
  'prism-ternary',
  '.built.json',
);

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

// ── A + B: the Recommended tab, then Quick Download ─────────────────────────
{
  const { app, page, check, finish } = await launchApp('engine-variant', {
    // The supervisor is needed (it downloads); with nothing on disk the boot
    // has no model to start, and the mock pi never asks for one.
    env: { HOME: home },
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

    for (const fam of ['bonsai2', 'k2-horizon']) {
      await page.locator(`[data-testid="family-card-${fam}"]`).scrollIntoViewIfNeeded();
      await sleep(400);
      const note = await page
        .locator(`[data-testid="family-engine-note-${fam}"]`)
        .textContent()
        .catch(() => null);
      log(`${fam} header says:`, JSON.stringify(note));
      check(/^Comes with its own engine: /.test(note ?? ''), `${fam}: no engine line`);
    }
    await page.locator('[data-testid="family-card-bonsai2"]').scrollIntoViewIfNeeded();
    await sleep(300);
    await clipShot(page, '01-bonsai-row', '[data-testid="family-card-bonsai2"]');
    await page.locator('[data-testid="family-card-k2-horizon"]').scrollIntoViewIfNeeded();
    await sleep(300);
    await clipShot(page, '02-k2-row', '[data-testid="family-card-k2-horizon"]');

    // The detail pane's Download says it too.
    await page.locator('[data-testid="family-card-bonsai2"]').scrollIntoViewIfNeeded();
    await page.click('[data-testid="family-toggle-bonsai2"]');
    await page.waitForSelector('[data-testid="detail-engine-note"]', { timeout: 15_000 });
    const detailNote = await page.locator('[data-testid="detail-engine-note"]').textContent();
    log('detail says:', JSON.stringify(detailNote));
    check(/Prism ML’s llama\.cpp, 12 MB/.test(detailNote ?? ''), 'detail: wrong engine line');
    await sleep(600);
    await clipShot(page, '03-detail', '[data-testid="models-view"]', 0);

    // Quick Download — the button a person presses.
    await page.locator('[data-testid="family-card-bonsai2"]').scrollIntoViewIfNeeded();
    const t0 = Date.now();
    await page.click('[data-testid="family-quick-bonsai2"]');
    log('Quick Download pressed');
    await page.waitForFunction(
      (id) => window.__llm_store?.().getState().status.downloadedModelIds?.includes(id) === true,
      MODEL,
      { timeout: 900_000, polling: 1000 },
    );
    log(`downloaded in ${Math.round((Date.now() - t0) / 1000)} s`);
    // The engine is fetched right after the weights, inside the same job.
    for (let i = 0; i < 120 && !existsSync(engineMarker); i++) await sleep(500);
    check(existsSync(engineMarker), 'the engine was not installed with the download');
    if (existsSync(engineMarker)) log('engine marker:', readFileSync(engineMarker, 'utf8').trim());
    const onDisk = readdirSync(libDir);
    log('library:', onDisk.join(', '));
    check(onDisk.includes(FILE), 'weights missing');
    check(onDisk.includes('Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf'), 'projector missing');
    const hubFile = path.join(home, '.pi', 'desktop', 'hf-models.json');
    const hub = existsSync(hubFile) ? readFileSync(hubFile, 'utf8') : '[]';
    check(!/Bonsai/i.test(hub), 'a bare hub entry was registered instead of the curated one');
    await sleep(1200);
    await page.locator('[data-testid="family-card-bonsai2"]').scrollIntoViewIfNeeded();
    await clipShot(page, '04-bonsai-on-disk', '[data-testid="family-card-bonsai2"]');
  } catch (e) {
    check(false, `phase A/B threw: ${e instanceof Error ? e.message : e}`);
    await page.screenshot({ path: path.join(OUT, 'ab-failure.png') }).catch(() => undefined);
  } finally {
    await finish();
  }
}

// ── C: relaunched with Bonsai chosen — it runs on Prism's engine and answers ─
const markerTime = existsSync(engineMarker) ? statSync(engineMarker).mtimeMs : -1;
{
  writeFileSync(
    path.join(home, '.pi', 'desktop', 'settings.json'),
    JSON.stringify({ userMode: 'power', modelSelection: { mode: 'model', modelId: MODEL } }),
  );
  const { app, page, check, finish } = await launchApp('engine-variant-run', {
    env: { HOME: home, PI_BIN: undefined, PI_DIAG_PROMPTS: DIAG },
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
    // The boot starts the chosen model by itself (ensureChatServerReady); a
    // second start from here would throw that load away mid-way.
    await page.waitForFunction(
      (m) => {
        const s = window.__llm_store?.().getState().status;
        return s?.model?.id === m && s.phase === 'ready' && s.serverRunning === true;
      },
      MODEL,
      { timeout: 600_000, polling: 1000 },
    );
    const appLog = readFileSync(APP_LOG, 'utf8');
    const routed = /\[engine\] ternary-bonsai-2-27b → variant "prism-ternary" \(([^)]+)\)/.exec(
      appLog,
    );
    log('engine line:', routed?.[0] ?? '(none)');
    check(routed !== null, 'the launch did not use the Prism engine');
    // Installed once, at download: the relaunch reuses it (offline-ready).
    check(
      existsSync(engineMarker) && statSync(engineMarker).mtimeMs === markerTime,
      'the engine was installed again on relaunch',
    );
    await page.waitForFunction(
      (m) => (window.__pi_store().getState().agent.model?.id ?? '').startsWith(m),
      MODEL,
      { timeout: 120_000 },
    );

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
      // Enter → the first token of the new reply, thinking or text.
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
        const last = rows[rows.length - 1];
        return (last?.blocks ?? [])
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

    const st = await page.evaluate(() => {
      const s = window.__llm_store().getState().status;
      return {
        profile: s.profile,
        engine: s.engine,
        contextWindow: s.contextWindow,
        args: s.launchArgs,
      };
    });
    log('launch:', JSON.stringify(st).slice(0, 900));
    // A person reads the screen before typing; the warm-up uses those seconds.
    await sleep(Number(process.env.PRE_SEND_MS ?? 20_000));
    const hello = await turn('In one sentence: what are you good at?', '05-chat-hello');
    check(hello.length > 10, 'no answer to a plain question');
    const made = await turn(
      'Create a file named bonsai.txt containing the single word ternary, then tell me it is done.',
      '06-chat-tool',
    );
    const files = execFileSync('find', [
      home,
      '-name',
      'bonsai.txt',
      '-not',
      '-path',
      '*/node_modules/*',
    ])
      .toString()
      .trim()
      .split('\n')
      .filter(Boolean);
    log('bonsai.txt at:', files.join(', ') || '(nowhere)');
    check(files.length > 0, 'the tool call did not write the file');
    if (files[0]) {
      const body = readFileSync(files[0], 'utf8').trim();
      log('bonsai.txt says:', JSON.stringify(body));
      check(/ternary/i.test(body), 'the file does not say ternary');
    }
    check(made.length > 0, 'no reply after the tool call');
    const recall = await turn('What word did you put in the file?', '07-chat-recall');
    check(/ternary/i.test(recall), 'it does not remember the file it wrote');
    const metrics = await page.evaluate(
      () => window.__llm_store().getState().status.metrics ?? null,
    );
    log('metrics:', JSON.stringify(metrics));
  } catch (e) {
    check(false, `phase C threw: ${e instanceof Error ? e.message : e}`);
    await page.screenshot({ path: path.join(OUT, 'c-failure.png') }).catch(() => undefined);
  } finally {
    await finish();
  }
}
if (process.env.KEEP !== '1') execFileSync('rm', ['-rf', home]);
log(process.exitCode ? 'FAILED' : 'ok');
