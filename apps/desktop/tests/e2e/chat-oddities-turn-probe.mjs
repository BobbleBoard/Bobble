/**
 * FIVE CHAT ODDITIES, ON A REAL TURN (the user, 2026-10-20):
 *
 *   1. "scrolling sometimes I get snapped back to the top"
 *   2. "the 'show more' button for thoughts is no animation and I want it to
 *      be a very quick fade to fit"
 *   4. "a flash of some filled circle and a '100% prefill' or some other text
 *      like that happens quite a bit below the current latest model generated
 *      text/thought blocks"
 *   5. "expanded thought blocks are sometimes just closed randomly or show
 *      'done' early and then get overwritten"
 *
 * (3, the readiness text, has its own probe: chat-oddities-ready-probe.mjs.)
 *
 * The REAL pi, harness, provider, bridge and renderer; only the model is
 * scripted (_mock-openai). Two turns: a long first answer so the thread can be
 * scrolled, then a three-step turn — think + bash, think + bash, think + a long
 * reply — streamed slowly enough to act inside it like a person: open the
 * turn's first thought block, then scroll up mid-thread.
 *
 * Every animation frame (the brief asks for ~50 ms; frames are finer) the page
 * records the scroller, the turn's chains, the thread's status ring and the
 * store, and the probe asserts per frame:
 *
 *   - scrollTop never jumps to 0 (following, or scrolled up mid-thread);
 *   - the thought block the user opened stays open until they shut it;
 *   - no "Done" on a chain while the turn is still running;
 *   - no status ring / "% …" line under the turn once it has content.
 *
 * Then the "Show more" of a finished thought is clicked and its box sampled
 * per frame (height, the fade) with a strip of screenshots.
 *
 *   STAGE=before|after node tests/e2e/chat-oddities-turn-probe.mjs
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

const para = (i, n = 6) =>
  `Paragraph ${i}. ${'The quick brown fox jumps over the lazy dog while the model keeps talking. '.repeat(n)}`;
const thought = (label, n) =>
  `${label}: ${'I should look at the folder first, then decide which file to read next, and only then answer. '.repeat(n)}`;
const FIRST_ANSWER = Array.from({ length: 24 }, (_, i) => para(i + 1)).join('\n\n');
const SECOND_ANSWER = Array.from({ length: 10 }, (_, i) => para(i + 1, 4)).join('\n\n');

const mock = await startMockOpenAI({
  model: MODEL,
  rules: [
    {
      name: 'one',
      match: { lastUser: 'ODD-ONE', afterTool: false },
      reply: { reasoning: thought('First', 5), content: FIRST_ANSWER, chunkSize: 60 },
    },
    {
      name: 'two-a',
      match: { lastUser: 'ODD-TWO', afterTool: false },
      reply: {
        reasoning: thought('Step one', 7),
        toolCalls: [{ name: 'bash', arguments: { command: 'echo odd-step-one' } }],
        chunkSize: 8,
        chunkDelayMs: 22,
      },
    },
    {
      name: 'two-b',
      match: { afterTool: 'odd-step-one' },
      reply: {
        reasoning: thought('Step two', 4),
        toolCalls: [{ name: 'bash', arguments: { command: 'echo odd-step-two' } }],
        chunkSize: 8,
        chunkDelayMs: 22,
      },
    },
    {
      name: 'two-c',
      match: { afterTool: 'odd-step-two' },
      reply: {
        reasoning: thought('Step three', 3),
        content: SECOND_ANSWER,
        chunkSize: 10,
        chunkDelayMs: 20,
      },
    },
  ],
  defaultReply: { content: 'OK.' },
});

const home = probeHome('chat-oddities-turn');
writeModelsJson(home, { provider: 'mock', baseUrl: mock.baseUrl, model: MODEL, name: 'Mock 4B' });

const { page, check, finish } = await launchApp('chat-oddities-turn', {
  env: { HOME: home, PI_BIN: undefined, PI_E2E_NO_SERVER: '1' },
  timeout: 60_000,
});
await page.setViewportSize({ width: 1200, height: 820 });

const summary = { stage: STAGE };
const send = async (text) => {
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
};
const turnOver = () =>
  page.waitForFunction(
    () => {
      const s = window.__pi_store().getState();
      return !s.agent.isStreaming && !s.promptInFlight && !s.messages.some((m) => m.isStreaming);
    },
    undefined,
    { timeout: 90_000 },
  );

/* The per-frame recorder, plus a spy on every scrollTop WRITE to the thread's
   scroller that moves it a long way up — so a jump to the top comes with the
   stack that made it. */
