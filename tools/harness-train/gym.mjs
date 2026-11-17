/**
 * THE HARNESS GYM: the real app, hidden, many at once, every model call on the
 * training box. It runs a bank of tasks K times each and keeps, per run, what the
 * model saw (every request body), what it did (pi's session), what it left (the
 * chat's folder) and whether the task's own checks pass.
 *
 * The user (2026-11-15): "we're going to really push fine tuning a model for this
 * harness" — data from the 4B itself, no larger model through the harness. A
 * TEACHER run gets a cheat sheet after the system prompt (the behaviour brief plus
 * the task's hints, via BOBBLE_TRAIN_BRIEF_FILE); the student is later trained on
 * those runs re-rendered with the short runtime prompt, so the cheat sheet moves
 * into the weights.
 *
 * Model: llama-server on the 3090 Ti over Tailscale (tools/harness-train/README.md),
 * reached through the app's own provider via models.json (PI_E2E_NO_SERVER=1, the
 * unsend-real-pi-probe recipe). Everything else is the app as shipped.
 *
 *   TASKS=tools/harness-train/tasks/pilot.jsonl MODE=base|teacher K=1 INSTANCES=4 \
 *     OUT=deliverables/harness-train/<run> node tools/harness-train/gym.mjs
 *
 * Headless on purpose: a data run is thousands of chats (the gates run headed).
 */

import { spawn } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchApp, probeHome } from '../../apps/desktop/tests/e2e/harness.mjs';
import { filesUnder, verifyRun } from './verify.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const TASKS = process.env.TASKS ?? path.join(HERE, 'tasks', 'pilot.jsonl');
const MODE = process.env.MODE === 'teacher' ? 'teacher' : 'base';
const K = Number(process.env.K ?? 1);
const INSTANCES = Number(process.env.INSTANCES ?? 4);
/** The training box's llama-server (its Tailscale address), e.g. http://<box>:8080/v1. */
const BASE_URL = process.env.BASE_URL;
if (BASE_URL === undefined || BASE_URL === '') {
  console.error(
    'BASE_URL is required: the llama-server the gym talks to, e.g. http://<training box>:8080/v1',
  );
  process.exit(2);
}
const MODEL = process.env.MODEL ?? 'spark-x2.6-4b';
const CTX = Number(process.env.CTX ?? 32_768);
const CAP_MS = Number(process.env.TURN_CAP_S ?? 300) * 1000;
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
/** `train` or `eval`: only that half of the bank. */
const SPLIT = process.env.SPLIT ?? null;
const OUT = path.resolve(
  process.env.OUT ?? path.join(REPO, 'deliverables', 'harness-train', `${MODE}-${Date.now()}`),
);
mkdirSync(path.join(OUT, 'runs'), { recursive: true });
/*
 * THE MAC STAYS AWAKE FOR THE RUN. MEASURED 2026-11-17: the display slept at
 * 07:50, the Mac dropped to a dark wake, every request to the box hung for eight
 * minutes and then failed ('fetch failed') — 16 of 46 runs of one evaluation.
 * caffeinate holds idle, system and disk sleep off until this process exits.
 */
spawn('caffeinate', ['-ims', '-w', String(process.pid)], {
  stdio: 'ignore',
  detached: true,
}).unref();
const BRIEF = MODE === 'teacher' ? readFileSync(path.join(HERE, 'brief.md'), 'utf8') : '';

const log = (...a) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${a.join(' ')}`;
  console.log(line);
  appendFileSync(path.join(OUT, 'gym.log'), `${line}\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── the tasks ──────────────────────────────────────────────────────────────
const tasks = readFileSync(TASKS, 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '' && !l.startsWith('//'))
  .map((l) => JSON.parse(l))
  .filter((t) => ONLY === null || ONLY.has(t.id) || ONLY.has(t.family))
  .filter((t) => SPLIT === null || t.split === SPLIT);
const jobs = [];
for (let k = 0; k < K; k++) for (const t of tasks) jobs.push({ task: t, k });
log(
  `${tasks.length} tasks × K=${K} = ${jobs.length} runs, mode ${MODE}, prompt ${process.env.PROMPT ?? 'full'}, ${INSTANCES} instances, ${BASE_URL} → ${OUT}`,
);

