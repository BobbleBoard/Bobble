/**
 * SHOW MORE, TIGHTER AND GROWING DOWN (D39 + D40, the user 2026-11-26).
 *
 * D39: "tighten fade out of 'show more' to the end of the text above it, again
 * should be very little buffer, subtle fade effect and then button not as much flat
 * color border between as currently, very little if any."
 * D40: "clicking the show more button should keep the top of the screen visible at
 * the top of the screen and push things down rather than adding extra scroll area
 * at the top when already scrolled to the top."
 *
 * A long pasted plan opens the chat, with enough after it that the thread scrolls.
 * Read: the band between the folded text and Show more, and how clear the fade
 * gets; then, scrolled to the very top, Show more is clicked and the scroll
 * position and the message's top are read again (they must not move); the same
 * with the view scrolled part-way into the message; and Show less keeps its button
 * under the pointer. Shots at 2x of the fold's foot, and of the window before and
 * after the click.
 *
 *   TAG=before|after OUT=… node tests/e2e/fold-tight-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd39-d40-fold'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG === 'after';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SPEC = Array.from(
  { length: 40 },
  (_, i) =>
    `${i + 1}. Step ${i + 1} of the plan: check the target, rewrite the step, and keep the thinking.`,
).join('\n');
const KEY = 'Step 1 of the plan';

const { page, check, finish } = await launchApp('fold-tight-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);

const png = async (name, clip) => {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(clip !== undefined ? { clip: { ...clip, scale: 2 } } : {}),
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};

/** The fold and the thread, as numbers. */
const read = () =>
  page.evaluate((key) => {
    const scroll = document.querySelector('[data-testid="chat-scroll"]');
    const bubble = [...document.querySelectorAll('.pd-msg--user .pd-msg-bubble')].find((el) =>
      (el.textContent ?? '').includes(key),
    );
    if (scroll === null || bubble === undefined) return null;
    const body = bubble.querySelector('.pd-usermsg-body');
    const btn = bubble.querySelector('.pd-usermsg-more');
    const bs = body ? getComputedStyle(body) : null;
    const mask = bs ? bs.maskImage || bs.webkitMaskImage : '';
    const line = bs ? Number.parseFloat(bs.lineHeight) : 0;
    const font = bs ? Number.parseFloat(bs.fontSize) : 0;
    const bodyBox = body?.getBoundingClientRect();
    const btnBox = btn?.getBoundingClientRect();
    const btnFont = btn ? Number.parseFloat(getComputedStyle(btn).fontSize) : 0;
    const btnLine = btn ? Number.parseFloat(getComputedStyle(btn).lineHeight) : 0;
    return {
      label: btn?.textContent ?? null,
      scrollTop: Math.round(scroll.scrollTop),
      bubbleTop: Math.round(bubble.getBoundingClientRect().top),
      btnTop: btnBox ? Math.round(btnBox.top) : null,
      // From the bottom of the last drawn line's letters to the top of the button's.
      // A line's letters fill its font size; the rest of the line height is leading,
      // half above and half below.
      band:
        bodyBox && btnBox
          ? Math.round(btnBox.top + (btnLine - btnFont) / 2 - (bodyBox.bottom - (line - font) / 2))
          : null,
      line: Math.round(line * 10) / 10,
      font,
      // The fade's first stop: how clear the very bottom of the text gets.
      maskStart: mask && mask !== 'none' ? (mask.match(/\(([^)]*)\)/)?.[1] ?? mask) : null,
      mask: mask && mask !== 'none' ? mask.slice(0, 140) : null,
      bubbleBox: (() => {
        const r = bubble.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      })(),
    };
  }, KEY);

