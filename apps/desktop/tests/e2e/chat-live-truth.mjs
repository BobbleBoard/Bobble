/**
 * A REAL TURN, WATCHED: what the working row says, what its clock reads, what
 * the reply's speed claims, whether scrolling down is ever pushed back, and
 * whether vision reads as on for a model that has none.
 *
 * The user, 2026-10-25: "there's still issues with: flashing 'worked' as if
 * finished, timer unreliable, tok/s unreliable … vision shows as on for a model
 * without vision, and likely most important, scrolling down gets pushed back up
 * with some jitter as well at times, it's not smooth and clean."
 *
 * One chat turn on the real model (on screen, never taking focus — the rule
 * for model runs) over a folder of three text files, asked to read them, write
 * and run a script, and then explain at length — tool steps, then a long reply.
 *
 *  - Every 50 ms: each chain's head text, clock and Done row, the agent's
 *    streaming flags. A chain that reads past tense ("Worked…", "Ran…") or shows
 *    Done and then goes back to working is a flash; a clock that goes backwards,
 *    or reads far from the time since the send, is unreliable.
 *  - While the long reply streams: wheel up, then wheel back down to the foot,
 *    every frame recorded. A frame where the view moves UP while the last input
 *    was DOWN is a pushback.
 *  - After the turn: each reply's tok/s against llama-server's own decode
 *    timings for the turn's requests (main.log).
 *  - The overview's Vision switch under a model with no vision.
 *
 *   TAG=before|after MODEL=spark-x2.6-4b node tests/e2e/chat-live-truth.mjs
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const MODEL = process.env.MODEL ?? 'spark-x2.6-4b';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'chat-live-2026-10-25'),
  TAG,
);
mkdirSync(path.join(OUT, 'frames'), { recursive: true });
const TASK =
  'Read the three files in this folder (alpha.txt, beta.txt, gamma.txt). Then write a short ' +
  'Python script count.py that prints how many words each file has, and run it. Finally, ' +
  'explain in detail, in at least 700 words, what each file says and how they differ.';

const home = probeHome('chat-live-truth');
const PROJECT = path.join(home, 'Desktop', 'three-files');
mkdirSync(PROJECT, { recursive: true });
const para = (topic, n) =>
  Array.from(
    { length: n },
    (_, i) =>
      `${topic} line ${i + 1}: the ${topic.toLowerCase()} notes record a small observation about the garden, the weather and the time it took.`,
  ).join('\n');
writeFileSync(path.join(PROJECT, 'alpha.txt'), para('Alpha', 6));
writeFileSync(path.join(PROJECT, 'beta.txt'), para('Beta', 9));
writeFileSync(path.join(PROJECT, 'gamma.txt'), para('Gamma', 4));
mkdirSync(path.join(home, '.bobble'), { recursive: true });
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify(
    {
      userMode: 'power',
      modelSelection: { mode: 'model', modelId: MODEL },
      // Below Max there is no corporation: this is the ordinary chat.
      effort: 'medium',
      effortMode: 'level',
      // Full speed: the run measures the chat, not the low-power pacing.
      powerMode: 'full',
      onboardingComplete: true,
      theme: { flavor: 'bobble', mode: 'light' },
    },
    null,
    2,
  )}\n`,
);

const t0 = Date.now();
const log = (...a) => {
  const line = `[${Math.round((Date.now() - t0) / 1000)}s] ${a.join(' ')}`;
  console.log(line);
  appendFileSync(path.join(OUT, 'run.log'), `${line}\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mainLog = path.join(OUT, 'main.log');
writeFileSync(mainLog, '');

const { app, page, check, finish } = await launchApp('chat-live-truth', {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    PI_E2E_HEADED: '1',
    HF_HOME: path.join(homedir(), '.cache', 'huggingface'),
  },
  timeout: 120_000,
});
for (const s of [app.process().stderr, app.process().stdout]) {
  s?.on('data', (c) => appendFileSync(mainLog, c));
}

const PAST =
  /^(Worked|Ran |Thought|Read |Edited|Wrote|Listed|Searched|Presented|Messaged|Used |Made |Drew|Rendered|Generated|Created|Opened)/;
const PRESENT =
  /^(Working|Running|Thinking|Reading|Writing|Editing|Listing|Searching|Presenting|Messaging|Using|Making|Drawing|Rendering|Generating|Creating|Opening|Processing)/;

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 90_000 });
  await page.evaluate(() => window.piDesktop.invoke('pi:start', {}));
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
  await page.evaluate(async (dir) => window.__pi_project?.().getState().selectPath(dir), PROJECT);
  await sleep(2500);
  log('model up');

  // ── vision under a model with none ─────────────────────────────────────
  const visionStatus = await page.evaluate(() => {
    const st = window.__llm_store().getState().status;
    return { visionReady: st.visionReady ?? null, blindReason: st.blindReason ?? null };
  });
  await page.click('[data-testid="overview-toggle"]').catch(() => undefined);
  await sleep(1200);
  const vision = await page.evaluate(() => {
    const sw = document.querySelector('[data-testid="overview-vision-switch"]');
    const row = document.querySelector('[data-testid="overview-vision"]');
    return {
      checked: sw?.getAttribute('aria-checked') ?? sw?.getAttribute('data-state') ?? null,
      disabled: sw?.hasAttribute('disabled') ?? null,
      text: row?.textContent ?? null,
    };
  });
  log(`vision: status ${JSON.stringify(visionStatus)} switch ${JSON.stringify(vision)}`);
  const vrow = await page.$('[data-testid="overview-vision"]');
  await vrow?.screenshot({ path: path.join(OUT, 'vision-row.png') }).catch(() => undefined);
  await page.click('[data-testid="overview-toggle"]').catch(() => undefined);
  await sleep(800);

  // ── the sampler ────────────────────────────────────────────────────────
  await page.evaluate(() => {
    window.__truth = { samples: [], frames: [], lastWheel: null };
    let last = '';
    window.__truthTimer = setInterval(() => {
      const pi = window.__pi_store().getState();
      const chains = [...document.querySelectorAll('[data-testid="chat-scroll"] .pd-chain')].map(
        (c) => ({
          head: c.querySelector('.pd-chain-summary-text')?.textContent ?? '',
          clock: c.querySelector('.pd-chain-summary-clock')?.textContent ?? '',
          done: c.querySelector('.pd-chain-done') !== null,
        }),
      );
      const speeds = [...document.querySelectorAll('[data-testid="msg-speed"]')].map(
        (e) => e.textContent,
      );
      const rec = {
        streaming: pi.agent.isStreaming,
        inFlight: pi.promptInFlight,
        chains,
        speeds,
      };
      const key = JSON.stringify(rec);
      if (key !== last) {
        last = key;
        window.__truth.samples.push({ t: Date.now(), ...rec });
      }
    }, 50);
    const scroller = () =>
      document.querySelector('[data-testid="chat-scroll"]') ??
      document.querySelector('.pd-thread-scroll') ??
      [...document.querySelectorAll('*')].find(
        (e) =>
          e.scrollHeight > e.clientHeight + 40 &&
          getComputedStyle(e).overflowY === 'auto' &&
          e.querySelector('.pd-chain, .pd-msg'),
      );
    window.__truthScroller = scroller;
    window.addEventListener(
      'wheel',
      (e) => {
        window.__truth.lastWheel = { t: performance.now(), dir: Math.sign(e.deltaY) };
      },
      { capture: true, passive: true },
    );
  });

  /* A FIRST TURN THAT FILLS THE THREAD, so the turn under test has a real
     chat's worth of room to scroll in. Not measured. */
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.insertText(
    'Write me a calm 350-word story about a small garden through one year. No tools, just the story.',
  );
  await page.keyboard.press('Enter');
  log('warm-up turn sent');
  await page.waitForFunction(() => window.__pi_store().getState().agent.isStreaming, null, {
    timeout: 60_000,
  });
  const warmDone = await page
    .waitForFunction(
      () => {
        const pi = window.__pi_store().getState();
        return !pi.agent.isStreaming && !pi.promptInFlight;
      },
      null,
      { timeout: 240_000, polling: 500 },
    )
    .then(() => true)
    .catch(() => false);
  if (!warmDone) {
    // A warm-up still going after four minutes is itself worth seeing.
    await page.screenshot({ path: path.join(OUT, 'warmup-stuck.png') });
    log('warm-up still running at 4 min — stopped');
    await page.evaluate(() => window.piDesktop.invoke('pi:abort', undefined).catch(() => null));
    await page.waitForFunction(() => !window.__pi_store().getState().agent.isStreaming, null, {
      timeout: 30_000,
    });
  }
  await sleep(3000);
  log('warm-up turn done');
  await page.evaluate(() => {
    window.__truth.samples = [];
  });
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.insertText(TASK);
  const sentAt = Date.now();
  await page.keyboard.press('Enter');
  log('sent');

  // Screens every 2 s; the scroll test once the reply is long enough.
  let scrolled = 0;
  let shot = 0;
  let quietSince = null;
  const deadline = Date.now() + 12 * 60_000;
  while (Date.now() < deadline) {
    await sleep(500);
    const st = await page.evaluate(() => {
      const pi = window.__pi_store().getState();
      const last = [...pi.messages].reverse().find((m) => m.kind === 'assistant');
      const text = (last?.blocks ?? []).map((b) => (b.type === 'text' ? b.text : '')).join('');
      const chainLive =
        document.querySelector('[data-testid="chat-scroll"] .pd-chain-summary-clock') !== null;
      return { live: pi.agent.isStreaming || pi.promptInFlight, textLen: text.length, chainLive };
    });
    if (Date.now() - sentAt > shot * 2000) {
      shot += 1;
      await page
        .screenshot({ path: path.join(OUT, 'frames', `f${String(shot).padStart(3, '0')}.png`) })
        .catch(() => undefined);
    }
    const due =
      (scrolled === 0 && st.live && st.chainLive && Date.now() - sentAt > 4000) ||
      (scrolled === 1 && st.live && st.textLen > 1500);
    if (due) {
      scrolled += 1;
      log(`scroll test ${scrolled} at ${st.textLen} chars (chain live: ${st.chainLive})`);
      await page.evaluate(() => {
        window.__truth.stopFrames = false;
        window.__truth.frames.push({ mark: true });
      });
      const box = await page.evaluate(() => {
        const s = window.__truthScroller();
        const r = s?.getBoundingClientRect();
        return r === undefined ? null : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      if (box !== null) {
        await page.evaluate(() => {
          const s = window.__truthScroller();
          const tick = () => {
            if (window.__truth.stopFrames) return;
            window.__truth.frames.push({
              t: performance.now(),
              top: s.scrollTop,
              height: s.scrollHeight,
              client: s.clientHeight,
              wheel: window.__truth.lastWheel,
            });
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        await page.mouse.move(box.x, box.y);
        for (let i = 0; i < 6; i++) {
          await page.mouse.wheel(0, -120);
          await sleep(60);
        }
        await sleep(900);
        // Back down to the foot in small steps, as a trackpad does.
        for (let i = 0; i < 40; i++) {
          await page.mouse.wheel(0, 40);
          await sleep(50);
        }
        await sleep(1500);
        await page.evaluate(() => {
          window.__truth.stopFrames = true;
        });
      }
    }
    if (!st.live) {
      quietSince ??= Date.now();
      if (Date.now() - quietSince > 10_000) break;
    } else quietSince = null;
  }
  log('turn over');
  await page.screenshot({ path: path.join(OUT, 'final.png') });
  const truth = await page.evaluate(() => {
    clearInterval(window.__truthTimer);
    const pi = window.__pi_store().getState();
    return {
      samples: window.__truth.samples,
      frames: window.__truth.frames,
      messages: pi.messages
        .filter((m) => m.kind === 'assistant')
        .map((m) => ({
          id: m.id,
          output: m.usage?.output ?? null,
          firstTokenAt: m.firstTokenAt ?? null,
          endedAt: m.endedAt ?? null,
          timestamp: m.timestamp,
        })),
      users: pi.messages.filter((m) => m.kind === 'user').length,
    };
  });
  writeFileSync(path.join(OUT, 'truth.json'), JSON.stringify(truth, null, 1));

  // ── flashes and clocks ─────────────────────────────────────────────────
  const flashes = [];
  const clockBack = [];
  const perChain = new Map();
  for (const s of truth.samples) {
    s.chains.forEach((c, i) => {
      const prev = perChain.get(i);
      const sec = (() => {
        const m = /(?:(\d+)m\s*)?(\d+)s/.exec(c.clock);
        return m === null ? null : Number(m[1] ?? 0) * 60 + Number(m[2]);
      })();
      if (prev !== undefined) {
        const wasFinished = PAST.test(prev.head) || prev.done;
        const nowWorking = PRESENT.test(c.head) && !c.done;
        if (wasFinished && nowWorking) {
          flashes.push({ t: s.t - sentAt, chain: i, from: prev.head, to: c.head });
        }
        if (sec !== null && prev.sec !== null && sec < prev.sec - 1) {
          clockBack.push({ t: s.t - sentAt, chain: i, from: prev.clock, to: c.clock });
        }
      }
      perChain.set(i, { head: c.head, done: c.done, sec });
    });
  }
  // The live head's clock against the time since the send.
  let clockDrift = 0;
  for (const s of truth.samples) {
    for (const c of s.chains) {
      const m = /(?:(\d+)m\s*)?(\d+)s/.exec(c.clock);
      if (m === null) continue;
      const sec = Number(m[1] ?? 0) * 60 + Number(m[2]);
      clockDrift = Math.max(clockDrift, Math.abs(sec - (s.t - sentAt) / 1000));
    }
  }
  // Gaps where the agent stopped and started again within the turn.
  const gaps = [];
  for (let i = 1; i < truth.samples.length; i++) {
    const a = truth.samples[i - 1];
    const b = truth.samples[i];
    if ((a.streaming || a.inFlight) && !(b.streaming || b.inFlight)) {
      const back = truth.samples.slice(i).find((x) => x.streaming || x.inFlight);
      if (back !== undefined) gaps.push({ t: b.t - sentAt, ms: back.t - b.t });
    }
  }
  log(`flashes ${JSON.stringify(flashes)}`);
  log(`clock back ${JSON.stringify(clockBack)} · drift from the send ${clockDrift.toFixed(1)}s`);
  log(`agent stop/start gaps ${JSON.stringify(gaps)}`);

  // ── scroll pushback ────────────────────────────────────────────────────
  const pushback = [];
  const f = truth.frames;
  const f0 = f.find((x) => x.mark !== true)?.t ?? 0;
  for (let i = 1; i < f.length; i++) {
    if (f[i].mark === true || f[i - 1].mark === true) continue;
    const d = f[i].top - f[i - 1].top;
    const w = f[i].wheel;
    if (d < -2 && w !== null && w.dir > 0 && f[i].t - w.t < 400) {
      pushback.push({
        ms: Math.round(f[i].t - f0),
        by: Math.round(-d),
        heightChange: f[i].height - f[i - 1].height,
      });
    }
  }
  log(
    `scroll frames ${f.length} · pushbacks ${JSON.stringify(pushback.slice(0, 12))}${pushback.length > 12 ? ` (+${pushback.length - 12})` : ''}`,
  );

  // ── tok/s against llama-server's own timings ───────────────────────────
  const lines = readFileSync(mainLog, 'utf8').split('\n');
  const evals = lines
    .map((l) => /eval time\s*=\s*([\d.]+) ms\s*\/\s*(\d+) (?:tokens|runs)/.exec(l))
    .filter((m) => m !== null && !/prompt eval/.test(m.input))
    .map((m) => ({ ms: Number(m[1]), n: Number(m[2]) }));
  const serverTps =
    evals.length === 0
      ? null
      : evals.reduce((a, e) => a + e.n, 0) / (evals.reduce((a, e) => a + e.ms, 0) / 1000);
  const shownSpeeds = truth.samples.at(-1)?.speeds ?? [];
  log(
    `tok/s shown ${JSON.stringify(shownSpeeds)} · llama-server decode ${serverTps?.toFixed(1) ?? 'n/a'} over ${evals.length} requests`,
  );

  writeFileSync(
    path.join(OUT, 'summary.json'),
    JSON.stringify(
      {
        vision,
        visionStatus,
        flashes,
        clockBack,
        clockDrift,
        gaps,
        pushback,
        shownSpeeds,
        serverTps,
        evals,
      },
      null,
      1,
    ),
  );
  check(
    flashes.length === 0,
    `no chain read finished and then went back to working: ${flashes.length}`,
  );
  check(clockBack.length === 0, `no clock went backwards: ${clockBack.length}`);
  check(pushback.length === 0, `scrolling down was never pushed back up: ${pushback.length}`);
  check(
    visionStatus.blindReason !== 'model' ||
      vision.checked === 'false' ||
      vision.checked === 'unchecked',
    `vision reads off for a model with none: ${JSON.stringify(vision)}`,
  );
} finally {
  await finish();
}
