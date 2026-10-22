/**
 * "SCROLLING SOMETIMES I GET SNAPPED BACK TO THE TOP" (the user, 2026-10-20).
 *
 * The turn probe (chat-oddities-turn-probe.mjs) scrolls up and down inside a
 * streaming turn and the thread never jumped — so this one goes looking for
 * the trigger, one candidate at a time, each from the same place: a long chat
 * read from the MIDDLE (not pinned to the foot, which the follow would rescue).
 *
 *   switch     to a short chat and back
 *   switch-new to an empty new chat and back
 *   route      to the Models page and back
 *   canvas     the canvas opened and shut (the thread reflows narrower)
 *   resize     the window made smaller and back
 *   stream     a three-step turn streaming while the reader sits mid-thread
 *   toggles    every disclosure in view clicked open and shut
 *
 * The REAL pi, harness, provider and renderer; only the model is scripted.
 * Every frame: scrollTop / scrollHeight of the thread's scroller, plus a spy
 * on every write to scrollTop that moves it a long way up (with its stack).
 * Per scenario the probe asserts the reader is never thrown to the top, and
 * says where they were left (the precondition: they started mid-thread).
 *
 *   STAGE=before|after node tests/e2e/chat-oddities-scroll-probe.mjs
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
const LONG = (k) => Array.from({ length: 14 }, (_, i) => para(`${k}.${i + 1}`)).join('\n\n');
const thought = (label, n) =>
  `${label}: ${'I should look at the folder first, then decide which file to read next. '.repeat(n)}`;

const mock = await startMockOpenAI({
  model: MODEL,
  rules: [
    {
      name: 'long',
      match: { lastUser: /SCROLL-LONG/, afterTool: false },
      reply: { reasoning: thought('Long', 4), content: LONG('L'), chunkSize: 400 },
    },
    {
      name: 'short',
      match: { lastUser: /SCROLL-SHORT/ },
      reply: { content: 'A short answer.' },
    },
    {
      name: 'stream-a',
      match: { lastUser: /SCROLL-STREAM/, afterTool: false },
      reply: {
        reasoning: thought('Step one', 5),
        toolCalls: [{ name: 'bash', arguments: { command: 'echo scroll-step-one' } }],
        chunkSize: 10,
        chunkDelayMs: 20,
      },
    },
    {
      name: 'stream-b',
      match: { afterTool: 'scroll-step-one' },
      reply: {
        reasoning: thought('Step two', 3),
        content: LONG('S'),
        chunkSize: 30,
        chunkDelayMs: 15,
      },
    },
  ],
  defaultReply: { content: 'OK.' },
});

const home = probeHome('chat-oddities-scroll');
writeModelsJson(home, { provider: 'mock', baseUrl: mock.baseUrl, model: MODEL, name: 'Mock 4B' });

const { page, check, finish } = await launchApp('chat-oddities-scroll', {
  env: { HOME: home, PI_BIN: undefined, PI_E2E_NO_SERVER: '1' },
  timeout: 60_000,
});
await page.setViewportSize({ width: 1200, height: 820 });
const summary = { stage: STAGE, scenarios: {} };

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
const geo = () =>
  page.evaluate(() => {
    const el = document.querySelector('[data-testid="chat-scroll"]');
    return el === null
      ? null
      : { st: Math.round(el.scrollTop), sh: el.scrollHeight, ch: el.clientHeight };
  });

/** Read from the middle: scroll the thread to half way with the WHEEL, like a person. */
const toMiddle = async () => {
  const box = await page.locator('[data-testid="chat-scroll"]').boundingBox();
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2);
  for (let i = 0; i < 60; i++) {
    const g = await geo();
    const mid = (g.sh - g.ch) / 2;
    if (Math.abs(g.st - mid) < 200) break;
    await page.mouse.wheel(0, g.st > mid ? -240 : 240);
    await sleep(40);
  }
  await sleep(300);
  return geo();
};

