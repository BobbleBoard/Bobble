/**
 * "GETTING READY" — WHERE IT SHOWS, AND WHETHER IT IS TRUE (the user, 2026-10-20):
 *
 *   "the 'getting ready' text seems to appear in multiple places, be unfaithful
 *    at times to what's going on."
 *
 * The REAL pi, harness, provider and renderer; only the model is scripted
 * (_mock-openai), and the harness's prefix warm-up goes to the same mock
 * (BOBBLE_UTILITY_BASE_URL), so a warm-up is a real request with a real
 * start and end the probe can read off the mock's log. The model server's
 * boot is the one thing simulated: the llm store is told `starting` and then
 * `ready`, as main would say it.
 *
 * Every animation frame the page records every VISIBLE piece of text that is a
 * readiness phrase ("Getting ready", "Starting up", "Loading model"), and where
 * it stands (top bar, composer pill, thread ring, chain row, …). Per frame:
 *
 *   - ONE PLACE: never two elements saying a readiness phrase at once;
 *   - TRUTHFUL: "Starting up"/"Loading model" only while the server is
 *     starting; "Getting ready" only while a warm-up request is really in
 *     flight at the server (with a small slack for the status round trip).
 *
 * Moments driven: the app opening (server boot, then the warm-up), a send
 * during the warm-up, ordinary second and third turns, and a new chat on a
 * model whose prompt is already warm.
 *
 *   STAGE=before|after node tests/e2e/chat-oddities-ready-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { startMockOpenAI, writeModelsJson } from './_mock-openai.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const STAGE = process.env.STAGE ?? 'after';
const OUT = path.join(REPO_ROOT, 'deliverables', 'chat-oddities-2026-10-21', STAGE);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODEL = 'mock-4b';
/** How long a warm-up takes at the mock — long enough to send inside one. */
const WARM_MS = 3500;
/** Slack for a status to travel pi → main → renderer → paint. */
const SLACK_MS = 600;

const mock = await startMockOpenAI({
  model: MODEL,
  rules: [
    // The harness warm-up: a one-token call whose user turn is a lone '.'.
    {
      name: 'warm',
      match: { lastUser: /^\.$/ },
      reply: { content: '.', latencyMs: WARM_MS },
    },
    {
      name: 'reply',
      match: { lastUser: /READY-/ },
      reply: { reasoning: 'Thinking it over briefly.', content: 'Here you are.', latencyMs: 900 },
    },
  ],
  defaultReply: { content: 'OK.' },
});

const home = probeHome('chat-oddities-ready');
writeModelsJson(home, { provider: 'mock', baseUrl: mock.baseUrl, model: MODEL, name: 'Mock 4B' });

const { page, check, finish } = await launchApp('chat-oddities-ready', {
  env: {
    HOME: home,
    PI_BIN: undefined,
    PI_E2E_NO_SERVER: '1',
    BOBBLE_UTILITY_BASE_URL: mock.baseUrl,
    BOBBLE_UTILITY_MODEL: MODEL,
  },
  timeout: 60_000,
});
await page.setViewportSize({ width: 1200, height: 820 });

const summary = { stage: STAGE };
const marks = [];
const mark = (label) => marks.push({ t: Date.now(), label });

/** Tell the renderer what main would: the local server's phase. */
const setPhase = (phase) =>
  page.evaluate(
    ({ phase, model }) => {
      window
        .__llm_store()
        .getState()
        .applyStatus({
          phase,
          serverRunning: phase === 'ready',
          baseUrl: phase === 'ready' ? 'http://127.0.0.1:8080' : null,
          model:
            phase === 'ready'
              ? { id: model, displayName: 'Mock 4B', quant: 'Q4', contextWindow: 32768 }
              : null,
          metrics: null,
          downloadedModelIds: [model],
        });
    },
    { phase, model: MODEL },
  );

const send = async (text) => {
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
};
const turnOver = () =>
  page.waitForFunction(
    () => {
      const s = window.__pi_store().getState();
      return (
        !s.agent.isStreaming &&
        !s.promptInFlight &&
        !s.messages.some((m) => m.isStreaming) &&
        (s.queuedSends ?? []).length === 0
      );
    },
    undefined,
    { timeout: 60_000 },
  );