try {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 15_000,
  });
  await page.evaluate(() => {
    const llm = window.__llm_store?.();
    if (llm)
      llm.setState((s) => ({ status: { ...s.status, downloadedModelIds: ['probe-model'] } }));
  });
  const t = Date.now() - 600_000;
  await page.evaluate(
    ({ t, spec }) => {
      const messages = [{ kind: 'user', id: 'u0', text: spec, timestamp: t }];
      for (let i = 0; i < 8; i += 1) {
        messages.push({
          kind: 'assistant',
          id: `a${i}`,
          timestamp: t + i * 10 + 5,
          blocks: [
            {
              type: 'text',
              text: `Reply ${i + 1}: I read the plan and will start on step ${i + 1}. It checks the target for bugs and rewrites the step so it keeps more of the thinking before it scales up.`,
            },
          ],
          stopReason: 'stop',
        });
        messages.push({
          kind: 'user',
          id: `u${i + 1}`,
          text: `And step ${i + 2}?`,
          timestamp: t + i * 10 + 8,
        });
      }
      window.__pi_store().setState({ messages });
    },
    { t, spec: SPEC },
  );
  await sleep(900);
  await page.mouse.move(5, 5);

  // D39: the fold's foot.
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="chat-scroll"]');
    if (el) el.scrollTop = 0;
  });
  await sleep(500);
  const folded = await read();
  console.log('folded', JSON.stringify(folded));
  if (folded !== null) {
    const b = folded.bubbleBox;
    await png('1-foot', { x: b.x - 16, y: b.y + b.height - 150, width: b.width + 32, height: 166 });
  }

  // D40 (a): scrolled to the very top, Show more.
  await png('2-top-before');
  const before = await read();
  await page.locator('.pd-msg-bubble', { hasText: KEY }).locator('.pd-usermsg-more').click();
  await sleep(1000);
  await page.mouse.move(5, 5);
  const opened = await read();
  console.log('top', JSON.stringify({ before, opened }));
  await png('3-top-after');

  // Show less: its button stays under the pointer.
  await page.evaluate(() => {
    document.querySelector('.pd-usermsg-more')?.scrollIntoView({ block: 'center' });
  });
  await sleep(400);
  const lessBefore = await read();
  await page.locator('.pd-msg-bubble', { hasText: KEY }).locator('.pd-usermsg-more').click();
  await sleep(1000);
  const lessAfter = await read();
  console.log('less', JSON.stringify({ lessBefore, lessAfter }));

  // D40 (b): scrolled part-way into the message, its top above the screen.
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="chat-scroll"]');
    if (el) el.scrollTop = 120;
  });
  await sleep(300);
  const midBefore = await read();
  await page.locator('.pd-msg-bubble', { hasText: KEY }).locator('.pd-usermsg-more').click();
  await sleep(1000);
  const midAfter = await read();
  console.log('mid', JSON.stringify({ midBefore, midAfter }));

  if (AFTER) {
    check(folded?.label === 'Show more', 'the plan is folded behind Show more');
    check(
      folded !== null && folded.band !== null && folded.band <= 6,
      `next to no band between the text and Show more (${folded?.band}px of ${folded?.line}px lines)`,
    );
    check(
      folded !== null && folded.maskStart !== null && !/^\s*transparent/.test(folded.maskStart),
      `the fade never goes fully clear (${folded?.maskStart})`,
    );
    check(
      before !== null && opened !== null && opened.scrollTop === before.scrollTop,
      `at the top, Show more adds nothing above (scrollTop ${before?.scrollTop} → ${opened?.scrollTop})`,
    );
    check(
      before !== null && opened !== null && Math.abs(opened.bubbleTop - before.bubbleTop) <= 1,
      `the message's top stays put (${before?.bubbleTop} → ${opened?.bubbleTop})`,
    );
    check(opened?.label === 'Show less', 'opened, with Show less');
    check(
      lessBefore !== null &&
        lessAfter !== null &&
        lessBefore.btnTop !== null &&
        lessAfter.btnTop !== null &&
        lessAfter.btnTop >= 0 &&
        (Math.abs(lessAfter.btnTop - lessBefore.btnTop) <= 1 || lessAfter.scrollTop === 0),
      // The plan is the chat's first message: shut, its button can come back only
      // as far as the chat's top allows.
      `Show less keeps its button under the pointer, or as near as the chat's top allows (${lessBefore?.btnTop} → ${lessAfter?.btnTop}, scrollTop ${lessAfter?.scrollTop})`,
    );
    check(
      midBefore !== null &&
        midAfter !== null &&
        Math.abs(midAfter.bubbleTop - midBefore.bubbleTop) <= 1,
      `scrolled into it, opening grows it down (top ${midBefore?.bubbleTop} → ${midAfter?.bubbleTop}, scrollTop ${midBefore?.scrollTop} → ${midAfter?.scrollTop})`,
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
