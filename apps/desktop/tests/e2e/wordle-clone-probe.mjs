/**
 * "MAKE AN AS CLOSE AS POSSIBLE CLONE OF THE NYTIMES WORDLE GAME", AS THE USER
 * RAN IT (2026-10-19, Nanbeige 4.2 3B): the turn stopped after "Now let me
 * create all the game files" and read as finished; the harness's own nudge
 * stopped two seconds in; later steps took 70–115 s each. This replays it in
 * the real app, hidden, with the user's chat settings (low power included):
 * the prompt, then, while the model works, the follow-up TYPED into the
 * composer at a person's pace and sent, as the user did.
 *
 * It records every tool call and result, every assistant message that ended
 * `aborted`, the agent's working/idle transitions (to catch a turn that reads
 * as finished while it is not), and with PI_DIAG_PROMPTS each request's
 * prompt and cached tokens from the engine itself.
 *
 * `open` and `osascript` are stand-ins on PATH, so nothing reaches the screen.
 *
 *   MODEL=nanbeige4.2-3b MINUTES=20 OUT=… node tests/e2e/wordle-clone-probe.mjs
 */
import { appendFileSync, chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'nanbeige4.2-3b';
const MINUTES = Number(process.env.MINUTES ?? 20);
const PROMPT =
  process.env.PROMPT ??
  'make an as close as possible clone of the nytimes wordle game, start a server and open it in chrome';
const FOLLOWUP =
  process.env.FOLLOWUP ??
  'please use a real disctionary of words and inspect the website to clone it as closely as possible';
/** When to start typing the follow-up: after this many tool results. 0 = never. */
const TYPE_AFTER = Number(process.env.TYPE_AFTER ?? 3);
const POWER = process.env.POWER ?? 'low';
const OUT = process.env.OUT ?? path.join(tmpdir(), 'wordle-clone');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`;
const LOG = path.join(OUT, 'run.log');
writeFileSync(LOG, '');
const log = (...a) => {
  const line = `${stamp()} ${a.join(' ')}`;
  console.log(line);
  appendFileSync(LOG, `${line}\n`);
};

const home = probeHome('wordle-clone');
mkdirSync(path.join(home, '.bobble'), { recursive: true });
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  JSON.stringify({
    userMode: 'power',
    modelSelection: { mode: 'model', modelId: MODEL },
    permissionMode: 'bypass',
    effort: 'medium',
    effortMode: 'auto',
    enginePreference: 'llamacpp',
    mcpMode: 'bash-cli',
    toolInterface: 'bash-cli',
    specialistToolInterface: 'bash-cli',
    workMode: 'work',
    powerMode: POWER,
  }),
);
/* Stand-ins: the model may "open it in chrome" — that must not reach the screen. */
const shims = path.join(home, 'shims');
mkdirSync(shims, { recursive: true });
// OPEN_FOR_REAL=1 (a headed run the user is watching): the model's own `open`
// reaches the desktop, so "open it in chrome" really happens.
const STANDINS = process.env.OPEN_FOR_REAL === '1' ? ['osascript'] : ['open', 'osascript'];
for (const name of STANDINS) {
  const p = path.join(shims, name);
  writeFileSync(p, `#!/bin/sh\necho "$0 $*" >> "${path.join(OUT, 'opened.log')}"\nexit 0\n`);
  chmodSync(p, 0o755);
}

const { app, page, check, finish } = await launchApp('wordle-clone', {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    HF_HOME: path.join(homedir(), '.cache', 'huggingface'),
    PATH: `${shims}:${process.env.PATH}`,
    PI_DIAG_PROMPTS: path.join(OUT, 'prompts.log'),
  },
  waitFor: '[data-testid="composer-input"]',
  timeout: 120_000,
});
const APP_LOG = path.join(OUT, 'app.log');
writeFileSync(APP_LOG, '');
for (const s of [app.process().stderr, app.process().stdout]) {
  s?.on('data', (c) => appendFileSync(APP_LOG, c));
}