const startSampler = () =>
  page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__ready = { samples: [], stop: false };
    const PHRASE = /getting ready|starting up|loading model|still loading/i;
    const where = (el) => {
      if (el.closest('[data-testid="topbar-status"]')) return 'topbar';
      if (el.closest('[data-testid="composer-pill"]')) return 'pill';
      if (el.closest('[data-testid="thread-processing"]')) return 'thread-ring';
      if (el.closest('.pd-chain-step--prefill')) return 'chain-row';
      if (el.closest('[data-testid="queued-message"]')) return 'queued';
      return `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`;
    };
    /* Visible to a person: laid out, not transparent, not inside a folded
       (zero-height, overflow-clipped) ancestor. */
    const visible = (el) => {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      for (let a = el; a !== null && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (Number(cs.opacity) < 0.05) return false;
        if (cs.overflow !== 'visible' && a.getBoundingClientRect().height < 1) return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const tick = () => {
      if (w.__ready.stop) return;
      const seen = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
        const text = n.textContent ?? '';
        if (!PHRASE.test(text)) continue;
        const el = n.parentElement;
        if (el === null || el.closest('[aria-hidden="true"]') || !visible(el)) continue;
        seen.push({ where: where(el), text: text.trim().slice(0, 80) });
      }
      const s = w.__pi_store().getState();
      w.__ready.samples.push({
        t: Date.now(),
        seen,
        phase: w.__llm_store().getState().status.phase,
        warm: s.extensionStatus['harness-prefix-warm'] ?? null,
        live: s.agent.isStreaming || s.promptInFlight,
        sessionId: s.session?.id ?? null,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await startSampler();
  // ── the app opening: the server boots, then the harness warms the prompt ──
  mark('boot');
  await setPhase('starting');
  const started = await page.evaluate(() => window.piDesktop.invoke('pi:start', {}));
  check(started.pid > 0, `pi did not start: ${JSON.stringify(started)}`);
  const set = await page.evaluate(
    (m) => window.piDesktop.invoke('pi:set-model', { provider: 'mock', modelId: m }),
    MODEL,
  );
  check(set.success === true, `pi:set-model failed: ${JSON.stringify(set)}`);
  await page.waitForFunction((m) => window.__pi_store().getState().agent.model?.id === m, MODEL, {
    timeout: 20_000,
  });
  // Main publishes its own (idle) status once pi is up; say `starting` after it.
  await setPhase('starting');
  await sleep(2500);
  await page.screenshot({ path: path.join(OUT, 'ready-1-starting.png') });
  mark('server-ready');
  await setPhase('ready');
  // ── a send while the warm-up is still reading the prompt ──
  await page
    .waitForFunction(
      () => window.__pi_store().getState().extensionStatus['harness-prefix-warm'] === 'warming',
      undefined,
      { timeout: 10_000 },
    )
    .catch(() => undefined);
  await page.waitForFunction(() => true);
  const warmSeen = mock.log.some((e) => e.rule === 'warm');
  summary.warmStartedBeforeSend = warmSeen;
  await sleep(1200);
  mark('send-1');
  await send('READY-1: say hello.');
  await sleep(500);
  await page.screenshot({ path: path.join(OUT, 'ready-2-send-during-warm.png') });
  await turnOver();
  await sleep(800);
  // ── ordinary turns on a warm model ──
  mark('send-2');
  await send('READY-2: and again.');
  await sleep(450);
  await page.screenshot({ path: path.join(OUT, 'ready-3-second-turn.png') });
  await turnOver();
  await sleep(800);
  mark('send-3');
  await send('READY-3: once more.');
  await turnOver();
  await sleep(800);
  // ── a new chat, same model, same folder: its prompt is already resident ──
  mark('new-chat');
  await page.click('[data-testid="new-chat"]');
  await sleep(700);
  await page.screenshot({ path: path.join(OUT, 'ready-4-new-chat.png') });
  await sleep(4500);
  mark('send-4');
  await send('READY-4: hello from a new chat.');
  await sleep(450);
  await page.screenshot({ path: path.join(OUT, 'ready-5-new-chat-send.png') });
  await turnOver();
  await sleep(1500);
  mark('end');
  const rec = await page.evaluate(() => {
    window.__ready.stop = true;
    return window.__ready;
  });

  // The warm-ups the server actually ran: [start, end].
  const warms = mock.log
    .filter((e) => e.rule === 'warm')
    .map((e) => ({ from: e.at, to: e.at + (e.durationMs ?? WARM_MS) }));
  const t0 = marks[0].t;
  summary.marks = marks.map((m) => ({ label: m.label, t: m.t - t0 }));
  summary.warmUps = warms.map((w) => ({ from: w.from - t0, to: w.to - t0 }));
  summary.frames = rec.samples.length;
  summary.spanMs = (rec.samples.at(-1)?.t ?? t0) - (rec.samples[0]?.t ?? t0);
  const warmAt = (t) => warms.some((w) => t >= w.from - SLACK_MS && t <= w.to + SLACK_MS);
  const phaseWas = (t, phase) =>
    rec.samples.some((s) => s.phase === phase && Math.abs(s.t - t) <= SLACK_MS);

  // ONE PLACE
  const many = rec.samples.filter((s) => s.seen.length > 1);
  summary.manyPlacesFrames = many.length;
  summary.manyPlacesExamples = [
    ...new Set(many.map((s) => s.seen.map((x) => `${x.where}: ${x.text}`).join(' | '))),
  ].slice(0, 6);
  check(
    many.length === 0,
    `a readiness phrase showed in two places at once in ${many.length} frame(s)`,
  );

  // TRUTHFUL
  const untrue = [];
  for (const s of rec.samples) {
    for (const x of s.seen) {
      const ok = /getting ready/i.test(x.text)
        ? warmAt(s.t)
        : /starting up|loading model|still loading/i.test(x.text)
          ? phaseWas(s.t, 'starting')
          : true;
      if (!ok)
        untrue.push({ t: s.t - t0, where: x.where, text: x.text, phase: s.phase, warm: s.warm });
    }
  }
  summary.untrueFrames = untrue.length;
  summary.untrueExamples = [];
  for (const u of untrue) {
    const key = `${u.where}: ${u.text.replace(/[\d:.]+s?/g, '#')}`;
    if (!summary.untrueExamples.some((e) => e.key === key))
      summary.untrueExamples.push({ key, ...u });
  }
  summary.untrueExamples = summary.untrueExamples.slice(0, 10);
  check(untrue.length === 0, `a readiness phrase was untrue in ${untrue.length} frame(s)`);

  // PRECONDITION: the probe really did see the waits it is judging.
  const shownAtAll = rec.samples.filter((s) => s.seen.length > 0).length;
  summary.framesWithAPhrase = shownAtAll;
  check(warms.length > 0, 'no warm-up ever reached the server — the probe judged nothing');
  check(
    rec.samples.some((s) => s.phase === 'starting' && s.seen.length > 0),
    'nothing said the server was starting while it was',
  );
  check(
    rec.samples.some((s) => warmAt(s.t) && s.seen.some((x) => /getting ready/i.test(x.text))),
    'nothing said "Getting ready" during a real warm-up',
  );
  // The timeline, compressed: one line per change of what is on screen.
  const timeline = [];
  let prev = '';
  for (const s of rec.samples) {
    const k = JSON.stringify([
      s.seen.map((x) => `${x.where}: ${x.text.replace(/·.*$/, '').trim()}`),
      s.phase,
      s.warm,
    ]);
    if (k !== prev)
      timeline.push({ t: s.t - t0, seen: s.seen, phase: s.phase, warm: s.warm, live: s.live });
    prev = k;
  }
  summary.timeline = timeline;
  writeFileSync(path.join(OUT, 'ready-samples.json'), JSON.stringify(rec));
} catch (e) {
  check(false, `probe threw: ${e instanceof Error ? e.stack : String(e)}`);
  await page.screenshot({ path: path.join(OUT, 'ready-failure.png') }).catch(() => undefined);
} finally {
  writeFileSync(path.join(OUT, 'ready-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  await mock.close();
}
console.log(JSON.stringify({ ...summary, timeline: summary.timeline?.length }, null, 2));
await finish();