// ── local pages for the reading and search families ────────────────────────
const DOCS = path.join(HERE, 'docs');
const PAGE_HOST_NAME = 'gym-pages.localhost';
const pageServer = http.createServer((req, res) => {
  const name = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\/+/, '');
  const file = path.join(DOCS, 'pages', name);
  if (
    !file.startsWith(path.join(DOCS, 'pages')) ||
    !existsSync(file) ||
    statSync(file).isDirectory()
  ) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  res.writeHead(200, {
    'content-type': name.endsWith('.html')
      ? 'text/html; charset=utf-8'
      : 'text/plain; charset=utf-8',
  });
  res.end(readFileSync(file));
});
await new Promise((r) => pageServer.listen(0, '127.0.0.1', r));
const PAGE_PORT = pageServer.address().port;
const pageServer6 = http.createServer(pageServer.listeners('request')[0]);
await new Promise((r) => pageServer6.listen(PAGE_PORT, '::1', r)).catch(() => {});
const PAGES = `http://${PAGE_HOST_NAME}:${PAGE_PORT}`;
/*
 * THE DOCUMENTS LIVE AT A NEUTRAL PATH. Pointed at the repo, every reading task's
 * prompt (and so its training text) carried this Mac's user folder; a copy under
 * /tmp keeps the data free of it.
 */
const GYM_FILES = '/tmp/bobble-gym/files';
cpSync(path.join(DOCS, 'files'), GYM_FILES, { recursive: true });
/** `{PAGES}` and `{DOCS}` in a task's prompt become the live addresses. */
const fill = (s) => s.replaceAll('{PAGES}', PAGES).replaceAll('{DOCS}', GYM_FILES);

// ── one app instance ───────────────────────────────────────────────────────
function writeModelsJson(home) {
  const file = path.join(home, '.pi', 'agent', 'models.json');
  mkdirSync(path.dirname(file), { recursive: true });
  // The app's own block for this model (read off a real run), pointed at the box.
  writeFileSync(
    file,
    `${JSON.stringify(
      {
        providers: {
          llamacpp: {
            baseUrl: BASE_URL,
            api: 'llamacpp-stream',
            apiKey: 'none',
            compat: {
              supportsDeveloperRole: false,
              supportsReasoningEffort: false,
              supportsUsageInStreaming: false,
            },
            models: [
              {
                id: MODEL,
                name: 'Spark-X2.6 4B',
                input: ['text'],
                contextWindow: CTX,
                maxTokens: CTX - 4096,
              },
            ],
          },
        },
      },
      null,
      2,
    )}\n`,
  );
}

function newestSession(home, since) {
  const root = path.join(home, '.pi', 'agent', 'sessions');
  let best = null;
  const walk = (d) => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const p = path.join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (
        n.endsWith('.jsonl') &&
        st.mtimeMs >= since &&
        (best === null || st.mtimeMs > best.t)
      )
        best = { p, t: st.mtimeMs };
    }
  };
  walk(root);
  return best?.p ?? null;
}

