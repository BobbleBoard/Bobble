/**
 * THE 6-BIT FAST DEFAULTS, MADE BY THE APP ITSELF (catalog `madeFrom`; the
 * user, 2026-11-29: "yes 6 bit default").
 *
 * The real app, HEADED (a model run), on the real library. For Spark-X2.6 4B
 * (made by its engine variant) and Nanbeige 4.2 3B (made by the pinned build):
 *   - the 6-bit file already in the library is set aside,
 *   - the app's own Download makes it again from the verified Q8 beside it
 *     (`llm:download-model`; the Q8 passes its sha and is not fetched), which
 *     checks the digest the catalog recorded for that build,
 *   - the made file must equal the one set aside (then that copy is removed;
 *     on any failure it is put back),
 *   - the model starts on its default quant, which must be the 6-bit file,
 *     and the server's own clock gives its decode speed.
 *
 * The Download is the app's whole Download: a model's MLX twin and drafters
 * that are missing are fetched too (Nanbeige's, 4.7 GB, on 2026-11-30 — the
 * 37 minutes of that run's "make").
 *
 *   PI_E2E_HEADED=1 node scripts/with-lock.mjs heavy -- \
 *     node apps/desktop/tests/e2e/made-quant-probe.mjs
 *
 * ONLY=<model id> runs one; OUT=… the folder for the numbers and screenshots
 * (a run updates the models it ran in result.json and keeps the rest).
 *
 * A MEMORY CAP of its own: a model server under this app is killed (server
 * first, never the app) the moment free memory falls under 40%, long before
 * the freeze guard's line, so a launch that over-asks is recorded, not felt by
 * every other run on the Mac, and the app is told to stop the server so its
 * supervisor does not relaunch it. It cannot take back an allocation already
 * under way: Nanbeige's launch (2026-11-30) still reached 8–12% free for a
 * moment. The context plan counts its 22 blocks once, but they loop twice
 * (`nanbeige.num_loops`), so its 98,304-token window needed ~16.5 GB of KV,
 * not 8.25.
 */
import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'made-quant-2026-11-30');
const LIBRARY = path.join(
  process.env.BOBBLE_MODELS_DIR ?? path.join(homedir(), 'Bobble', 'Models'),
  'LLM',
);
const MODELS = [
  { id: 'spark-x2.6-4b', file: 'Spark-X2.6-4B-Q6_K.gguf', by: 'upstream-b11756' },
  { id: 'nanbeige4.2-3b', file: 'Nanbeige_Nanbeige4.2-3B-Q6_K.gguf', by: 'upstream-b11756' },
].filter((m) => process.env.ONLY === undefined || m.id === process.env.ONLY);
mkdirSync(OUT, { recursive: true });

const sha256Of = (file) =>
  new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('error', reject)
      .on('data', (c) => hash.update(c))
      .on('end', () => resolve(hash.digest('hex')));
  });

const RESULT = path.join(OUT, 'result.json');
const kept = existsSync(RESULT) ? JSON.parse(readFileSync(RESULT, 'utf8')).models : [];
const result = { models: [] };
/* As it goes (the freeze guard's kill leaves no `finally`), keeping the models not run now. */
const save = () => {
  const ran = new Set(result.models.map((m) => m.id));
  const models = [...kept.filter((m) => !ran.has(m.id)), ...result.models];
  writeFileSync(RESULT, `${JSON.stringify({ ...result, models }, null, 2)}\n`);
};

const { app, page, finish } = await launchApp('made-quant', {
  realCache: true,
  env: { PI_BIN: undefined, PI_E2E_HEADED: '1' },
  timeout: 120_000,
});
const appLog = [];
for (const stream of [app.process().stdout, app.process().stderr]) {
  stream?.on('data', (d) => appLog.push(String(d)));
}
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) }).catch(() => {});

/* THE CAP: model servers under this app only; another session's are never touched. */
const CAP_FREE_PCT = 40;
const appPid = String(app.process().pid);
const freePct = () => {
  try {
    const out = execFileSync('memory_pressure', ['-Q'], { encoding: 'utf8' });
    const m = /free percentage:\s*(\d+)%/.exec(out);
    return m === null ? null : Number(m[1]);
  } catch {
    return null;
  }
};
const myServers = () => {
  try {
    const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' })
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '');
    const parent = new Map(rows.map((l) => l.split(/\s+/, 2)));
    const underApp = (pid) => {
      for (let p = parent.get(pid), i = 0; p !== undefined && i < 12; p = parent.get(p), i++) {
        if (p === appPid) return true;
      }
      return false;
    };
    return rows
      .filter((l) => /llama-server|mlx_lm|rapid-mlx|mlx_vlm|kapitsa/.test(l))
      .map((l) => l.split(/\s+/, 1)[0])
      .filter(underApp);
  } catch {
    return [];
  }
};
let capped = null;
const cap = setInterval(() => {
  const free = freePct();
  if (free === null || free >= CAP_FREE_PCT) return;
  const pids = myServers();
  if (pids.length === 0) return;
  if (capped === null) {
    // Once per model: no relaunch from the supervisor after this.
    void page.evaluate(() => window.piDesktop.invoke('llm:stop-server', undefined)).catch(() => {});
  }
  capped = { free, pids, at: new Date().toISOString() };
  console.log(`CAP: ${free}% free, killing this app's model servers ${pids.join(', ')}`);
  for (const pid of pids) {
    try {
      process.kill(Number(pid), 'SIGKILL');
    } catch {}
  }
}, 200);
const status = () => page.evaluate(() => window.__llm_store().getState().status);

