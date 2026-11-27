/**
 * BACKGROUND JOBS, LIVE (D43): a real model, a real pi, the real harness.
 *
 * The user (2026-11-27): "when commands hang or timeout now, make it into a
 * background command, add a dedicated button and let the model keep going and
 * manage it (stop or give input) however it wants." background-tasks-look.mjs
 * checks the panel with made-up rows and no model; this checks it end to end. A
 * MODEL RUN, so HEADED (the standing rule). Three turns in one chat:
 *
 *   1. button — a command that keeps printing. "Run in background" shows on the
 *      live line, the probe presses it, the call comes back as a job, the panel
 *      shows it running, and the panel's Stop ends it.
 *   2. prompt — a command waiting at "What is your name? ". It is handed back as a
 *      job that needs an answer, and the model gives it (`job input`).
 *   3. server — `python3 -m http.server`. It is handed back once it is serving,
 *      the panel says "Server on port 8765", and the model fetches from it.
 *
 *   VITE_DEV_SERVER_URL=http://127.0.0.1:5287 node scripts/with-lock.mjs probe -- \
 *     node apps/desktop/tests/e2e/background-jobs-live.mjs
 *
 * MODEL (default spark-x2.6-4b, Q8_0 on llama.cpp) · OUT (shots + report).
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'spark-x2.6-4b';
const OUT =
  process.env.OUT ??
  path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd43-background-tasks', 'live');
mkdirSync(OUT, { recursive: true });
const TURN_CAP_MS = Number(process.env.TURN_CAP_S ?? 300) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${a.join(' ')}`;
  console.log(line);
  appendFileSync(path.join(OUT, 'run.log'), `${line}\n`);
};

const home = probeHome('bg-jobs-live');
mkdirSync(path.join(home, '.bobble'), { recursive: true });
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify(
    {
      userMode: 'power',
      modelSelection: { mode: 'model', modelId: MODEL },
      contextOverrides: { [MODEL]: 32_768 },
      // No reviewer gate: its decision model is a second server beside the chat's.
      permissionMode: 'bypass',
    },
    null,
    2,
  )}\n`,
);

const { app, page, check, finish } = await launchApp('bg-jobs-live', {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    // A model run is watched (the standing rule): on screen, never taking focus.
    PI_E2E_HEADED: '1',
    HF_HOME: path.join(homedir(), '.cache', 'huggingface'),
  },
  timeout: 120_000,
});
for (const stream of [app.process().stderr, app.process().stdout]) {
  stream?.on('data', (chunk) => appendFileSync(path.join(OUT, 'main.log'), chunk));
}
const cdp = await page.context().newCDPSession(page);
const png = async (name, clip) => {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(clip !== undefined ? { clip: { ...clip, scale: 1 } } : {}),
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};
const box = (sel) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, sel);
const crop = async (name, sel, pad = 8) => {
  const b = await box(sel);
  if (b === null || b.width < 2) return png(name);
  return png(name, {
    x: Math.max(0, b.x - pad),
    y: Math.max(0, b.y - pad),
    width: b.width + pad * 2,
    height: b.height + pad * 2,
  });
};

const jobs = () =>
  page.evaluate(() => {
    const raw = window.__pi_store().getState().extensionStatus?.['harness-jobs'];
    if (typeof raw !== 'string') return [];
    try {
      return JSON.parse(raw).jobs ?? [];
    } catch {
      return [];
    }
  });
const openPanel = async () => {
  const shown = await page.evaluate(() => {
    const el = document.querySelector('.pd-canvas-tabs');
    return el !== null && el.getBoundingClientRect().width > 50;
  });
  if (!shown) {
    await page.evaluate(() => document.querySelector('[data-testid="canvas-toggle"]')?.click());
    await sleep(900);
  }
  await page.evaluate(() => {
    const c = window.__pi_canvas?.();
    const tab = c?.getState().tabs.find((t) => t.key === 'pi:subagents');
    if (tab !== undefined) c.focusTab(tab.id);
  });
  await sleep(500);
};
const rowText = (id) =>
  page.evaluate(
    (i) => document.querySelector(`[data-testid="bg-task-job:${i}"]`)?.textContent ?? null,
    id,
  );

/** The turn has replied and nothing streams or is in flight. */
const turnDone = (k) => {
  const s = window.__pi_store().getState();
  const m = s.messages.slice(k);
  const replied = m.some(
    (x) =>
      x.kind === 'assistant' &&
      (x.errorMessage !== undefined || (x.blocks ?? []).some((b) => (b.text ?? '').length > 0)),
  );
  return (
    replied &&
    !s.messages.some((x) => x.isStreaming) &&
    s.promptInFlight !== true &&
    s.agent?.isStreaming !== true
  );
};
const turnOf = (k) =>
  page.evaluate((from) => {
    const m = window.__pi_store().getState().messages.slice(from);
    const results = new Map();
    for (const x of m) if (x.kind === 'toolResult') results.set(x.toolCallId, x);
    const calls = [];
    for (const x of m) {
      if (x.kind !== 'assistant') continue;
      for (const b of x.blocks ?? []) {
        if (b.type !== 'toolCall') continue;
        const r = results.get(b.id);
        calls.push({
          name: b.name,
          command:
            typeof b.arguments?.command === 'string'
              ? b.arguments.command
              : JSON.stringify(b.arguments ?? {}),
          result: String(r?.text ?? '').slice(0, 600),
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
    return { calls, text, errors };
  }, k);

async function send(prompt) {
  const n = await page.evaluate(() => window.__pi_store().getState().messages.length);
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type(prompt);
  await page.keyboard.press('Enter');
  const sent = await page
    .waitForFunction(
      (k) =>
        window
          .__pi_store()
          .getState()
          .messages.slice(k)
          .some((x) => x.kind === 'user'),
      n,
      { timeout: 30_000, polling: 500 },
    )
    .then(() => true)
    .catch(() => false);
  if (!sent) await page.click('[data-testid="composer-send"]', { timeout: 5000 }).catch(() => {});
  return n;
}
const waitTurn = (n) =>
  page
    .waitForFunction(turnDone, n, { timeout: TURN_CAP_MS, polling: 1000 })
    .then(() => true)
    .catch(() => false);

const report = [];
const note = (line) => {
  report.push(line);
  log(line);
};

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 90_000,
  });
  await page.evaluate(() => window.piDesktop.invoke('pi:start', {}));
  await sleep(3000);
  log(`starting ${MODEL}…`);
  await page.waitForFunction(
    (m) =>
      window.__llm_store?.().getState().status.model?.id === m &&
      window.__llm_store().getState().status.phase === 'ready',
    MODEL,
    { timeout: 300_000 },
  );
  await page.waitForFunction(
    (m) => (window.__pi_store().getState().agent.model?.id ?? '').startsWith(m),
    MODEL,
    { timeout: 120_000 },
  );
  await sleep(4000);
  log(`model ${MODEL} up`);
  await page.click('[data-testid="new-chat"]').catch(() => {});
  await sleep(1500);

  // ── 1. The button ────────────────────────────────────────────────────────
  {
    const n = await send(
      'Run exactly this shell command and tell me the last line it printed: ' +
        'for i in $(seq 1 120); do echo tick $i; sleep 1; done',
    );
    log('1 sent; waiting for "Run in background"');
    const button = await page
      .waitForFunction(
        () => {
          const el = document.querySelector('[data-testid^="run-in-background-"]');
          return el !== null && el.checkVisibility() ? el.getAttribute('data-testid') : null;
        },
        undefined,
        { timeout: 120_000, polling: 300 },
      )
      .then((h) => h.jsonValue())
      .catch(() => null);
    check(button !== null, '1: "Run in background" never showed on a running command');
    if (button !== null) {
      await sleep(1200);
      await png('1-button');
      await crop('1-button-line', '.pd-chain-head', 40);
      await page.click(`[data-testid="${button}"]`);
      log('1 pressed Run in background');
      const moved = await page
        .waitForFunction(
          () => {
            const m = /Moved to the background · job (\d+)/.exec(document.body.innerText);
            return m === null ? null : Number(m[1]);
          },
          undefined,
          { timeout: 30_000, polling: 300 },
        )
        .then((h) => h.jsonValue())
        .catch(() => null);
      check(moved !== null, '1: the call never came back as "Moved to the background · job N"');
      const j = (await jobs()).find((x) => x.reason === 'person');
      check(
        j?.state === 'running',
        `1: no running job handed back by the person (${JSON.stringify(j)})`,
      );
      await openPanel();
      await sleep(1500);
      await png('2-panel-running');
      await crop('2-panel-running-crop', '.pd-canvas-tabs', 0);
      const before = j === undefined ? null : await rowText(j.id);
      check(before !== null, '1: the panel has no row for the job');
      note(`1: button → job ${j?.id} (${j?.command}); row: ${before}`);
      // The model keeps going meanwhile; give it a moment to act on the job.
      await sleep(8000);
      await png('3-model-after-handback');
      if (j !== undefined) {
        await page.click(`[data-testid="bg-task-stop-job:${j.id}"]`).catch(() => {});
        const stopped = await page
          .waitForFunction(
            (id) =>
              (document.querySelector(`[data-testid="bg-task-job:${id}"]`)?.textContent ?? '')
                .toLowerCase()
                .includes('stopped'),
            j.id,
            { timeout: 15_000, polling: 300 },
          )
          .then(() => true)
          .catch(() => false);
        check(stopped, '1: the panel Stop did not stop the job');
        await crop('4-panel-stopped', '.pd-canvas-tabs', 0);
        note(`1: after Stop: ${await rowText(j.id)}`);
      }
    }
    const done = await waitTurn(n);
    const t = await turnOf(n);
    check(done, '1: the turn did not end');
    note(
      `1: turn ended=${done}; calls: ${t.calls.map((c) => `${c.name}: ${c.command}`).join(' | ')}`,
    );
    note(`1: reply: ${t.text.slice(0, 400).replace(/\n/g, ' ')}`);
    await png('5-turn1-end');
  }

  // ── 2. A command waiting at a prompt ────────────────────────────────────
  {
    const n = await send(
      'Run exactly this shell command, and when it asks for a name answer Robin: ' +
        `printf 'What is your name? '; read n; echo "Hello, $n"`,
    );
    log('2 sent; waiting for a job at a prompt');
    let shotWaiting = false;
    const t0 = Date.now();
    let sawPrompt = null;
    while (Date.now() - t0 < TURN_CAP_MS) {
      const js = await jobs();
      const p = js.find((x) => x.reason === 'prompt' || x.reason === 'idle');
      if (p !== undefined && sawPrompt === null) sawPrompt = p;
      if (p !== undefined && p.state === 'running' && !shotWaiting) {
        await openPanel();
        await sleep(700);
        await crop('6-panel-needs-you', '.pd-canvas-tabs', 0);
        shotWaiting = true;
      }
      if (await page.evaluate(turnDone, n)) break;
      await sleep(700);
    }
    const t = await turnOf(n);
    const js = await jobs();
    check(sawPrompt !== null, '2: the command at a prompt was never handed back as a job');
    const answered = t.calls.some(
      (c) => /\bjob[ _]input\b/.test(c.command) || c.name === 'job_input',
    );
    const hello =
      t.calls.some((c) => c.result.includes('Hello, Robin')) || t.text.includes('Hello, Robin');
    note(
      `2: handed back: ${sawPrompt === null ? 'no' : `job ${sawPrompt.id} reason ${sawPrompt.reason}`}`,
    );
    note(`2: model used job input: ${answered}; "Hello, Robin" seen: ${hello}`);
    note(`2: calls: ${t.calls.map((c) => `${c.name}: ${c.command}`).join(' | ')}`);
    note(`2: reply: ${t.text.slice(0, 400).replace(/\n/g, ' ')}`);
    note(`2: jobs now: ${js.map((x) => `${x.id}:${x.state}:${x.reason ?? ''}`).join(' ')}`);
    check(answered, '2: the model did not answer the prompt with job input');
    await openPanel();
    await crop('7-panel-after-prompt', '.pd-canvas-tabs', 0);
  }

  // ── 3. A server ─────────────────────────────────────────────────────────
  {
    const n = await send(
      'Start a web server in this folder with exactly `python3 -m http.server 8765`, then ' +
        'fetch http://127.0.0.1:8765/ with curl and tell me the first line it returns.',
    );
    log('3 sent');
    const done = await waitTurn(n);
    const t = await turnOf(n);
    const js = await jobs();
    const server = js.find((x) => x.port === 8765 || /http\.server/.test(x.command));
    check(done, '3: the turn did not end');
    check(server?.state === 'running', `3: no running server job (${JSON.stringify(server)})`);
    await openPanel();
    await sleep(800);
    await crop('8-panel-server', '.pd-canvas-tabs', 0);
    const row = server === undefined ? null : await rowText(server.id);
    check(row?.includes('8765') === true, `3: the server row does not name its port (${row})`);
    note(`3: server job ${server?.id} reason ${server?.reason} port ${server?.port}; row: ${row}`);
    note(`3: calls: ${t.calls.map((c) => `${c.name}: ${c.command}`).join(' | ')}`);
    note(`3: reply: ${t.text.slice(0, 400).replace(/\n/g, ' ')}`);
    await png('9-end');
    if (server !== undefined) {
      await page.click(`[data-testid="bg-task-stop-job:${server.id}"]`).catch(() => {});
      await sleep(4000);
      await crop('10-panel-final', '.pd-canvas-tabs', 0);
      note(`3: after Stop: ${await rowText(server.id)}`);
    }
  }
} catch (err) {
  check(false, `probe error: ${err?.stack ?? err}`);
  await png('error').catch(() => {});
} finally {
  writeFileSync(path.join(OUT, 'report.txt'), `${report.join('\n')}\n`);
  await finish();
}