async function instance(n, queue, results) {
  const home = probeHome(`gym-${n}`);
  const dir = path.join(OUT, `inst-${n}`);
  mkdirSync(dir, { recursive: true });
  const briefFile = path.join(dir, 'brief.md');
  writeFileSync(briefFile, '');
  const promptsLog = path.join(dir, 'prompts.log');
  writeFileSync(
    path.join(home, '.bobble', 'settings.json'),
    `${JSON.stringify({ modelSelection: { mode: 'model', modelId: MODEL }, contextOverrides: { [MODEL]: CTX } }, null, 2)}\n`,
  );
  writeModelsJson(home);
  const { app, page, finish } = await launchApp(`gym-${n}`, {
    realCache: true,
    env: {
      HOME: home,
      PI_BIN: undefined,
      PI_E2E_NO_SERVER: '1',
      PI_DIAG_PROMPTS: promptsLog,
      PI_DIAG_PROMPTS_FULL: '1',
      BOBBLE_TRAIN_BRIEF_FILE: briefFile,
      // PROMPT=compact: the short runtime prompt a tuned model gets (prompt/compact-prompt.ts).
      ...(process.env.PROMPT === 'compact' ? { BOBBLE_PROMPT: 'compact' } : {}),
      // The utility lanes (office's writer, titles, the reviewer) use the chat
      // model's server, as in the app.
      BOBBLE_UTILITY_BASE_URL: BASE_URL,
      BOBBLE_UTILITY_MODEL: MODEL,
      // The document pipeline's own Python (the app finds it under the real cache).
      PI_OFFICE_GEN_PYTHON: path.join(
        homedir(),
        '.cache',
        'pi-desktop',
        'engines',
        'office-venv',
        'bin',
        'python',
      ),
      HF_HOME: path.join(homedir(), '.cache', 'huggingface'),
    },
    timeout: 120_000,
  });
  /*
   * THE APP'S OWN OUTPUT IS KEPT. 2026-11-17: one instance's app closed in the
   * middle of a run (the first in ~900 runs), and with the throwaway home gone
   * nothing said why. Main-process stdout/stderr go to inst-<n>/app.log.
   */
  const appLog = createWriteStream(path.join(dir, 'app.log'), { flags: 'a' });
  app.process().stdout?.pipe(appLog);
  app.process().stderr?.pipe(appLog);
  let current = null;
  try {
    await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 90_000 });
    await page.evaluate(() => window.piDesktop.invoke('pi:start', {}));
    await page.waitForFunction(
      (m) => (window.__pi_store().getState().agent.model?.id ?? '').startsWith(m),
      MODEL,
      { timeout: 120_000 },
    );
    log(`inst ${n}: up (${MODEL} at ${BASE_URL})`);
    for (;;) {
      const job = queue.shift();
      if (job === undefined) break;
      const { task, k } = job;
      const id = `${task.id}-k${k}`;
      current = id;
      writeFileSync(
        briefFile,
        MODE === 'teacher' ? `${BRIEF.trim()}\n\n${fill(task.hint ?? '')}`.trim() : '',
      );
      const bodiesFile = `${promptsLog}.bodies.jsonl`;
      const bodiesFrom = existsSync(bodiesFile) ? statSync(bodiesFile).size : 0;
      await page.click('[data-testid="new-chat"]').catch(() => {});
      await sleep(1200);
      const nBefore = await page.evaluate(() => window.__pi_store().getState().messages.length);
      const t0 = Date.now();
      const prompt = fill(task.prompt);
      await page.click('[data-testid="composer-input"]');
      await page.keyboard.insertText(prompt);
      await page.keyboard.press('Enter');
      let watching = true;
      let cards = 0;
      const cardWatch = (async () => {
        while (watching) {
          const c = await page
            .evaluate(() => document.querySelector('[data-testid="permission-dialog"]') !== null)
            .catch(() => false);
          if (c) {
            cards++;
            /*
             * DENIED, not allowed. The gym's shell is not fenced to its throwaway
             * home (2026-11-16: a tuned run listed folders in the real home looking
             * for a skills file), so whatever the bash reviewer flags as risky is
             * refused rather than waved through. A separate macOS user or a VM is
             * the real fence before large runs.
             */
            await page.click('[data-testid="permission-deny"]', { timeout: 5000 }).catch(() => {});
          }
          await sleep(700);
        }
      })();
      const ended = await page
        .waitForFunction(
          (k0) => {
            const s = window.__pi_store().getState();
            const m = s.messages.slice(k0);
            const replied = m.some(
              (x) =>
                x.kind === 'assistant' &&
                (x.errorMessage !== undefined ||
                  (x.blocks ?? []).some((b) => (b.text ?? '').length > 0)),
            );
            return replied && !s.messages.some((x) => x.isStreaming) && s.promptInFlight !== true;
          },
          nBefore,
          { timeout: task.capS ? task.capS * 1000 : CAP_MS, polling: 1000 },
        )
        .then(() => true)
        .catch(() => false);
      watching = false;
      await cardWatch;
      if (!ended) {
        await page.click('[data-testid="composer-stop"]', { timeout: 5000 }).catch(() => {});
        await sleep(4000);
      }
      await sleep(2500); // a follow-up (present, a nudge) lands
      const secs = Math.round((Date.now() - t0) / 1000);
      const tail = await page.evaluate((k0) => {
        const s = window.__pi_store().getState();
        const m = s.messages.slice(k0);
        const calls = [];
        for (const x of m) {
          if (x.kind !== 'assistant') continue;
          for (const b of x.blocks ?? []) {
            if (b.type !== 'toolCall') continue;
            calls.push({
              name: b.name,
              command:
                typeof b.arguments?.command === 'string'
                  ? b.arguments.command
                  : JSON.stringify(b.arguments ?? {}),
            });
          }
        }
        const text = m
          .filter((x) => x.kind === 'assistant')
          .flatMap((x) => (x.blocks ?? []).filter((b) => b.type === 'text').map((b) => b.text))
          .join('\n');
        const errors = m
          .filter((x) => x.kind === 'assistant' && x.errorMessage)
          .map((x) => x.errorMessage);
        return { calls, text, errors, workspace: window.__pi_workspace?.() ?? null };
      }, nBefore);
      const verdict = verifyRun(task.verify, tail);
      const runDir = path.join(OUT, 'runs', id);
      mkdirSync(runDir, { recursive: true });
      const session = newestSession(home, t0 - 2000);
      if (session !== null) copyFileSync(session, path.join(runDir, 'session.jsonl'));
      // This run's request bodies: the slice of the instance's tap it appended.
      if (existsSync(bodiesFile)) {
        const all = readFileSync(bodiesFile);
        writeFileSync(path.join(runDir, 'bodies.jsonl'), all.subarray(bodiesFrom));
      }
      for (const f of filesUnder(tail.workspace)) {
        if (f.bytes > 20 << 20) continue;
        const dst = path.join(runDir, 'files', f.rel);
        mkdirSync(path.dirname(dst), { recursive: true });
        copyFileSync(f.abs, dst);
      }
      const record = {
        id,
        task: task.id,
        family: task.family,
        k,
        mode: MODE,
        prompt,
        ended,
        secs,
        cards,
        calls: tail.calls,
        text: tail.text,
        errors: tail.errors,
        workspace: tail.workspace,
        verdict,
      };
      writeFileSync(path.join(runDir, 'record.json'), JSON.stringify(record, null, 2));
      results.push(record);
      log(
        `inst ${n}: ${verdict.pass ? 'PASS' : 'FAIL'} ${id} ${secs}s ${tail.calls.length} calls${verdict.pass ? '' : ` — ${verdict.reasons.join('; ').slice(0, 160)}`}`,
      );
    }
  } catch (e) {
    // The run in flight is lost with the app: say which, so it can be run again (ONLY=…).
    if (current !== null && !existsSync(path.join(OUT, 'runs', current, 'record.json'))) {
      log(
        `inst ${n}: LOST ${current} (the app closed under it; its output is in inst-${n}/app.log)`,
      );
    }
    throw e;
  } finally {
    await finish().catch(() => {});
  }
}