page.on('console', (m) => {
  const t = m.text();
  if (/abort|pause|stall|park|guard/i.test(t))
    appendFileSync(LOG, `${stamp()} [console] ${t.slice(0, 300)}\n`);
});
try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 60_000,
  });
  /* Who stops the turn: every model-driving channel the renderer invokes, timed in main. */
  await app.evaluate(({ ipcMain }) => {
    globalThis.__ipcSpy = [];
    for (const [ch, h] of [...ipcMain._invokeHandlers.entries()]) {
      if (!/^pi:(abort|pause|prompt|steer|follow|prefill|resume)/.test(ch)) continue;
      ipcMain._invokeHandlers.set(ch, (e, req) => {
        globalThis.__ipcSpy.push({
          t: Date.now(),
          ch,
          req: JSON.stringify(req ?? null).slice(0, 120),
        });
        return h(e, req);
      });
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  log(`starting ${MODEL} (power ${POWER})…`);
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
  const ctx = await page.evaluate(() => window.__llm_store?.().getState().status?.contextWindow);
  log(`model ready (context window ${ctx}); sending the prompt`);
  await page.fill('[data-testid="composer-input"]', PROMPT);
  await page.keyboard.press('Enter');

  const deadline = Date.now() + MINUTES * 60_000;
  let shownCalls = 0;
  let shownAssist = 0;
  let quietFor = 0;
  let wasBusy = null;
  let typed = false;
  while (Date.now() < deadline) {
    await sleep(1000);
    const s = await page.evaluate(() => {
      const st = window.__pi_store().getState();
      const results = new Map();
      for (const m of st.messages) if (m.kind === 'toolResult') results.set(m.toolCallId, m);
      const calls = [];
      const assists = [];
      for (const m of st.messages) {
        if (m.kind !== 'assistant') continue;
        assists.push({
          streaming: m.isStreaming === true,
          stop: m.stopReason ?? null,
          err: m.errorMessage ?? null,
          text: (m.blocks ?? [])
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('')
            .trim()
            .slice(0, 160),
        });
        for (const b of m.blocks ?? []) {
          if (b.type !== 'toolCall') continue;
          const bare = String(b.id).split(':').pop();
          const r = results.get(b.id) ?? results.get(bare);
          calls.push({
            name: b.name,
            args: JSON.stringify(b.arguments ?? {}).slice(0, 260),
            result: r ? String(r.text).slice(0, 360) : null,
            isError: r?.isError ?? null,
          });
        }
      }
      return {
        calls,
        assists,
        busy: st.agent.isStreaming === true || st.promptInFlight === true,
        users: st.messages
          .filter((m) => m.kind === 'user')
          .map((m) => String(m.text).slice(0, 120)),
      };
    });
    const spied = await app.evaluate(() => globalThis.__ipcSpy.splice(0));
    for (const e of spied) log(`[ipc] ${e.ch} ${e.req}`);
    if (s.busy !== wasBusy) {
      log(`agent ${s.busy ? 'WORKING' : 'IDLE'}`);
      wasBusy = s.busy;
    }
    for (const a of s.assists.slice(shownAssist)) {
      if (a.streaming) break;
      shownAssist++;
      if (a.stop === 'aborted' || a.stop === 'error')
        log(`ASSISTANT ENDED ${a.stop}: ${a.err ?? ''} | said: ${a.text}`);
    }
    for (const c of s.calls.slice(shownCalls)) {
      if (c.result === null) break;
      log(`call ${++shownCalls}: ${c.name} ${c.args}`);
      log(`   → ${c.isError ? '[error] ' : ''}${c.result.replace(/\s+/g, ' ')}`);
    }
    if (!typed && TYPE_AFTER > 0 && shownCalls >= TYPE_AFTER && s.busy) {
      typed = true;
      log('typing the follow-up into the composer while the model works…');
      await page.click('[data-testid="composer-input"]');
      await page.keyboard.type(FOLLOWUP, { delay: 260 });
      await page.keyboard.press('Enter');
      log('follow-up sent');
    }
    if (!s.busy && shownCalls > 0) {
      quietFor += 1000;
      if (quietFor >= 90_000) {
        log('quiet for 90 s — done');
        break;
      }
    } else quietFor = 0;
  }
  writeFileSync(path.join(OUT, 'final.png'), await page.screenshot());
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
