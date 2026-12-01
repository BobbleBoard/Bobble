/**
 * DOES INKLING 2 MINI FIT THIS MAC? — the measurement the Intelligent default
 * waits on (the user, 2026-11-29: "inkling as default 'intelligent' for now").
 *
 * The real app, HEADED (a model run), on the real library: start Inkling the
 * way the Intelligent pick does (`llm:start-server`, the catalog's default
 * quant, on Unsloth's llama.cpp), then
 *   - a typed question in a new chat,
 *   - a picture pasted with a question (it must see the boxes' colours),
 *   - the server's own timings for a short and a long prompt (decode and
 *     prefill tokens per second, from llama-server's `timings`),
 * while the system's free memory and the server's footprint are sampled every
 * half second. The guardian's line: a run must leave the Mac above 25% free at
 * its peak.
 *
 *   PI_E2E_HEADED=1 node scripts/with-lock.mjs heavy -- \
 *     node apps/desktop/tests/e2e/inkling-fit-probe.mjs
 *
 * QUANT=… picks another quant of the entry; OUT=… the folder for the numbers
 * and screenshots.
 *
 * ITS FIRST RUN (2026-11-30, the 24 GB M5, the IQ4_XS) ended at the freeze
 * guard: the load took the Mac to 6–14% free and the guard killed it, then
 * killed the relaunch the orphaned app made (deliverables/inkling-fit-2026-11-30
 * NOTES.md). Since then it stops whatever model the app booted before it
 * starts Inkling (the boot's SenseNova load overlapped the first), and it
 * writes its numbers as it goes, so a kill still leaves them.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'inkling-2-mini';
const QUANT = process.env.QUANT; // the catalog default when unset
const OUT = process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'inkling-fit-2026-11-30');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---- memory, every half second, outside the app ---- */
const samples = [];
let phase = 'launch';
const freePct = () => {
  try {
    const out = execFileSync('memory_pressure', ['-Q'], { encoding: 'utf8' });
    const m = /free percentage:\s*(\d+)%/.exec(out);
    return m === null ? null : Number(m[1]);
  } catch {
    return null;
  }
};
const serverPids = () => {
  try {
    return execFileSync('pgrep', ['-f', 'llama-server'], { encoding: 'utf8' })
      .split('\n')
      .map((s) => Number(s.trim()))
      .filter((n) => n > 0);
  } catch {
    return [];
  }
};
/** phys_footprint of a process in bytes (it counts the Metal buffers a server maps). */
const footprintOf = (pid) => {
  try {
    const out = execFileSync('footprint', [String(pid)], { encoding: 'utf8', timeout: 4000 });
    const m = /Footprint:\s*([\d.]+)\s*(KB|MB|GB)/i.exec(out);
    if (m === null) return null;
    const mult = { KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }[m[2].toUpperCase()];
    return Number(m[1]) * mult;
  } catch {
    return null;
  }
};
const SAMPLES = path.join(OUT, 'samples.jsonl');
writeFileSync(SAMPLES, '');
const sampler = setInterval(() => {
  const pids = serverPids();
  const s = {
    at: Date.now(),
    phase,
    free: freePct(),
    server: pids.map((p) => footprintOf(p)).reduce((a, b) => a + (b ?? 0), 0),
  };
  samples.push(s);
  // As it goes: the freeze guard's kill leaves no `finally`.
  appendFileSync(SAMPLES, `${JSON.stringify(s)}\n`);
}, 500);
const baselineFree = freePct();

const { app, page, finish } = await launchApp('inkling-fit', {
  realCache: true,
  env: { PI_BIN: undefined, PI_E2E_HEADED: '1' },
  timeout: 120_000,
});
const APP_LOG = path.join(OUT, 'app.log');
writeFileSync(APP_LOG, '');
for (const stream of [app.process().stdout, app.process().stderr]) {
  stream?.on('data', (d) => appendFileSync(APP_LOG, d));
}