// ── run ────────────────────────────────────────────────────────────────────
const queue = [...jobs];
const results = [];
const workers = [];
for (let n = 0; n < INSTANCES; n++) {
  workers.push(instance(n, queue, results).catch((e) => log(`inst ${n} died: ${e?.message ?? e}`)));
  await sleep(4000); // stagger the launches
}
await Promise.all(workers);
pageServer.close();
pageServer6.close();

const byFamily = {};
for (const r of results) {
  byFamily[r.family] ??= { runs: 0, pass: 0, secs: 0, calls: 0 };
  const f = byFamily[r.family];
  f.runs++;
  f.pass += r.verdict.pass ? 1 : 0;
  f.secs += r.secs;
  f.calls += r.calls.length;
}
const summary = {
  mode: MODE,
  model: MODEL,
  runs: results.length,
  pass: results.filter((r) => r.verdict.pass).length,
  byFamily: Object.fromEntries(
    Object.entries(byFamily).map(([k, v]) => [
      k,
      {
        ...v,
        passRate: +(v.pass / v.runs).toFixed(2),
        meanSecs: Math.round(v.secs / v.runs),
        meanCalls: +(v.calls / v.runs).toFixed(1),
      },
    ]),
  ),
};
writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 2));
log(`done: ${summary.pass}/${summary.runs} pass`);
log(JSON.stringify(summary.byFamily));
process.exit(0);
