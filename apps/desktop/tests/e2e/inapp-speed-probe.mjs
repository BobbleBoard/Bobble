/**
 * SPEED AS THE APP RUNS IT — the real supervisor, engine choice, drafter
 * default and low-power pacing, one model at a time (the user, 2026-10-22:
 * "get spark / nanbeige to at least 30tps low power and as non low power mode
 * as you can"). tools/speed-bench measures the engine on its own; this is the
 * number a person sees.
 *
 * Headless, a throwaway HOME, the real model library (realCache). Sends the
 * bench's three prompts in one chat and reads, after each reply, the app's own
 * tok/s (llm:get-status metrics) and the launch profile (engine · method); the
 * main log says which llama.cpp build the model came up on.
 *
 *   MODEL=nanbeige4.2-3b POWER=low SHOT_DIR=<dir> node tests/e2e/inapp-speed-probe.mjs
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'spark-x2.6-4b';
const POWER = process.env.POWER ?? 'low';
const OUT = process.env.SHOT_DIR ?? path.join('/tmp', 'inapp-speed');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PROMPTS = [
  'Write a Python function that reads a CSV of sales (date, region, amount) and returns the total per region, with a short docstring. Code only.',
  'In two short paragraphs, explain why a laptop gets warm when it runs a language model, for someone who is not technical.',
  'List eight steps to plan a small product launch, one line each, numbered.',
];

const home = probeHome('inapp-speed');
mkdirSync(path.join(home, '.bobble'), { recursive: true });
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify({ userMode: 'power', modelSelection: { mode: 'model', modelId: MODEL }, powerMode: POWER, contextOverrides: { [MODEL]: 32_768 } }, null, 2)}\n`,
);
const { app, page, check, finish } = await launchApp('inapp-speed', {
  realCache: true,
  env: { HOME: home, PI_BIN: undefined },
  timeout: 90_000,
});
const mainLog = path.join(OUT, `main-${MODEL}-${POWER}.log`);
for (const s of [app.process().stderr, app.process().stdout])
  s?.on('data', (c) => appendFileSync(mainLog, c));

const rows = [];
try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 60_000 });
  const status = () => page.evaluate(() => window.piDesktop.invoke('llm:get-status', undefined));
  // Up on the model.
  const t0 = Date.now();
  for (;;) {
    const s = await status();
    if (s.phase === 'ready' && s.model?.id === MODEL) break;
    if (Date.now() - t0 > 240_000)
      throw new Error(`model never ready (phase ${s.phase}, model ${s.model?.id})`);
    await sleep(1000);
  }
  for (const p of PROMPTS) {
    const before = (await status()).metrics?.lastTps ?? null;
    const n = await page.evaluate(() => window.__pi_store().getState().messages.length);
    await page.evaluate((text) => window.__pi_send(text), p);
    const ts = Date.now();
    await page.waitForFunction(
      (k) => {
        const s = window.__pi_store().getState();
        const m = s.messages.slice(k);
        return (
          m.some((x) => x.kind === 'assistant') &&
          !s.messages.some((x) => x.isStreaming) &&
          s.promptInFlight !== true
        );
      },
      n,
      { timeout: 300_000, polling: 500 },
    );
    // The metrics arrive from the server's own timing line, a moment after.
    let s = await status();
    for (let i = 0; i < 12 && (s.metrics?.lastTps ?? null) === before; i++) {
      await sleep(500);
      s = await status();
    }
    console.log(
      `    status: phase ${s.phase} metrics ${JSON.stringify(s.metrics)} baseUrl ${s.baseUrl}`,
    );
    const reply = await page.evaluate((k) => {
      const st = window.__pi_store().getState();
      const a = st.messages.slice(k).filter((x) => x.kind === 'assistant');
      const last = a.at(-1);
      return {
        provider: st.agent?.model?.provider,
        model: st.agent?.model?.id,
        error: last?.errorMessage,
        text: (last?.blocks ?? [])
          .map((b) => b.text ?? b.thinking ?? '')
          .join(' ')
          .slice(0, 120),
      };
    }, n);
    console.log(`    reply: ${JSON.stringify(reply)}`);
    rows.push({
      prompt: p.slice(0, 40),
      error: reply.error ?? null,
      tps: s.metrics?.lastTps ?? null,
      previous: before,
      seconds: Math.round((Date.now() - ts) / 1000),
      profile: s.profile ?? null,
    });
    console.log(
      `  ${(s.metrics?.lastTps ?? 0).toFixed(1).padStart(6)} tok/s  ${s.profile?.engine}·${s.profile?.spec}  ${p.slice(0, 50)}`,
    );
  }
  const log = readFileSync(mainLog, 'utf8');
  const variant = /\[engine\] \S+ → variant "([^"]+)"/.exec(log)?.[1] ?? 'pinned';
  const paces = [...log.matchAll(/pace ([\d.]+) \(fans (\d+) rpm/g)].map((m) => `${m[1]}@${m[2]}`);
  const report = { model: MODEL, power: POWER, variant, paces: paces.slice(-12), rows };
  writeFileSync(path.join(OUT, `speed-${MODEL}-${POWER}.json`), JSON.stringify(report, null, 1));
  console.log(JSON.stringify({ variant, paces: paces.slice(-6) }));
  check(
    rows.every((r) => r.error === null),
    `a reply failed: ${rows.find((r) => r.error !== null)?.error}`,
  );
  check(
    rows.every((r) => r.tps !== null),
    'a reply had no tok/s',
  );
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