const startSampler = () =>
  page.evaluate(() => {
    const w = /** @type {any} */ (window);
    const scroller = document.querySelector('[data-testid="chat-scroll"]');
    w.__odd = { samples: [], writes: [], marks: [], stop: false };
    w.__oddN = w.__oddN ?? 0;
    const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
    if (desc?.set && !w.__oddSpy) {
      w.__oddSpy = true;
      Object.defineProperty(Element.prototype, 'scrollTop', {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(v) {
          const before = desc.get.call(this);
          desc.set.call(this, v);
          const after = desc.get.call(this);
          if (
            this === document.querySelector('[data-testid="chat-scroll"]') &&
            after < before - 150
          ) {
            w.__odd?.writes.push({
              t: performance.now(),
              before,
              asked: v,
              after,
              stack: (new Error().stack ?? '').split('\n').slice(2, 7).join(' | '),
            });
          }
        },
      });
    }
    const lastTurnRow = () => {
      const rows = [...document.querySelectorAll('.pd-msg--assistant')];
      const user = [...document.querySelectorAll('[data-user-turn]')].at(-1);
      // The assistant rows after the latest user turn.
      return rows.filter(
        (r) => user && user.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    };
    /** A per-element number, the same for as long as the element lives. */
    const tag = (el) => {
      if (el === null) return null;
      if (el.__oddId === undefined) {
        w.__oddN += 1;
        el.__oddId = w.__oddN;
      }
      return el.__oddId;
    };
    const tick = () => {
      if (w.__odd.stop) return;
      const s = w.__pi_store().getState();
      const rows = lastTurnRow();
      const chains = rows.flatMap((r) => [...r.querySelectorAll('[data-testid="activity-chain"]')]);
      const proc = document.querySelector('[data-testid="thread-processing"]');
      const lastRow = rows.at(-1);
      let turnHasContent = false;
      for (let i = s.messages.length - 1; i >= 0; i--) {
        const m = s.messages[i];
        if (m.kind === 'user') break;
        if (
          m.kind === 'assistant' &&
          m.blocks.some((b) =>
            b.type === 'text'
              ? b.text.length > 0
              : b.type === 'thinking'
                ? b.thinking.length > 0
                : true,
          )
        )
          turnHasContent = true;
      }
      w.__odd.samples.push({
        t: performance.now(),
        st: scroller.scrollTop,
        sh: scroller.scrollHeight,
        ch: scroller.clientHeight,
        live: s.agent.isStreaming || s.promptInFlight,
        rowStreaming: s.messages.some((m) => m.isStreaming === true),
        turnHasContent,
        chains: chains.map((c) => ({
          // A fresh element is a REMOUNT: its open/closed state starts over.
          el: tag(c),
          row: tag(c.closest('.pd-msg--assistant')),
          expanded: c.getAttribute('data-expanded') === 'true',
          done: c.querySelector('.pd-chain-done') !== null,
          wait: c.querySelector('.pd-chain-step--prefill')?.textContent ?? null,
        })),
        proc:
          proc === null
            ? null
            : {
                text: proc.textContent,
                opacity: Number(getComputedStyle(proc).opacity),
                below:
                  lastRow === undefined
                    ? null
                    : Math.round(
                        proc.getBoundingClientRect().top - lastRow.getBoundingClientRect().bottom,
                      ),
              },
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
const mark = (label) =>
  page.evaluate((l) => window.__odd.marks.push({ t: performance.now(), label: l }), label);
const stopSampler = () =>
  page.evaluate(() => {
    window.__odd.stop = true;
    return window.__odd;
  });

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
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

  // ── turn 1: a long answer, so there is a thread to scroll ──
  await send('ODD-ONE: tell me a long story.');
  await turnOver();
  await sleep(600);

  // ── turn 2: three steps, acted inside ──
  await startSampler();
  await send('ODD-TWO: look around the folder and then explain.');
  await mark('sent');
  // The moment the turn's first words land: where the 100% ring used to linger.
  await page.waitForFunction(
    () => {
      const ms = window.__pi_store().getState().messages;
      const a = ms.at(-1);
      return (
        a?.kind === 'assistant' && a.blocks.some((b) => (b.thinking ?? b.text ?? '').length > 0)
      );
    },
    undefined,
    { timeout: 30_000 },
  );
  await page.screenshot({ path: path.join(OUT, 'turn-0-first-words.png') });
  // The turn's first thought block, once it is on screen: open it, like a person.
  await page.waitForFunction(
    () => {
      const user = [...document.querySelectorAll('[data-user-turn]')].at(-1);
      return [
        ...document.querySelectorAll('.pd-msg--assistant [data-testid="activity-chain"]'),
      ].some((c) => user && user.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
    },
    undefined,
    { timeout: 30_000 },
  );
  await sleep(500);
  const summaryBtn = page
    .locator('.pd-msg--assistant [data-testid="activity-chain"] .pd-chain-summary')
    .last();
  await summaryBtn.click();
  await mark('expanded');
  await page.screenshot({ path: path.join(OUT, 'turn-1-expanded.png') });
  // Mid-turn, the reader scrolls up into the thread.
  await sleep(1500);
  const box = await page.locator('[data-testid="chat-scroll"]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, -160);
    await sleep(60);
  }
  await mark('scrolled-up');
  await page.screenshot({ path: path.join(OUT, 'turn-2-scrolled-up.png') });
  // …and back down to the bottom, to follow again.
  await sleep(1200);
  for (let i = 0; i < 20; i++) {
    await page.mouse.wheel(0, 400);
    await sleep(30);
  }
  await mark('scrolled-down');
  await turnOver();
  await mark('turn-over');
  await sleep(1600);
  await page.screenshot({ path: path.join(OUT, 'turn-3-settled.png') });
  const rec = await stopSampler();
  // The chain the user opened, as it stands once the turn is over: open, or shut.
  {
    const expanded = await page.evaluate(() => {
      const u = [...document.querySelectorAll('[data-user-turn]')].at(-1);
      const c = [
        ...document.querySelectorAll('.pd-msg--assistant [data-testid="activity-chain"]'),
      ].find((el) => u && u.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      c?.setAttribute('data-odd-opened', '1');
      return c?.getAttribute('data-expanded') ?? null;
    });
    summary.openedChainAtEnd = expanded;
    await page.locator('[data-odd-opened]').scrollIntoViewIfNeeded();
    await sleep(300);
    await page
      .locator('[data-odd-opened]')
      .screenshot({ path: path.join(OUT, 'turn-4-opened-chain-at-end.png') });
  }

  // ── the per-frame invariants ──
  const at = (label) => rec.marks.find((m) => m.label === label)?.t ?? Number.POSITIVE_INFINITY;
  const tExpanded = at('expanded');
  const tTurnOver = at('turn-over');
  const samples = rec.samples;
  summary.frames = samples.length;
  summary.spanMs = Math.round((samples.at(-1)?.t ?? 0) - (samples[0]?.t ?? 0));

  // 1. never at the top
  const atTop = samples.filter((s) => s.st <= 1 && s.sh > s.ch + 200);
  summary.scrollAtTopFrames = atTop.length;
  summary.bigUpwardWrites = rec.writes;
  check(atTop.length === 0, `the thread was at scrollTop 0 in ${atTop.length} frame(s)`);

  // 5a. the opened block stays open
  const afterOpen = samples.filter((s) => s.t > tExpanded + 50 && s.chains.length > 0);
  const closed = afterOpen.filter((s) => s.chains[0]?.expanded !== true);
  summary.openedBlockClosedFrames = closed.length;
  summary.openedBlockFirstClosedAt = closed.length > 0 ? Math.round(closed[0].t - tExpanded) : null;
  check(
    closed.length === 0,
    `the thought block the user opened was shut in ${closed.length} frame(s), first ${summary.openedBlockFirstClosedAt}ms after opening`,
  );

  // 5b. no Done while the turn runs
  const earlyDone = samples.filter(
    (s) => s.t < tTurnOver && s.live && s.chains.some((c) => c.done),
  );
  summary.doneWhileLiveFrames = earlyDone.length;
  summary.doneWhileLiveDetail = earlyDone.slice(0, 3).map((s) => ({
    t: Math.round(s.t - tExpanded),
    rowStreaming: s.rowStreaming,
    chains: s.chains,
  }));
  check(
    earlyDone.length === 0,
    `"Done" showed on a chain of a running turn in ${earlyDone.length} frame(s)`,
  );

  // 4. no ring under the turn once it has content
  const flashes = samples.filter(
    (s) => s.turnHasContent && s.proc !== null && s.proc.opacity > 0.05,
  );
  summary.ringUnderContentFrames = flashes.length;
  summary.ringUnderContentTexts = [...new Set(flashes.map((s) => s.proc.text))];
  summary.ringUnderContentBelowPx = [...new Set(flashes.map((s) => s.proc.below))].slice(0, 6);
  check(
    flashes.length === 0,
    `the status ring showed under the turn's content in ${flashes.length} frame(s): ${summary.ringUnderContentTexts.join(' / ')}`,
  );
  writeFileSync(path.join(OUT, 'turn-samples.json'), JSON.stringify(rec, null, 1));

  // ── 2. "Show more" on a finished thought ──
  // Open the turn's first chain if it is shut, and wait until its rows are
  // really laid out — a folded chain keeps them mounted at zero height.
  const opened = await page.evaluate(() => {
    const user = [...document.querySelectorAll('[data-user-turn]')].at(-1);
    const chain = [
      ...document.querySelectorAll('.pd-msg--assistant [data-testid="activity-chain"]'),
    ].find((c) => user && user.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!chain) return 'no chain';
    if (chain.getAttribute('data-expanded') !== 'true')
      chain.querySelector('.pd-chain-summary').click();
    chain.setAttribute('data-odd-chain', '1');
    return 'ok';
  });
  check(opened === 'ok', `no chain to open for Show more: ${opened}`);
  await page.waitForFunction(
    () => {
      const inner = document.querySelector('[data-odd-chain] .pd-chain-reveal-inner');
      return inner !== null && inner.getBoundingClientRect().height > 60;
    },
    undefined,
    { timeout: 5000 },
  );
  await sleep(400);
  // The first thought in it that is long enough to be clamped.
  const found = await page.evaluate(() => {
    const thought = [...document.querySelectorAll('[data-odd-chain] .pd-chain-thought')].find(
      (t) => t.querySelector('.pd-showmore') !== null,
    );
    if (!thought) return null;
    thought.setAttribute('data-odd-thought', '1');
    thought.scrollIntoView({ block: 'start' });
    return true;
  });
  check(found === true, 'the finished thought has no "Show more"');
  if (found === true) {
    await sleep(400);
    const before = await page.evaluate(() => {
      const t = document.querySelector('[data-odd-thought] .pd-chain-thought-text');
      const cs = getComputedStyle(t);
      return {
        clamped: t.getAttribute('data-clamped'),
        h: Math.round(t.getBoundingClientRect().height),
        full: t.scrollHeight,
        mask: cs.maskImage || cs.webkitMaskImage,
      };
    });
    summary.showMoreBefore = before;
    // PRECONDITION: it is clamped (7.5rem, faded) and there is more to show.
    check(
      before.clamped === 'true' && before.full > before.h + 40,
      `the thought was not clamped: ${JSON.stringify(before)}`,
    );
    const clip = await page.evaluate((full) => {
      const t = document.querySelector('[data-odd-thought]');
      const r = t.getBoundingClientRect();
      return {
        x: Math.max(0, r.x - 12),
        y: Math.max(0, r.y - 12),
        width: Math.min(window.innerWidth - r.x, r.width + 24),
        height: Math.min(window.innerHeight - Math.max(0, r.y - 12), full + 64),
      };
    }, before.full);
    await page.screenshot({ path: path.join(OUT, 'showmore-0-before.png'), clip });
    const sampleFrom = (label) =>
      page.evaluate((lbl) => {
        const w = /** @type {any} */ (window);
        const text = document.querySelector('[data-odd-thought] .pd-chain-thought-text');
        w.__more = [];
        const t0 = performance.now();
        const tick = () => {
          const cs = getComputedStyle(text);
          const anims = text.getAnimations();
          w.__more.push({
            t: Math.round(performance.now() - t0),
            h: Math.round(text.getBoundingClientRect().height),
            fade: cs.getPropertyValue('--pd-thought-fade').trim(),
            mask: (cs.maskImage || cs.webkitMaskImage) !== 'none',
            anim: anims.length,
            dur: anims[0]?.effect?.getTiming?.().duration ?? null,
          });
          if (performance.now() - t0 < 600) requestAnimationFrame(tick);
        };
        document.querySelector('[data-odd-thought] .pd-showmore').click();
        requestAnimationFrame(tick);
        return lbl;
      }, label);
    // Real speed: as many frames as the machine paints.
    await sampleFrom('real');
    const strip = [];
    const s0 = Date.now();
    for (let i = 0; i < 6; i++) {
      const f = path.join(OUT, `showmore-${i + 1}.png`);
      await page.screenshot({ path: f, clip });
      strip.push({ file: path.basename(f), ms: Date.now() - s0 });
    }
    await sleep(700);
    await page.screenshot({ path: path.join(OUT, 'showmore-9-after.png'), clip });
    const frames = await page.evaluate(() => window.__more);
    const after = await page.evaluate(() => {
      const t = document.querySelector('[data-odd-thought] .pd-chain-thought-text');
      const cs = getComputedStyle(t);
      return {
        clamped: t.getAttribute('data-clamped'),
        fitting: t.getAttribute('data-fitting'),
        h: Math.round(t.getBoundingClientRect().height),
        full: t.scrollHeight,
        mask: cs.maskImage || cs.webkitMaskImage,
      };
    });
    summary.showMore = { frames, strip, after };
    const h0 = before.h;
    const hEnd = after.h;
    const grew = frames.filter((f) => f.h > h0 + 1 && f.h < hEnd - 1);
    const animated = frames.filter((f) => f.anim > 0);
    const lastMoving = grew.at(-1)?.t ?? 0;
    summary.showMoreIntermediateFrames = grew.length;
    summary.showMoreAnimatedFrames = animated.length;
    summary.showMoreDurationMs = animated[0]?.dur ?? null;
    summary.showMoreSettledByMs = frames.find((f) => f.h >= hEnd - 1)?.t ?? null;
    check(
      hEnd >= after.full - 1 && hEnd > h0 + 20,
      `Show more did not fit the thought (${h0} → ${hEnd} of ${after.full})`,
    );
    check(
      after.mask === 'none' && after.fitting === null,
      `the fade did not lift: ${JSON.stringify(after)}`,
    );
    check(
      summary.showMoreDurationMs !== null &&
        summary.showMoreDurationMs >= 120 &&
        summary.showMoreDurationMs <= 180,
      `Show more is not a quick fade (duration ${summary.showMoreDurationMs})`,
    );
    check(grew.length >= 1, `Show more snapped open: ${grew.length} in-between frame(s)`);
    check(lastMoving <= 260, `Show more took too long to fit: still moving at ${lastMoving}ms`);

    // The same fade, PAUSED and seeked to fixed moments, for a strip a person
    // can read: every frame is the real animation at that time.
    await page.evaluate(() => document.querySelector('[data-odd-thought] .pd-showmore').click()); // Show less
    await sleep(900);
    const seekClip = () =>
      page.evaluate(() => {
        const r = document.querySelector('[data-odd-thought]').getBoundingClientRect();
        return {
          x: Math.max(0, r.x - 12),
          y: Math.max(0, r.y - 12),
          width: Math.min(window.innerWidth - r.x, r.width + 24),
          height: Math.min(window.innerHeight - Math.max(0, r.y - 12), r.height + 24),
        };
      });
    const okSeek = await page.evaluate(async () => {
      const text = document.querySelector('[data-odd-thought] .pd-chain-thought-text');
      document.querySelector('[data-odd-thought] .pd-showmore').click();
      // React commits the click in a microtask; the fit starts in that commit.
      await new Promise((r) => setTimeout(r, 0));
      const anims = text.getAnimations();
      for (const a of anims) a.pause();
      window.__seek = (ms) => {
        for (const a of anims) a.currentTime = ms;
      };
      return anims.length;
    });
    check(okSeek > 0, 'no fit animation to seek for the strip');
    summary.showMoreStrip = [];
    for (const ms of [0, 25, 50, 75, 100, 125, 149]) {
      await page.evaluate((m) => window.__seek(m), ms);
      await sleep(120);
      const box = await page.evaluate(() => {
        const t = document.querySelector('[data-odd-thought] .pd-chain-thought-text');
        const b = document.querySelector('[data-odd-thought] .pd-showmore');
        const cs = getComputedStyle(t);
        return {
          h: Math.round(t.getBoundingClientRect().height),
          fade: cs.getPropertyValue('--pd-thought-fade').trim(),
          // The button never sits under the text: its top is at or below the box's foot.
          buttonClear: b.getBoundingClientRect().top >= t.getBoundingClientRect().bottom - 0.5,
          // …and what is past the box's foot is CLIPPED, not painted over it.
          clips: cs.overflowY === 'hidden' && t.getAttribute('data-fitting') === 'true',
        };
      });
      summary.showMoreStrip.push({ ms, ...box });
      await page.screenshot({
        path: path.join(OUT, `showmore-at-${String(ms).padStart(3, '0')}ms.png`),
        clip: await seekClip(),
      });
    }
    check(
      summary.showMoreStrip.every((f) => f.buttonClear) &&
        summary.showMoreStrip.filter((f) => f.ms < 150).every((f) => f.clips),
      'the text ran under "Show more" during the fit (the box did not clip)',
    );
    await page.evaluate(() => window.__seek(150));
  }
} catch (e) {
  check(false, `probe threw: ${e instanceof Error ? e.stack : String(e)}`);
  await page.screenshot({ path: path.join(OUT, 'turn-failure.png') }).catch(() => undefined);
} finally {
  writeFileSync(path.join(OUT, 'turn-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  await mock.close();
}
console.log(
  JSON.stringify(
    {
      ...summary,
      showMore:
        summary.showMore === undefined ? undefined : { frames: summary.showMore.frames.length },
    },
    null,
    2,
  ),
);
await finish();
