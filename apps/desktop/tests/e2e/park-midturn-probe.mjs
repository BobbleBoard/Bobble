/**
 * A MEMORY-GUARD PARK BETWEEN A TURN'S STEPS MUST NOT END THE TURN.
 *
 * MEASURED 2026-10-09 (the FLIP Fluids test, run 9: the 27B on llama.cpp with
 * Blender open): the guard saw the machine swapping hard and parked the chat
 * model in a gap between two of a live turn's requests — allowed, the machine
 * comes first. But the resume 72 s later answered "no server", the model's
 * next request found nothing, and the turn died twenty minutes in with "The
 * model engine was not running when this was sent."
 *
 * This replays that with a small model, headless:
 *   1. a turn that runs a slow bash step, then a second step;
 *   2. while the slow step runs (no request in flight), the guard is made to
 *      read "swapping hard" through its live seam (PI_GUARDIAN_PROBE_FILE), so
 *      it parks the chat model exactly as in run 9;
 *   3. the slow step ends while the model is parked: the next request waits;
 *   4. the seam is cleared, the machine "calms", the guard resumes the model;
 *   5. the turn must carry on and finish with both outputs, no problem card.
 *
 * And the two things run 9 had on top: the park outlasts a request's plain
 * three-minute wait (HOLD_MS default 200 s — the request must wait on, because
 * the app says the model is parked), and a vision switch is asked for while the
 * model is parked mid-turn (a rendered picture the text-only server could not
 * read) — it must wait for the turn to end and the model to be back, never
 * relaunch the server under the turn.
 *
 *   MODEL (default qwen3.5-4b-mtp)   ENGINE=llamacpp (default) or mlx
 *   HOLD_MS  how long the park is held (default 200000; the slow step is 30 s)
 *   OUT      logs (default $TMPDIR/park-midturn)
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'qwen3.5-4b-mtp';
const ENGINE = process.env.ENGINE ?? 'llamacpp';
const HOLD_MS = Number(process.env.HOLD_MS ?? 200_000);
const OUT = process.env.OUT ?? path.join(tmpdir(), 'park-midturn');
mkdirSync(OUT, { recursive: true });
const SEAM = path.join(OUT, 'guardian-seam.json');
writeFileSync(SEAM, '{}');

const home = probeHome('park-midturn');
writeFileSync(
  path.join(home, '.pi', 'desktop', 'settings.json'),
  JSON.stringify({
    userMode: 'power',
    modelSelection: { mode: 'model', modelId: MODEL },
    ...(ENGINE === 'llamacpp' ? { modelSpec: { [MODEL]: { method: 'mtp' } } } : {}),
  }),
);

const { app, page, check, shot, finish } = await launchApp('park-midturn', {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    HF_HOME: path.join(homedir(), '.cache', 'huggingface'),
    PI_GUARDIAN_PROBE_FILE: SEAM,
  },
  waitFor: '[data-testid="composer-input"]',
  timeout: 120_000,
});
const APP_LOG = path.join(OUT, 'app.log');
writeFileSync(APP_LOG, '');
for (const s of [app.process().stderr, app.process().stdout]) {
  s?.on('data', (c) => appendFileSync(APP_LOG, c));
}
const t0 = Date.now();
const log = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const status = () => page.evaluate(() => window.__llm_store().getState().status);
const turn = () =>
  page.evaluate(() => {
    const p = window.__pi_store().getState();
    const msgs = p.messages;
    const tools = msgs.flatMap((m) =>
      (m.blocks ?? []).filter((b) => b.kind === 'tool' || b.toolCall !== undefined),
    );
    const last = [...msgs].reverse().find((m) => m.kind === 'assistant');
    return {
      streaming: p.agent.isStreaming === true || p.promptInFlight === true,
      text: JSON.stringify(msgs).slice(-20000),
      tools: tools.length,
      lastText: (last?.blocks ?? []).map((b) => b.text ?? '').join(''),
    };
  });

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 60_000,
  });
  // pi's own stderr reaches the window as `_stderr` events, not the app log.
  await page.evaluate(() => {
    window.__probe_stderr = '';
    window.piDesktop.onEvent('pi:event', (e) => {
      if (e?.type === '_stderr' && typeof e.text === 'string') window.__probe_stderr += e.text;
    });
  });
  log(`starting ${MODEL} (${ENGINE})…`);
  await page.evaluate(async (modelId) => {
    await window.piDesktop.invoke('pi:start', {});
    await window.piDesktop.invoke('llm:start-server', { modelId });
  }, MODEL);
  await page.waitForFunction(
    (m) => {
      const s = window.__llm_store?.().getState().status;
      return s?.model?.id === m && s.phase === 'ready' && s.serverRunning === true;
    },
    MODEL,
    { timeout: 600_000 },
  );
  await page.waitForFunction(
    (m) => (window.__pi_store().getState().agent.model?.id ?? '').startsWith(m),
    MODEL,
    { timeout: 120_000 },
  );
  await sleep(6000); // the harness warm-up

  log('1. a turn with a slow step, then a second step');
  await page.click('[data-testid="composer-input"]');
  // One line: a typed newline is Enter, which would send three messages.
  await page.keyboard.type(
    'Use the bash tool to run exactly this command: sleep 30; echo FIRST-DONE. ' +
      'When it has finished, use the bash tool again to run: echo SECOND-DONE. ' +
      'Then reply with the two outputs.',
  );
  await page.keyboard.press('Enter');

  // 2. Wait for the slow step to be running: the log names the sleep command.
  const stepStart = Date.now();
  while (Date.now() - stepStart < 240_000) {
    if (/sleep 30/.test(readFileSync(APP_LOG, 'utf8')) || /sleep 30/.test((await turn()).text))
      break;
    await sleep(500);
  }
  await sleep(2000);
  log('2. the guard reads "swapping hard" — it may park the model now');
  writeFileSync(SEAM, JSON.stringify({ shedFree: 0.99, thrash: true }));
  let parkedAt = null;
  const parkWait = Date.now();
  while (Date.now() - parkWait < 90_000) {
    const s = await status();
    if (s.parked !== undefined) {
      parkedAt = Date.now();
      break;
    }
    await sleep(250);
  }
  check(parkedAt !== null, 'the guard parked the chat model between the steps');
  log(
    `   parked ${parkedAt === null ? 'never' : `after ${((parkedAt - parkWait) / 1000).toFixed(1)}s`}`,
  );
  await shot('01-parked');

  // Run 9's other ingredient: a vision switch asked for while parked mid-turn.
  const startsBefore = (readFileSync(APP_LOG, 'utf8').match(/llm:start-server requested/g) ?? [])
    .length;
  await app.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('pi-desktop:event', { channel: 'llm:vision-wanted', payload: {} });
    }
  });
  log('   a vision switch is asked for while the model is parked');

  // 3. Hold the park past the slow step's end, so the next request meets it.
  await sleep(HOLD_MS);
  log('3. the machine calms — the guard should resume the model');
  writeFileSync(SEAM, '{}');
  let backAt = null;
  const backWait = Date.now();
  while (Date.now() - backWait < 180_000) {
    const s = await status();
    if (s.parked === undefined && s.serverRunning === true && s.phase === 'ready') {
      backAt = Date.now();
      break;
    }
    await sleep(250);
  }
  check(backAt !== null, 'the model came back after the machine calmed');

  // 4. The turn finishes — and no relaunch happened under it.
  const doneWait = Date.now();
  while (Date.now() - doneWait < 300_000) {
    if (!(await turn()).streaming) break;
    await sleep(500);
  }
  const startsDuring =
    (readFileSync(APP_LOG, 'utf8').match(/llm:start-server requested/g) ?? []).length -
    startsBefore;
  check(
    startsDuring === 0,
    `no relaunch while the turn ran or the model was parked (${startsDuring})`,
  );
  const piErr = await page.evaluate(() => window.__probe_stderr ?? '');
  const heard = /the app parked the model/.test(piErr + readFileSync(APP_LOG, 'utf8'));
  check(
    heard || HOLD_MS < 180_000,
    `the waiting request heard that the app had parked the model (${heard})`,
  );
  const t = await turn();
  const problem = await page.$('[data-testid="turn-problem"]');
  await shot('02-after');
  check(problem === null, 'no problem card on the turn');
  check(/SECOND-DONE/.test(t.text), 'the turn went on to its second step after the park');
  log(`   last reply: ${t.lastText.slice(0, 200).replace(/\s+/g, ' ')}`);
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}

const lines = readFileSync(APP_LOG, 'utf8')
  .split('\n')
  .filter((l) =>
    /park chat model|resume chat model|PARK|RESUME|KEEP|start-server|stop-server|relaunch|not answering|server is|vision/i.test(
      l,
    ),
  );
console.log(`\n──────── park mid-turn · ${MODEL} · log ────────\n${lines.slice(-40).join('\n')}`);
console.log(`logs: ${OUT}`);
await finish();