/* The recorder and the scrollTop write spy (the scroller can be a NEW element
   after a remount, so the spy is on the prototype and checks the testid). */
await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
await page.evaluate(() => {
  const w = /** @type {any} */ (window);
  w.__scroll = { samples: [], writes: [], on: false };
  const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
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
        w.__scroll.on &&
        this.getAttribute?.('data-testid') === 'chat-scroll' &&
        after < before - 150
      ) {
        w.__scroll.writes.push({
          t: performance.now(),
          before,
          asked: v,
          after,
          stack: (new Error().stack ?? '').split('\n').slice(2, 7).join(' | '),
        });
      }
    },
  });
  const tick = () => {
    if (w.__scroll.on) {
      const el = document.querySelector('[data-testid="chat-scroll"]');
      w.__scroll.samples.push(
        el === null
          ? { t: performance.now(), gone: true }
          : { t: performance.now(), st: el.scrollTop, sh: el.scrollHeight, ch: el.clientHeight },
      );
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const begin = () =>
  page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__scroll.samples = [];
    w.__scroll.writes = [];
    w.__scroll.on = true;
  });
const end = () =>
  page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__scroll.on = false;
    return { samples: w.__scroll.samples, writes: w.__scroll.writes };
  });

/** Run one scenario from the middle of chat A and judge it. */
const scenario = async (name, act) => {
  const start = await toMiddle();
  await begin();
  let note;
  try {
    note = await act();
  } catch (e) {
    note = `threw: ${e instanceof Error ? e.message : String(e)}`;
  }
  await sleep(500);
  const last = await geo();
  const rec = await end();
  // At the top of a long thread, in any frame the long chat was on screen.
  const top = rec.samples.filter((s) => !s.gone && s.st <= 1 && s.sh > s.ch + 600);
  const res = {
    start,
    end: last,
    note: note ?? null,
    frames: rec.samples.length,
    atTopFrames: top.length,
    endedAtTop: last !== null && last.st <= 1 && last.sh > last.ch + 600,
    // Back where they were (within a line or two), or at the foot.
    backWhereTheyWere: start !== null && last !== null && Math.abs(last.st - start.st) < 60,
    bigUpwardWrites: rec.writes.slice(0, 4),
  };
  summary.scenarios[name] = res;
  await page.screenshot({ path: path.join(OUT, `scroll-${name}.png`) });
  check(
    start !== null && start.st > 400 && start.st < start.sh - start.ch - 400,
    `${name}: did not start mid-thread (${JSON.stringify(start)})`,
  );
  check(!res.endedAtTop, `${name}: the reader was left at the TOP of the thread`);
  check(top.length === 0, `${name}: the thread sat at the top in ${top.length} frame(s)`);
  return res;
};

const rows = () => page.locator('[data-testid^="chat-row-"]');
const rowCount = () => rows().count();

