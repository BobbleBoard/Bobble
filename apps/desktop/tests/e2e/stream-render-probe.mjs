/**
 * WHAT A STREAMED TOKEN COSTS IN A REAL LONG CHAT.
 *
 * The freeze investigation (deliverables/session-2026-11-25/d57-freezes/report.md,
 * item 5): every streamed token re-rendered the whole chat — each delta a new
 * messages array, only the chain rows memoised, every past reply re-parsed by
 * react-markdown. Felt in long chats at 64–164 tok/s.
 *
 * A real long chat (the b14-l film run: 70+ minutes, many screenshots) opened the
 * way the app opens one, then a reply streamed into it through mock-pi at about
 * 100 deltas a second. Measured over the stream: main-thread long tasks (count, total,
 * per second) and the frame gaps (rAF), so a before/after says whether streaming
 * stays smooth.
 *
 *   node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/stream-render-probe.mjs
 *   (CHAT=<session.jsonl> to use another chat; SHORT=1 the 2-message control;
 *   STEP_MS=5 for 200 deltas a second; CV=1 the content-visibility experiment)
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { streamedTurn, writeFixture } from './_mock-turns.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const CHAT =
  process.env.CHAT ?? path.join(REPO_ROOT, 'deliverables', 'recon-runs', 'b14-l', 'session.jsonl');
const OUT = process.env.OUT ?? path.join(tmpdir(), 'stream-render');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('stream-render');
const sessions = path.join(home, '.pi', 'agent', 'sessions', '--probe--');
mkdirSync(sessions, { recursive: true });
const file = path.join(sessions, 'long-chat.jsonl');
copyFileSync(CHAT, file);

/* A reply with the shapes a real one has: paragraphs, a list, code, bold. */
const para =
  'The **render pass** walks every layer in order, and the slow part is not the walk but ' +
  'the `measure` call each layer makes against the text engine. ';
const REPLY = [
  `${para.repeat(3)}\n\n`,
  ...Array.from({ length: 8 }, (_, i) => `- step ${i + 1}: ${para}\n`),
  '\n```ts\nfor (const layer of layers) {\n  layer.measure(engine);\n}\n```\n\n',
  para.repeat(6),
].join('');
const DELTAS = 400;
const fixture = writeFixture(
  path.join(tmpdir(), `stream-render-${process.pid}.json`),
  'stream-render',
  /* STEP_MS=5: 200 deltas a second (the report saw 64-164 tok/s). */
  [streamedTurn(REPLY, { chunks: DELTAS, stepMs: Number(process.env.STEP_MS ?? 10) })],
);

const { page, check, finish } = await launchApp('stream-render', {
  fixture,
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  waitFor: '[data-testid="composer-input"]',
});

