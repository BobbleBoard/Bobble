/**
 * WHAT MAIN DOES WHEN A LONG CHAT'S WINDOW COMES BACK.
 *
 * The freeze investigation (deliverables/session-2026-11-25/d57-freezes/report.md,
 * item 4): 18 of 40 logged main stalls began 0.77–1.21 s after the window gained
 * focus and lasted 628–1046 ms. The lead: focus re-primes the chat, and the prime
 * ships the whole resident conversation — screenshots included — through main.
 *
 * The real app with a real model (HEADED: a model run), the b14-l chat (630
 * messages, 59 screenshots) opened as the app opens one. The window leaves and
 * comes back by the renderer's own events (synthetic ones — a real focus would take
 * the screen from the person at the Mac): quick looks away (3 s) before and after a
 * turn (the turn is what publishes the resident conversation), then one real
 * absence (65 s, past prefill-gate's REPRIME_AWAY_MS), which re-primes. Main's stall log, which
 * now names what main was doing (diagnostics/stall-log `workDuring`), and the
 * composer's prime log are read back.
 *
 *   node scripts/with-lock.mjs heavy -- env MODEL=lfm3-omni-2b \
 *     node apps/desktop/tests/e2e/focus-stall-probe.mjs
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'lfm3-omni-2b';
const CHAT =
  process.env.CHAT ?? path.join(REPO_ROOT, 'deliverables', 'recon-runs', 'b14-l', 'session.jsonl');
const OUT = process.env.OUT ?? path.join(tmpdir(), 'focus-stall');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('focus-stall');
const sessions = path.join(home, '.pi', 'agent', 'sessions', '--probe--');
mkdirSync(sessions, { recursive: true });
const file = path.join(sessions, 'long-chat.jsonl');
copyFileSync(CHAT, file);
const STALLS = path.join(home, '.bobble', 'logs', 'stalls.jsonl');

const { app, page, check, finish } = await launchApp('focus-stall', {
  realCache: true,
  // Stalls from 150 ms on (the log's own floor is 400): the bar is no stall over 200 ms.
  env: { HOME: home, PI_BIN: undefined, PI_E2E_HEADED: '1', BOBBLE_STALL_MS: '150' },
  timeout: 120_000,
});

const stallsSince = (at) =>
  (existsSync(STALLS) ? readFileSync(STALLS, 'utf8') : '')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l))
    .filter((s) => s.kind === 'main-stall' && Date.parse(s.t) >= at);

/** The window leaves (blur, then out of view), as switching to another app does. */
const leave = () =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true });
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
/** The window "comes back": the renderer's own events, as a real return delivers them. */
const comeBack = () =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      get: () => 'visible',
      configurable: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });

const report = { model: MODEL, rounds: [] };
try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 60_000,
  });
  // Bind pi the way the app does (instant-reply-film.mjs: local-model repointPiAtRunningServer).
  const bound = await page.evaluate(async (modelId) => {
    await window.piDesktop.invoke('llm:start-server', { modelId });
    await window.piDesktop.invoke('pi:restart', {});
    const status = window.__llm_store().getState().status;
    const provider = status.provider ?? 'llamacpp';
    const models = await window.piDesktop.invoke('pi:get-models', undefined);
    const target = models.models.find((m) => m.provider === provider);
    if (target === undefined) return null;
    await window.piDesktop.invoke('pi:set-model', {
      provider: target.provider,
      modelId: target.id,
    });
    return `${target.provider}/${target.id}`;
  }, MODEL);
  if (bound === null) throw new Error('pi lists no model for the running server');
  await page.waitForFunction(
    (modelId) =>
      window.__llm_store?.().getState().status.serverRunning === true &&
      window.__llm_store().getState().status.model?.id === modelId,
    MODEL,
    { timeout: 300_000, polling: 250 },
  );
  const openedAt = Date.now();
  await page.evaluate((f) => window.__pi_switch_session(f), file);
  await page.waitForFunction(() => window.__pi_store().getState().messages.length > 20, undefined, {
    timeout: 120_000,
  });
  await sleep(8000);

  report.openStalls = stallsSince(openedAt).map((s) => ({ ms: s.ms, work: s.work }));
  console.log(`opening the chat: ${report.openStalls.length} main stalls`);

  /** Away for `awayMs`, then back: the primes it set off and main's stalls after. */
  const round = async (label, awayMs) => {
    await leave();
    await sleep(awayMs);
    const at = Date.now();
    await comeBack();
    await sleep(6000);
    const primes = await page.evaluate(
      (since) => (window.__prefill_log ?? []).filter((x) => (x.at ?? 0) >= since),
      at,
    );
    const stalls = stallsSince(at).map((s) => ({ ms: s.ms, work: s.work, running: s.running }));
    report.rounds.push({ label, awayMs, primes: primes.map((p) => p.what), stalls });
    console.log(
      `${label}: ${primes.filter((p) => p.what === 'prime').length} primes, ${stalls.length} main stalls ${stalls
        .map(
          (s) => `${s.ms} ms [${(s.work ?? []).map((w) => `${w.what} ${w.blockMs}ms`).join(', ')}]`,
        )
        .join('; ')}`,
    );
  };
  for (let i = 1; i <= 2; i++) await round(`before a turn, a quick look away ${i}`, 3000);

  // One short turn: the harness then publishes the resident conversation it sent.
  const sentAt = Date.now();
  await page.evaluate(() => window.__pi_send('Reply with the single word: ok'));
  await page.waitForFunction(
    () => {
      const s = window.__pi_store().getState();
      return !s.agent.isStreaming && !s.promptInFlight && s.messages.at(-1)?.kind === 'assistant';
    },
    undefined,
    { timeout: 600_000, polling: 500 },
  );
  const resident = await page.evaluate(
    () => window.__pi_store().getState().extensionStatus['harness-prefill-history']?.length ?? 0,
  );
  report.turnMs = Date.now() - sentAt;
  report.residentMb = +(resident / 1e6).toFixed(1);
  report.turnStalls = stallsSince(sentAt).map((s) => ({ ms: s.ms, work: s.work }));
  console.log(
    `turn: ${report.turnMs} ms, resident conversation ${report.residentMb} MB, ${report.turnStalls.length} main stalls`,
  );
  await sleep(4000);
  for (let i = 1; i <= 2; i++) await round(`after a turn, a quick look away ${i}`, 3000);
  // A real absence (past REPRIME_AWAY_MS, prefill-gate.ts): this one does re-prime.
  await round('after a turn, away 65 s', 65_000);

  writeFileSync(path.join(OUT, 'focus-stall.json'), JSON.stringify(report, null, 2));
  const worstOf = (rounds) => Math.max(0, ...rounds.flatMap((r) => r.stalls.map((s) => s.ms)));
  const quick = report.rounds.filter((r) => r.awayMs < 60_000);
  const long = report.rounds.filter((r) => r.awayMs >= 60_000);
  check(true, `report written: ${path.join(OUT, 'focus-stall.json')}`);
  check(
    worstOf(quick) < 200,
    `no main stall over 200 ms after a quick look away (worst ${worstOf(quick)} ms)`,
  );
  check(
    worstOf(long) < 200,
    `no main stall over 200 ms after a real absence, which re-primes (worst ${worstOf(long)} ms)`,
  );
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
void app;
await finish();
