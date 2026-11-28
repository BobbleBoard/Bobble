/**
 * THE REPLY'S INFO BUTTON, LOOKED AT (D50, the user 2026-11-27): "remove tok/s in
 * favor of an info button that shows on hover some info, avg prefill speed,
 * decode, time per turn avg, total time, tokens, compacts (only if >0), make the
 * 1 minute ago smaller."
 *
 * No model: a two-step reply with measured windows is put in the thread, a
 * compaction is recorded inside it, and the info button is hovered.
 *
 *   OUT=… node tests/e2e/reply-info-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd50-reply-info');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('reply-info');
const { page, check, finish } = await launchApp('reply-info', {
  env: { HOME: home },
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);
const png = async (name, sel, pad = 16) => {
  const b = await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, sel);
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(b !== null
      ? {
          clip: {
            x: Math.max(0, b.x - pad),
            y: Math.max(0, b.y - pad),
            width: b.width + pad * 2,
            height: b.height + pad * 2,
            scale: 2,
          },
        }
      : {}),
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};

try {
  await page.setViewportSize({ width: 1240, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 20_000,
  });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  const t0 = Date.now() - 90_000;
  const usage = (input, output, cacheRead = 0) => ({
    input,
    output,
    cacheRead,
    cacheWrite: 0,
    totalTokens: input + output + cacheRead,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  });
  await page.evaluate(
    ({ t0, u1, u2 }) => {
      const s = window.__pi_store();
      s.setState({
        session: { cwd: '/w' },
        agent: { ...s.getState().agent, isStreaming: false, compactedAt: [t0 + 9_000] },
        messages: [
          { kind: 'user', id: 'u1', text: 'Count to 120, one a second', timestamp: t0 },
          {
            kind: 'assistant',
            id: 'a1',
            timestamp: t0 + 100,
            blocks: [
              {
                type: 'toolCall',
                id: 'c1',
                name: 'bash',
                arguments: { command: 'for i in $(seq 1 120); do echo tick $i; sleep 1; done' },
              },
            ],
            usage: u1,
            firstTokenAt: t0 + 1_400,
            endedAt: t0 + 3_200,
          },
          {
            kind: 'toolResult',
            id: 'tr1',
            toolCallId: 'c1',
            assistantId: 'a1',
            toolName: 'bash',
            text: 'tick 1\n…\ntick 120',
            isError: false,
            timestamp: t0 + 124_000 - 90_000,
          },
          {
            kind: 'assistant',
            id: 'a2',
            timestamp: t0 + 34_100,
            blocks: [
              {
                type: 'text',
                text: 'The command finished. Its last line was:\n\n```\ntick 120\n```',
              },
            ],
            usage: u2,
            firstTokenAt: t0 + 34_600,
            endedAt: t0 + 36_900,
          },
        ],
      });
    },
    { t0, u1: usage(2480, 96), u2: usage(310, 41, 2560) },
  );
  await sleep(900);
  // The bar shows on the row's hover: rest the pointer on the reply first.
  await page.hover('text=The command finished');
  await sleep(400);
  await png('1-bar', '[data-testid="msg-stats"]', 120);
  const bar = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="msg-stats"]');
    // the time in the SAME bar (a user message's time sits higher up)
    const time = btn?.closest('.pd-msg-action-bar')?.querySelector('.pd-msg-time') ?? null;
    // Where the time's TEXT sits against the icons' centre (D52: "vertically
    // centered with other buttons"): the glyphs' own box, not the element's.
    let offset = null;
    const svg = btn?.querySelector('svg')?.getBoundingClientRect();
    if (time !== null && svg !== undefined) {
      const range = document.createRange();
      range.selectNodeContents(time);
      const r = range.getBoundingClientRect();
      // x-height middle: the text box's middle sits above the visual centre of
      // lowercase letters by about a fifth of the font size
      const fs = Number.parseFloat(getComputedStyle(time).fontSize);
      const ink = r.top + r.height / 2 + fs * 0.12;
      offset = Math.round((ink - (svg.top + svg.height / 2)) * 10) / 10;
    }
    return {
      button: btn !== null,
      speedChip: document.querySelector('[data-testid="msg-speed"]') !== null,
      timeSize: time === null ? null : getComputedStyle(time).fontSize,
      offset,
    };
  });
  // A real pointer path onto the button (Radix opens on pointermove), then wait
  // out the provider's delay.
  const bb = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="msg-stats"]')?.getBoundingClientRect();
    return r === undefined ? null : { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  if (bb !== null) {
    await page.mouse.move(bb.x - 30, bb.y);
    await page.mouse.move(bb.x, bb.y, { steps: 6 });
  }
  await sleep(1600);
  const card = await page.evaluate(
    () => document.querySelector('[data-testid="msg-stats-card"]')?.textContent ?? '',
  );
  await png('2-hover', '[data-testid="msg-stats-card"]', 60);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(OUT, '3-window.png'), Buffer.from(data, 'base64'));
  console.log('bar', JSON.stringify(bar), 'card', card);
  check(bar.button && !bar.speedChip, `an info button, no tok/s chip (${JSON.stringify(bar)})`);
  check(
    bar.timeSize !== null && Number.parseFloat(bar.timeSize) <= 11.5,
    `the time is small (${bar.timeSize})`,
  );
  check(
    bar.offset !== null && Math.abs(bar.offset) <= 0.6,
    `the time sits on the icons' centre line (${bar.offset} px)`,
  );
  for (const want of ['Prefill', 'Decode', 'Per step', 'Total', 'Tokens', 'Compacted']) {
    check(card.includes(want), `the card says ${want} (${card})`);
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
