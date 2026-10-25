/**
 * NOTHING BELOW THE LIVE CHAIN, LOOKED AT (the user, 2026-10-24: "the inline
 * cards and all, absolutely nothing in fact should ever be below the current
 * 'thinking'/working block").
 *
 * Plays one turn into the store (chart-build-look's way): a chart drawn and
 * shown, a line of reply, then a second chart building in a new chain. While
 * that chain works, its building card and the first chart's card must stand
 * above it, and nothing in the thread may follow it but the thread's own
 * spacer. Then the turn ends, and the cards are at the reply's foot again,
 * after its words. Shot in dark and light. No model: PHASE=before|after.
 *
 *   PHASE=after SHOT_DIR=… node tests/e2e/live-chain-last-look.mjs
 */
import path from 'node:path';
import { launchApp } from './harness.mjs';

const PHASE = process.env.PHASE ?? 'after';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish, shotDir } = await launchApp('live-chain-last', {
  env: { PI_E2E_NO_SERVER: '1' },
  waitFor: '[data-testid="composer-input"]',
});
const set = (patch) => page.evaluate((p) => window.__pi_store().setState(p), patch);
const setMode = (mode) =>
  page.evaluate((m) => {
    const t = window.__pi_theme?.();
    t?.setFlavor?.('bobble');
    t?.setMode?.(m);
  }, mode);
const shot = async (label) => {
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="chat-scroll"]');
    if (el) el.scrollTop = el.scrollHeight;
  });
  await sleep(300);
  const box = await page.locator('[data-testid="chat-scroll"]').first().boundingBox();
  await page.screenshot({
    path: path.join(shotDir, `${PHASE}-${label}.png`),
    ...(box ? { clip: box } : {}),
  });
};

const now = Date.now();
const user = { kind: 'user', id: 'u1', text: 'Chart the units, then the signups.', timestamp: now };
const bar = {
  type: 'bar',
  title: 'Units Sold by Year',
  labels: '2021, 2022, 2023, 2024',
  values: '12, 19, 27, 35',
};
const a1 = {
  kind: 'assistant',
  id: 'a1',
  timestamp: now,
  isStreaming: false,
  blocks: [{ type: 'toolCall', id: 'c1', name: 'chart', arguments: bar }],
};
const r1 = {
  kind: 'toolResult',
  id: 'tr-c1',
  toolCallId: 'c1',
  toolName: 'chart',
  text: 'Drew a bar chart "Units Sold by Year" (4 points, look clean): /w/charts/units-sold-by-year.svg. Shown.',
  isError: false,
  timestamp: now,
};
const a2 = (streaming, args) => ({
  kind: 'assistant',
  id: 'a2',
  timestamp: now,
  isStreaming: streaming,
  blocks: [
    { type: 'text', text: 'Here are the units. Now the signups as a line.' },
    streaming
      ? { type: 'toolCall', id: 'c2', name: 'chart', arguments: {}, argsText: args }
      : {
          type: 'toolCall',
          id: 'c2',
          name: 'chart',
          arguments: {
            type: 'line',
            title: 'Signups',
            labels: 'Jan, Feb, Mar',
            values: '120, 180, 150',
          },
        },
  ],
});

/** Whatever with a box follows the live (last) chain in the thread. */
const below = () =>
  page.evaluate(() => {
    const chains = [...document.querySelectorAll('[data-testid="activity-chain"]')];
    const live = chains.at(-1);
    if (live === undefined) return { live: false, below: [] };
    const thread = document.querySelector('[data-testid="chat-scroll"]');
    const out = [];
    for (const el of thread?.querySelectorAll('[data-testid]') ?? []) {
      if (live.contains(el) || el.contains(live)) continue;
      if (!(live.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 2) continue;
      if (el.getAttribute('data-testid') === 'thread-tail-space') continue;
      out.push(el.getAttribute('data-testid'));
    }
    return { live: true, below: [...new Set(out)] };
  });

try {
  await page.setViewportSize({ width: 1280, height: 1500 });
  await setMode('dark');
  await page.waitForFunction(
    () => typeof window.__pi_store === 'function' && typeof window.__present_store === 'function',
    undefined,
    { timeout: 20_000 },
  );
  await sleep(1500);
  await page.evaluate(() =>
    window
      .__present_store()
      .getState()
      .add({
        path: '/w/charts/units-sold-by-year.svg',
        chat: '',
        afterMessageId: 'a1',
        chart: {
          type: 'bar',
          title: 'Units Sold by Year',
          labels: ['2021', '2022', '2023', '2024'],
          values: [12, 19, 27, 35],
          look: 'clean',
        },
      }),
  );
  await set({ session: { cwd: '/w/charts' }, agent: { isStreaming: true } });
  await set({
    messages: [
      user,
      a1,
      r1,
      a2(
        true,
        '{"type": "line", "title": "Signups", "labels": "Jan, Feb, Mar", "values": "120, 18',
      ),
    ],
    runningToolCalls: [],
    toolOutputPartials: {},
  });
  await sleep(1200);
  const live = await below();
  console.log('  below the live chain:', JSON.stringify(live));
  await shot('1-working-dark');
  await setMode('light');
  await sleep(1500);
  await shot('2-working-light');
  if (PHASE === 'after') {
    check(live.live, 'a live chain is on screen');
    check(live.below.length === 0, `nothing below the live chain (${live.below.join(', ')})`);
  }

  // The turn ends: the second chart lands, the reply is done.
  await page.evaluate(() =>
    window
      .__present_store()
      .getState()
      .add({
        path: '/w/charts/signups.svg',
        chat: '',
        afterMessageId: 'a2',
        chart: {
          type: 'line',
          title: 'Signups',
          labels: ['Jan', 'Feb', 'Mar'],
          values: [120, 180, 150],
          look: 'clean',
        },
      }),
  );
  await set({
    agent: { isStreaming: false },
    messages: [
      user,
      a1,
      r1,
      a2(false),
      {
        ...r1,
        id: 'tr-c2',
        toolCallId: 'c2',
        text: 'Drew a line chart "Signups": /w/charts/signups.svg. Shown.',
      },
    ],
    runningToolCalls: [],
  });
  await sleep(1500);
  await shot('3-done-light');
  await setMode('dark');
  await sleep(1500);
  await shot('4-done-dark');
  const done = await page.evaluate(() => {
    const words = [...document.querySelectorAll('[data-testid="chat-scroll"] p')].find((p) =>
      p.textContent?.includes('Now the signups'),
    );
    const cards = [...document.querySelectorAll('[data-testid="presented-chart"]')];
    return {
      cards: cards.length,
      afterWords: cards.every(
        (c) =>
          words !== undefined &&
          words.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    };
  });
  console.log('  done:', JSON.stringify(done));
  if (PHASE === 'after') {
    check(done.cards === 2, `both charts shown when the turn is done (${done.cards})`);
    check(done.afterWords, 'done, the cards stand after the reply’s words');
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