/** Whatever the app booted, stopped: each model is measured alone. */
const stopServer = async () => {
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
};

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 60_000,
  });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setBounds({ x: 80, y: 60, width: 1240, height: 800 });
  });
  await page.waitForTimeout(8000); // the boot's own start, if any, begins
  await stopServer();

  for (const m of MODELS) {
    const r = { id: m.id, file: m.file };
    result.models.push(r);
    capped = null;
    const made = path.join(LIBRARY, m.id, m.file);
    const aside = `${made}.probe-aside`;
    const before = existsSync(made) ? await sha256Of(made) : null;
    if (before !== null) renameSync(made, aside);
    r.before = before;
    try {
      /* MADE BY THE APP: its Download, the Q8 already beside it. */
      const logFrom = appLog.length;
      const t0 = Date.now();
      r.download = await page.evaluate(
        (modelId) => window.piDesktop.invoke('llm:download-model', { modelId, quant: 'Q6_K' }),
        m.id,
      );
      await page.waitForFunction(
        () => window.__llm_store().getState().status?.phase !== 'downloading',
        undefined,
        { timeout: 600_000, polling: 250 },
      );
      r.makeSeconds = (Date.now() - t0) / 1000;
      r.makeLog = appLog
        .slice(logFrom)
        .join('')
        .split('\n')
        .filter((l) => l.includes('[download]'))
        .map((l) => l.replace(LIBRARY, '<library>'));
      r.madeBy = r.makeLog.some((l) => l.includes(`making Q6_K`) && l.includes(`(${m.by})`))
        ? m.by
        : null;
      r.after = existsSync(made) ? await sha256Of(made) : null;
      for (const line of r.makeLog) console.log('  ', line.slice(0, 240));
      save();
      r.sameAsSetAside = before !== null && r.after === before;
      console.log(m.id, 'made:', JSON.stringify({ ...r, makeLog: r.makeLog.length }));
      if (r.after === null) throw new Error(`the app did not make ${m.file}: ${r.download?.error}`);

      /* RUNS ON IT: the default quant is the 6-bit file. */
      const t1 = Date.now();
      await page.evaluate(async (modelId) => {
        await window.piDesktop.invoke('llm:start-server', { modelId });
        await window.piDesktop.invoke('pi:restart', {});
        const st = window.__llm_store().getState().status;
        const provider = st.provider ?? 'llamacpp';
        const models = await window.piDesktop.invoke('pi:get-models', undefined);
        const target = models.models.find((x) => x.provider === provider);
        if (target !== undefined) {
          await window.piDesktop.invoke('pi:set-model', {
            provider: target.provider,
            modelId: target.id,
          });
        }
      }, m.id);
      await page.waitForFunction(
        (modelId) => {
          const st = window.__llm_store().getState().status;
          return (st?.serverRunning === true && st.model?.id === modelId) || st?.phase === 'error';
        },
        m.id,
        { timeout: 300_000, polling: 250 },
      );
      const st = await status();
      r.loadSeconds = (Date.now() - t1) / 1000;
      r.quant = st.model?.quant ?? st.quant ?? null;
      r.engineBuild = st.engineBuild?.variantId ?? null;
      r.loadsMadeFile = JSON.stringify(st.launchArgs ?? []).includes(m.file);
      r.error = st.error ?? null;
      if (capped !== null) {
        r.capped = capped;
        throw new Error(`the launch took the Mac to ${capped.free}% free; stopped at the cap`);
      }
      if (st.serverRunning !== true) throw new Error(`did not load: ${st.error}`);
      save();
      await shot(`${m.id}-loaded`);

      const base = (st.baseUrl ?? '').replace(/\/+$/, '');
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Write a short story about a lighthouse keeper.' }],
          max_tokens: 256,
          temperature: 0,
          cache_prompt: false,
          chat_template_kwargs: { enable_thinking: false },
        }),
      }).catch((e) => ({ ok: false, error: String(e) }));
      if (res.ok) {
        const t = (await res.json()).timings ?? {};
        r.decodeTps = t.predicted_per_second ?? null;
        r.decodeTokens = t.predicted_n ?? null;
      } else {
        r.decodeError = res.error ?? `HTTP ${res.status}`;
      }
      console.log(m.id, JSON.stringify({ ...r, makeLog: undefined }));
      await stopServer();
    } catch (err) {
      r.failure = err instanceof Error ? err.message : String(err);
      console.log('ERROR', m.id, r.failure);
      await shot(`${m.id}-error`);
    } finally {
      /* The library as it was: the made copy if it matched, else the one set aside. */
      if (existsSync(aside)) {
        if (r.sameAsSetAside === true) rmSync(aside);
        else {
          rmSync(made, { force: true });
          renameSync(aside, made);
          r.restored = true;
        }
      }
      save();
    }
  }
} catch (err) {
  result.error = err instanceof Error ? err.message : String(err);
  console.log('ERROR', result.error);
  await shot('99-error');
} finally {
  clearInterval(cap);
  save();
  console.log('RESULT', JSON.stringify(result.models.map((m) => ({ ...m, makeLog: undefined }))));
  await finish();
}