try {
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

  // Chat A: long. Chat B: short.
  for (let i = 0; i < 3; i++) {
    await send(`SCROLL-LONG ${i}: tell me a long story.`);
    await turnOver();
    await sleep(400);
  }
  /* Chat A is open: its long turns are in the store (session ids are not
     stable across a reopen, the messages are). */
  const isA = () =>
    window
      .__pi_store()
      .getState()
      .messages.some((m) => m.kind === 'user' && String(m.text).includes('SCROLL-LONG 2'));
  await page.click('[data-testid="new-chat"]');
  await sleep(800);
  await send('SCROLL-SHORT: a short one.');
  await turnOver();
  await sleep(800);
  summary.rows = await rowCount();
  // The rows by their titles (a new chat reorders the list, so never by index).
  const aRow = page.locator('[data-testid^="chat-row-SCROLL-LONG"]').first();
  const bRow = page.locator('[data-testid^="chat-row-SCROLL-SHORT"]').first();
  const openA = async () => {
    await aRow.click();
    await page.waitForFunction(isA, undefined, { timeout: 15_000 });
    await sleep(900);
  };
  await openA();

  await scenario('switch', async () => {
    await bRow.click();
    await sleep(1200);
    await aRow.click();
    await page.waitForFunction(isA, undefined, { timeout: 15_000 });
    await sleep(1200);
  });

  check(
    summary.scenarios.switch?.backWhereTheyWere === true,
    'switch: the reader was not put back where they were',
  );

  await scenario('switch-new', async () => {
    await page.click('[data-testid="new-chat"]');
    await sleep(1000);
    await aRow.click();
    await page.waitForFunction(isA, undefined, { timeout: 15_000 });
    await sleep(1200);
  });

  check(
    summary.scenarios['switch-new']?.backWhereTheyWere === true,
    'switch-new: the reader was not put back where they were',
  );

  await scenario('route', async () => {
    await page.click('[data-testid="nav-model-management"]');
    await sleep(1000);
    await aRow.click();
    await sleep(1500);
  });

  await scenario('canvas', async () => {
    // A DOM click: the toggle sits under the top bar's drag region in a hidden window.
    const toggle = () =>
      page.evaluate(() => {
        const t = document.querySelector('[data-testid="canvas-toggle"]');
        if (t === null) return false;
        t.click();
        return true;
      });
    if (!(await toggle())) return 'no canvas toggle';
    await sleep(900);
    const opened = await page.evaluate(() => window.__canvas_open?.() ?? null);
    await toggle();
    await sleep(900);
    return opened === null ? 'toggled twice' : `toggled twice (open=${opened})`;
  });

  await scenario('resize', async () => {
    await page.setViewportSize({ width: 820, height: 600 });
    await sleep(700);
    await page.setViewportSize({ width: 1200, height: 820 });
    await sleep(700);
  });

  await scenario('stream', async () => {
    // Send from the middle: a send re-pins (by design), so scroll back up
    // into the thread while it streams, and stay there.
    await send('SCROLL-STREAM: look around and explain.');
    await sleep(1200);
    const box = await page.locator('[data-testid="chat-scroll"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2);
    for (let i = 0; i < 12; i++) {
      await page.mouse.wheel(0, -300);
      await sleep(50);
    }
    await turnOver();
    await sleep(1500);
  });

  await scenario('toggles', async () => {
    const toggles = page.locator('[data-testid="chat-scroll"] [aria-expanded]');
    const n = Math.min(await toggles.count(), 8);
    let clicked = 0;
    for (let i = 0; i < n; i++) {
      const tg = toggles.nth(i);
      if (!(await tg.isVisible())) continue;
      // In view, and not inside a folded chain (laid out at zero height).
      const inView = await tg.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.top > 60 &&
          r.bottom < window.innerHeight - 160 &&
          el.closest('.pd-chain-reveal[data-open="false"]') === null
        );
      });
      if (!inView) continue;
      const ok = await tg.click({ timeout: 2000 }).then(
        () => true,
        () => false,
      );
      if (!ok) continue;
      await sleep(350);
      await tg.click({ timeout: 2000 }).catch(() => undefined);
      await sleep(350);
      clicked++;
    }
    return `clicked ${clicked}`;
  });
} catch (e) {
  check(false, `probe threw: ${e instanceof Error ? e.stack : String(e)}`);
  await page.screenshot({ path: path.join(OUT, 'scroll-failure.png') }).catch(() => undefined);
} finally {
  writeFileSync(path.join(OUT, 'scroll-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  await mock.close();
}
console.log(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(summary.scenarios).map(([k, v]) => [
        k,
        {
          start: v.start?.st,
          end: v.end?.st,
          sh: v.end?.sh,
          atTop: v.atTopFrames,
          endedAtTop: v.endedAtTop,
          back: v.backWhereTheyWere,
          writes: v.bigUpwardWrites.length,
          note: v.note,
        },
      ]),
    ),
    null,
    1,
  ),
);
await finish();