try {
  await page.waitForFunction(() => typeof window.__pi_switch_session === 'function', undefined, {
    timeout: 20_000,
  });
  const t0 = Date.now();
  await page.evaluate((f) => window.__pi_switch_session(f), file);
  await page.waitForFunction(() => window.__pi_store().getState().messages.length > 20, undefined, {
    timeout: 120_000,
  });
  const opened = Date.now() - t0;
  await sleep(3000);
  const shape = await page.evaluate(() => {
    const ms = window.__pi_store().getState().messages;
    return {
      messages: ms.length,
      assistant: ms.filter((m) => m.kind === 'assistant').length,
      nodes: document.querySelectorAll('*').length,
    };
  });
  console.log(`opened in ${opened} ms`, JSON.stringify(shape));
  /* SHORT=1: the same app, the history cut to its last exchange — the control that says
     whether a token's cost grows with the chat. */
  if (process.env.SHORT === '1') {
    await page.evaluate(() => {
      const st = window.__pi_store().getState();
      st.setMessagesExternal(st.messages.slice(-2));
    });
    await sleep(2000);
  }

  /* CV=1: an experiment — past rows skip style, layout and paint while off screen. */
  if (process.env.CV === '1') {
    const rows = await page.evaluate(() => {
      // The rows are the children of the element holding the most children.
      let best = null;
      for (const el of document.querySelectorAll('[data-testid="chat-scroll"] *')) {
        if (best === null || el.childElementCount > best.childElementCount) best = el;
      }
      best?.setAttribute('data-cv-rows', '');
      return best?.childElementCount ?? 0;
    });
    await page.addStyleTag({
      content:
        '[data-cv-rows] > *:not(:nth-last-child(-n+4)) { content-visibility: auto; contain-intrinsic-size: auto 400px; }',
    });
    await sleep(1500);
    const skipped = await page.evaluate(
      () =>
        [...document.querySelectorAll('[data-cv-rows] > *')].filter(
          (el) => getComputedStyle(el).contentVisibility === 'auto',
        ).length,
    );
    console.log(`content-visibility on ${skipped} of ${rows} rows`);
  }

  /* A CPU profile over the stream: what the renderer spent its time on, by function. */
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  const result = await page.evaluate(async (deltas) => {
    const long = [];
    const obs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) long.push(e.duration);
    });
    obs.observe({ type: 'longtask', buffered: false });
    const gaps = [];
    let last = performance.now();
    let running = true;
    const tick = (t) => {
      gaps.push(t - last);
      last = t;
      if (running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const store = window.__pi_store();
    const before = store.getState().messages.length;
    /* Store updates while the reply streams: each is a React commit of the thread. */
    let updates = 0;
    const unsubscribe = store.subscribe(() => {
      updates += 1;
    });
    const s0 = performance.now();
    void window.__pi_send('Explain the render pass.');
    // Until the reply has ended (or 30 s).
    while (performance.now() - s0 < 30_000) {
      await new Promise((r) => setTimeout(r, 100));
      const st = store.getState();
      const replied = st.messages.length > before + 1 && !st.agent.isStreaming;
      if (replied) break;
    }
    const streamMs = performance.now() - s0;
    unsubscribe();
    running = false;
    obs.disconnect();
    const sorted = gaps.slice(1).sort((a, b) => a - b);
    const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
    const sum = long.reduce((a, b) => a + b, 0);
    return {
      deltas,
      storeUpdates: updates,
      streamMs: Math.round(streamMs),
      longTasks: long.length,
      longMs: Math.round(sum),
      longPerSec: +((long.length / streamMs) * 1000).toFixed(2),
      longestMs: Math.round(Math.max(0, ...long)),
      frames: sorted.length,
      frameP50: +pct(0.5).toFixed(1),
      frameP95: +pct(0.95).toFixed(1),
      frameMax: Math.round(sorted.at(-1) ?? 0),
      framesOver50: sorted.filter((g) => g > 50).length,
    };
  }, DELTAS);
  const { profile } = await cdp.send('Profiler.stop');
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  let idle = 0;
  let total = 0;
  profile.samples.forEach((id, i) => {
    const dt = (profile.timeDeltas[i] ?? 0) / 1000;
    total += dt;
    const f = byId.get(id)?.callFrame;
    const name = f === undefined ? '?' : f.functionName || '(anonymous)';
    if (name === '(idle)' || name === '(program)') {
      idle += name === '(idle)' ? dt : 0;
      if (name === '(idle)') return;
    }
    const key = `${name} ${(f?.url ?? '').split('/').pop()}:${f?.lineNumber ?? ''}`;
    self.set(key, (self.get(key) ?? 0) + dt);
  });
  const top = [...self.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${k}`);
  /* Who called the hottest functions: the parent chains, so a cost that grows with the
     chat can be traced to the component that pays it (CHAINS=0 to skip). */
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const frameName = (id) => {
    const f = byId.get(id)?.callFrame;
    return f === undefined
      ? '?'
      : `${f.functionName || '(anon)'}@${(f.url ?? '').split('/').pop()}:${f.lineNumber}:${f.columnNumber}`;
  };
  const chains = new Map();
  const hot = new Set(top.slice(0, 6).map((t) => t.replace(/^\s*\d+ ms\s+/, '')));
  profile.samples.forEach((id, i) => {
    const f = byId.get(id)?.callFrame;
    const key = `${f?.functionName || '(anonymous)'} ${(f?.url ?? '').split('/').pop()}:${f?.lineNumber ?? ''}`;
    if (!hot.has(key) || key.startsWith('(program)')) return;
    const up = [];
    for (let p = parent.get(id); p !== undefined && up.length < 9; p = parent.get(p)) {
      up.push(frameName(p));
    }
    const chain = `${key}  <-  ${up.join(' <- ')}`;
    chains.set(chain, (chains.get(chain) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
  });
  if (process.env.CHAINS !== '0') {
    const lines = [...chains.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    console.log(
      `callers of the hottest:\n${lines.map(([k, v]) => `${v.toFixed(0).padStart(5)} ms  ${k}`).join('\n')}`,
    );
  }
  result.profileMs = Math.round(total);
  result.busyMs = Math.round(total - idle);
  result.busyPct = +(((total - idle) / Math.max(1, total)) * 100).toFixed(1);
  console.log(JSON.stringify(result, null, 2));
  console.log(`busy ${result.busyMs} of ${result.profileMs} ms; top self time:\n${top.join('\n')}`);
  writeFileSync(
    path.join(OUT, 'stream-render.json'),
    JSON.stringify({ shape, opened, ...result, top }, null, 2),
  );
  check(shape.messages > 20, `the long chat opened (${shape.messages} messages)`);
  check(
    result.longPerSec < 1,
    `streaming stays smooth: ${result.longTasks} long tasks (${result.longMs} ms) over ${result.streamMs} ms, frame p95 ${result.frameP95} ms, worst ${result.frameMax} ms`,
  );
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