const result = { model: MODEL, quant: QUANT ?? '(catalog default)', baselineFree, turns: [] };
const save = () =>
  writeFileSync(path.join(OUT, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) }).catch(() => {});

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 60_000,
  });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setBounds({ x: 80, y: 60, width: 1240, height: 800 });
  });

  /* ALONE: whatever the app booted is stopped first (the first run's SenseNova
     load overlapped Inkling's). */
  phase = 'boot';
  await page.waitForTimeout(8000);
  await page
    .waitForFunction(
      () => window.__llm_store?.().getState().status?.phase !== 'starting',
      undefined,
      {
        timeout: 300_000,
        polling: 250,
      },
    )
    .catch(() => {});
  await page.evaluate(() => window.piDesktop.invoke('llm:stop-server', undefined));
  await page.waitForFunction(
    () => window.__llm_store().getState().status?.serverRunning !== true,
    undefined,
    { timeout: 60_000, polling: 250 },
  );
  result.freeBeforeLoad = freePct();
  save();

  /* LOAD: the way the Intelligent pick starts it. */
  phase = 'load';
  const t0 = Date.now();
  const started = await page.evaluate(
    async ({ modelId, quant }) => {
      const r = await window.piDesktop.invoke('llm:start-server', {
        modelId,
        ...(quant === undefined ? {} : { quant }),
      });
      await window.piDesktop.invoke('pi:restart', {});
      const status = window.__llm_store().getState().status;
      const provider = status.provider ?? 'llamacpp';
      const models = await window.piDesktop.invoke('pi:get-models', undefined);
      const target = models.models.find((m) => m.provider === provider);
      if (target !== undefined) {
        await window.piDesktop.invoke('pi:set-model', {
          provider: target.provider,
          modelId: target.id,
        });
      }
      return { start: r, provider, target: target === undefined ? null : target.id };
    },
    { modelId: MODEL, quant: QUANT },
  );
  result.start = started;
  console.log('start:', JSON.stringify(started));
  await page.waitForFunction(
    (modelId) => {
      const st = window.__llm_store?.().getState().status;
      return (st?.serverRunning === true && st.model?.id === modelId) || st?.phase === 'error';
    },
    MODEL,
    { timeout: 900_000, polling: 250 },
  );
  const status = await page.evaluate(() => window.__llm_store().getState().status);
  result.loadSeconds = (Date.now() - t0) / 1000;
  result.status = {
    model: status.model ?? null,
    engine: status.profile ?? null,
    engineBuild: status.engineBuild?.variantId ?? null,
    baseUrl: status.baseUrl,
    launchMode: status.launchMode ?? null,
    visionReady: status.visionReady ?? null,
    blindReason: status.blindReason ?? null,
    launchArgs: status.launchArgs ?? null,
    phase: status.phase ?? null,
    error: status.error ?? null,
  };
  console.log(`load: ${result.loadSeconds.toFixed(1)} s`, JSON.stringify(result.status));
  save();
  await shot('01-loaded');
  if (status.serverRunning !== true) throw new Error(`did not load: ${status.error}`);

  const settle = () =>
    page
      .waitForFunction(
        () => {
          const s = window.__pi_store().getState();
          return !s.agent.isStreaming && !s.promptInFlight;
        },
        undefined,
        { timeout: 600_000, polling: 200 },
      )
      .catch(() => console.log('  (reply still going at the cap)'));
  const lastAnswer = () =>
    page.evaluate(() => {
      const msgs = window.__pi_store().getState().messages;
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].kind === 'assistant') {
          return (msgs[i].blocks ?? [])
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('')
            .slice(0, 600);
        }
      }
      return '';
    });
  const ask = async (label, text, before) => {
    await page.click('[data-testid="composer-input"]');
    if (before !== undefined) await before();
    await page.keyboard.type(text, { delay: 25 });
    const sent = Date.now();
    await page.keyboard.press('Enter');
    await settle();
    const answer = await lastAnswer();
    result.turns.push({ label, seconds: (Date.now() - sent) / 1000, answer });
    save();
    console.log(`${label}: ${((Date.now() - sent) / 1000).toFixed(1)} s — ${answer.slice(0, 160)}`);
  };

  phase = 'chat';
  await page.waitForTimeout(1500);
  await ask('a typed question', 'In three sentences: why does a refrigerator need a compressor?');
  await shot('02-text-turn');

  phase = 'picture';
  await page.click('[data-testid="new-chat"]').catch(() => {});
  await sleep(1500);
  await ask(
    'a picture',
    'What colours are the four boxes in this picture, left to right?',
    async () => {
      await app.evaluate(({ clipboard, nativeImage }) => {
        const w = 640;
        const h = 420;
        const buf = Buffer.alloc(w * h * 4);
        const colours = [
          [214, 64, 69],
          [54, 120, 210],
          [64, 170, 96],
          [240, 180, 40],
        ];
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const o = (y * w + x) * 4;
            const inBox = y > 110 && y < 310 && x % 160 > 20 && x % 160 < 140;
            const [r, g, b] = inBox ? colours[Math.floor(x / 160)] : [236, 239, 243];
            buf[o] = b;
            buf[o + 1] = g;
            buf[o + 2] = r;
            buf[o + 3] = 255;
          }
        }
        clipboard.writeImage(nativeImage.createFromBitmap(buf, { width: w, height: h }));
      });
      await page.keyboard.press('Meta+V');
      await sleep(900);
    },
  );
  await shot('03-picture-turn');
  const seen = (result.turns.at(-1)?.answer ?? '').toLowerCase();
  result.pictureColours = ['red', 'blue', 'green', 'yellow'].filter((c) => seen.includes(c));

  /* THE SERVER'S OWN CLOCK: llama-server returns `timings` on a plain request. */
  phase = 'timings';
  const base = (await page.evaluate(() => window.__llm_store().getState().status.baseUrl)) ?? '';
  const timed = async (label, content, maxTokens) => {
    const res = await fetch(`${base.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content }],
        max_tokens: maxTokens,
        temperature: 0,
        cache_prompt: false,
        chat_template_kwargs: { enable_thinking: false },
      }),
    }).catch((e) => ({ ok: false, error: String(e) }));
    if (!res.ok) {
      result[label] = { error: res.error ?? `HTTP ${res.status}` };
      return;
    }
    const j = await res.json();
    const t = j.timings ?? {};
    result[label] = {
      promptTokens: t.prompt_n ?? null,
      prefillTps: t.prompt_per_second ?? null,
      decodeTokens: t.predicted_n ?? null,
      decodeTps: t.predicted_per_second ?? null,
    };
    console.log(label, JSON.stringify(result[label]));
  };
  await timed('short', 'Write a short story about a lighthouse keeper, about 300 words.', 256);
  const long = Array.from(
    { length: 260 },
    (_, i) =>
      `Note ${i + 1}: module ${(i * 7) % 13} was reviewed; ${i % 4} issue(s) remain; the ${['parser', 'renderer', 'cache', 'scheduler'][i % 4]} team owns the follow-up in week ${1 + (i % 6)}.`,
  ).join('\n');
  await timed('long', `${long}\n\nSummarize these notes in two sentences.`, 64);
  phase = 'done';
  await shot('04-after');
} catch (err) {
  result.error = err instanceof Error ? err.message : String(err);
  console.log('ERROR', result.error);
  await shot('99-error');
} finally {
  clearInterval(sampler);
  const during = samples.filter((s) => s.phase !== 'launch' && s.phase !== 'boot');
  const frees = during.map((s) => s.free).filter((v) => v !== null);
  const servers = during.map((s) => s.server).filter((v) => v > 0);
  result.memory = {
    baselineFreePct: baselineFree,
    minFreePct: frees.length > 0 ? Math.min(...frees) : null,
    minFreeByPhase: Object.fromEntries(
      [...new Set(during.map((s) => s.phase))].map((p) => [
        p,
        Math.min(...during.filter((s) => s.phase === p && s.free !== null).map((s) => s.free)),
      ]),
    ),
    serverPeakGiB: servers.length > 0 ? Math.max(...servers) / 1024 ** 3 : null,
    samples: samples.length,
  };
  result.guardianLine = { minFreePct: 25, held: (result.memory.minFreePct ?? 0) > 25 };
  save();
  console.log('RESULT', JSON.stringify({ ...result, turns: result.turns.map((t) => t.label) }));
  await finish();
}
