/**
 * "PLAY TODAY'S WORDLE IN THE BROWSER", ON A REAL MODEL.
 *
 * The user (2026-10-19), with a screenshot of Nanbeige 4.2 3B visiting
 * wordle.today, nytimes.com, example.com and wikipedia.org and every one
 * "timing out": "I do not imagine this is its fault". This runs the same prompt
 * in the real app, hidden, on a throwaway home with the real model library, and
 * records every browser call the model makes with the result it got back, plus
 * the app's own log. So whether the browser tool or the model is at fault is
 * read off the evidence.
 *
 *   MODEL=nanbeige4.2-3b MINUTES=4 OUT=… node tests/e2e/browser-wordle-probe.mjs
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'nanbeige4.2-3b';
const MINUTES = Number(process.env.MINUTES ?? 4);
const PROMPT = process.env.PROMPT ?? "play today's wordle in the browser";
const OUT = process.env.OUT ?? path.join(tmpdir(), 'browser-wordle');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const home = probeHome('browser-wordle');
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  JSON.stringify({ userMode: 'power', modelSelection: { mode: 'model', modelId: MODEL } }),
);

const { app, page, check, finish } = await launchApp('browser-wordle', {
  realCache: true,
  env: { HOME: home, PI_BIN: undefined, HF_HOME: path.join(homedir(), '.cache', 'huggingface') },
  waitFor: '[data-testid="composer-input"]',
  timeout: 120_000,
});
const APP_LOG = path.join(OUT, 'app.log');
writeFileSync(APP_LOG, '');
for (const s of [app.process().stderr, app.process().stdout]) {
  s?.on('data', (c) => appendFileSync(APP_LOG, c));
}

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 60_000,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  log(`starting ${MODEL}…`);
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
  log('model ready; sending the prompt');
  await page.fill('[data-testid="composer-input"]', PROMPT);
  await page.keyboard.press('Enter');

  const deadline = Date.now() + MINUTES * 60_000;
  let shown = 0;
  let quietFor = 0;
  while (Date.now() < deadline) {
    await sleep(3000);
    const calls = await page.evaluate(() => {
      const msgs = window.__pi_store().getState().messages;
      const results = new Map();
      for (const m of msgs) if (m.kind === 'toolResult') results.set(m.toolCallId, m);
      const out = [];
      for (const m of msgs) {
        if (m.kind !== 'assistant') continue;
        for (const b of m.blocks) {
          if (b.type !== 'toolCall') continue;
          const bare = String(b.id).split(':').pop();
          const r = results.get(b.id) ?? results.get(bare);
          out.push({
            name: b.name,
            args: JSON.stringify(b.arguments).slice(0, 240),
            result: r ? String(r.text).slice(0, 400) : null,
            isError: r?.isError ?? null,
          });
        }
      }
      const s = window.__pi_store().getState();
      return { out, streaming: s.agent.isStreaming === true || s.promptInFlight === true };
    });
    for (const c of calls.out.slice(shown)) {
      if (c.result === null) break;
      log(`call ${++shown}: ${c.name} ${c.args}`);
      log(`   → ${c.isError ? '[error] ' : ''}${c.result.replace(/\s+/g, ' ')}`);
    }
    // Between steps (and while a model thinks) the agent can look idle: only 45 quiet seconds end it.
    if (!calls.streaming && shown > 0 && calls.out.every((c) => c.result !== null)) {
      quietFor += 3000;
      if (quietFor >= 45_000) {
        log('turn finished');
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
