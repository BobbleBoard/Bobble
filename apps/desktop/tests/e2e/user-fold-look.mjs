/**
 * A LONG USER MESSAGE, FOLDED (D32, the user 2026-11-26: "show more button on long
 * user messages must show at bottom left of user block rather than right, bottom of
 * user block should be faded out similar to chat scroll fade at top, and no
 * underline w/ or w/o hover, darken text on hover").
 *
 * Two user turns are played into the store (no model): a pasted spec of 40 lines
 * and one long paragraph with no line breaks. Read and shot (the bubble at 2x):
 *   1-folded       — the spec folded: where Show more sits against the bubble,
 *                    its underline, its colour; the text's mask at the bottom;
 *   2-hover        — Show more pointed at: its colour, still no underline;
 *   3-open         — opened: the whole text, Show less at the bottom left;
 *   4-paragraph    — the long paragraph folded the same way;
 *   5-dark         — the folded spec in dark.
 *
 *   TAG=before|after OUT=… node tests/e2e/user-fold-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd32-user-fold'),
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
const PARAGRAPH = Array.from(
  { length: 18 },
  () =>
    'The pipeline needs a check of each original for bugs and a rewrite step that keeps more of the thinking before it scales up.',
).join(' ');

const { page, check, finish } = await launchApp('user-fold-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);

/** The user bubble holding `needle`, as a box. */
const bubbleBox = (needle) =>
  page.evaluate((n) => {
    const b = [...document.querySelectorAll('.pd-msg--user .pd-msg-bubble')].find((el) =>
      (el.textContent ?? '').includes(n),
    );
    if (b === undefined) return null;
    b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, needle);

async function shot(name, needle) {
  await sleep(250);
  const b = await bubbleBox(needle);
  if (b === null) return;
  await sleep(150);
  const r = await bubbleBox(needle);
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: {
      x: Math.max(0, r.x - 24),
      y: Math.max(0, r.y - 16),
      width: r.width + 48,
      height: r.height + 32,
      scale: 2,
    },
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
}

/** The bottom of a bubble taller than the window (scrolled to its end). */
async function shotBottom(name, needle) {
  const r = await page.evaluate((n) => {
    const b = [...document.querySelectorAll('.pd-msg--user .pd-msg-bubble')].find((el) =>
      (el.textContent ?? '').includes(n),
    );
    if (b === undefined) return null;
    b.scrollIntoView({ block: 'end' });
    const box = b.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  }, needle);
  if (r === null) return;
  await sleep(300);
  const bottom = r.y + r.height;
  const h = Math.min(r.height, 360);
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: {
      x: Math.max(0, r.x - 24),
      y: bottom - h,
      width: r.width + 48,
      height: h + 16,
      scale: 2,
    },
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
}

/** The fold, read against its bubble. */
const read = (needle) =>
  page.evaluate((n) => {
    const b = [...document.querySelectorAll('.pd-msg--user .pd-msg-bubble')].find((el) =>
      (el.textContent ?? '').includes(n),
    );
    if (b === undefined) return null;
    const btn = b.querySelector('.pd-usermsg-more');
    const br = b.getBoundingClientRect();
    const r = btn?.getBoundingClientRect();
    const cs = btn ? getComputedStyle(btn) : null;
    const body = b.querySelector('.pd-usermsg-body');
    const mask = body
      ? getComputedStyle(body).maskImage || getComputedStyle(body).webkitMaskImage
      : '';
    // The last line of text that is drawn: how far down the bubble it ends.
    return {
      label: btn?.textContent ?? null,
      fromLeft: r ? Math.round(r.left - br.left) : null,
      fromRight: r ? Math.round(br.right - r.right) : null,
      fromBottom: r ? Math.round(br.bottom - r.bottom) : null,
      belowText: r && body ? Math.round(r.top - body.getBoundingClientRect().bottom) : null,
      underline: cs?.textDecorationLine ?? null,
      color: cs?.color ?? null,
      mask: mask && mask !== 'none' ? mask.slice(0, 60) : null,
      bubble: { w: Math.round(br.width), h: Math.round(br.height) },
    };
  }, needle);

try {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 15_000,
  });
  const t = Date.now() - 120_000;
  await page.evaluate(
    ({ t, spec, paragraph }) =>
      window.__pi_store().setState({
        messages: [
          { kind: 'user', id: 'u1', text: spec, timestamp: t },
          {
            kind: 'assistant',
            id: 'a1',
            timestamp: t + 1000,
            blocks: [{ type: 'text', text: 'I read the plan. Step 1 first.' }],
            stopReason: 'stop',
          },
          { kind: 'user', id: 'u2', text: paragraph, timestamp: t + 2000 },
          {
            kind: 'assistant',
            id: 'a2',
            timestamp: t + 3000,
            blocks: [{ type: 'text', text: 'Agreed: both before scaling.' }],
            stopReason: 'stop',
          },
        ],
      }),
    { t, spec: SPEC, paragraph: PARAGRAPH },
  );
  await sleep(900);
  await page.mouse.move(5, 5);

  const SPEC_KEY = 'Step 1 of the plan';
  const PARA_KEY = 'The pipeline needs a check';
  const r1 = await read(SPEC_KEY);
  console.log('1-folded', JSON.stringify(r1));
  await shot('1-folded', SPEC_KEY);

  await page.locator('.pd-msg-bubble', { hasText: SPEC_KEY }).locator('.pd-usermsg-more').hover();
  await sleep(300);
  const r2 = await read(SPEC_KEY);
  console.log('2-hover', JSON.stringify(r2));
  await shot('2-hover', SPEC_KEY);
  await page.mouse.move(5, 5);

  await page.locator('.pd-msg-bubble', { hasText: SPEC_KEY }).locator('.pd-usermsg-more').click();
  await sleep(400);
  await page.mouse.move(5, 5);
  const r3 = await read(SPEC_KEY);
  console.log('3-open', JSON.stringify(r3));
  await shotBottom('3-open', SPEC_KEY);
  const whole = await page.evaluate(() =>
    [...document.querySelectorAll('.pd-msg--user .pd-msg-bubble')].some((b) =>
      (b.textContent ?? '').includes('40. Step 40'),
    ),
  );
  // Folded again for the dark shot.
  await page.locator('.pd-msg-bubble', { hasText: SPEC_KEY }).locator('.pd-usermsg-more').click();
  await sleep(300);
  await page.mouse.move(5, 5);

  const r4 = await read(PARA_KEY);
  console.log('4-paragraph', JSON.stringify(r4));
  await shot('4-paragraph', PARA_KEY);

  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
  await sleep(300);
  await shot('5-dark', SPEC_KEY);
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));

  if (AFTER) {
    check(r1?.label === 'Show more', 'a long message is folded behind Show more');
    check(
      r1 !== null && r1.fromLeft !== null && r1.fromLeft < r1.fromRight,
      `Show more sits at the bubble's left (${r1?.fromLeft} from left, ${r1?.fromRight} from right)`,
    );
    check(
      // D39 lifts it into the empty leading under the last line (-0.2em), so it can
      // start a few px above the text box's edge; it is still its own line.
      r1 !== null && (r1.belowText ?? -99) >= -4,
      `and below the text, its own line at the bottom (${r1?.belowText}px)`,
    );
    check(r1?.mask !== null, 'the folded text fades out at the bottom');
    check(r1?.underline === 'none' && r2?.underline === 'none', 'no underline, at rest or hovered');
    check(
      r1 !== null && r2 !== null && r1.color !== r2.color,
      `hover changes its colour (${r1?.color} → ${r2?.color})`,
    );
    check(r3?.label === 'Show less' && whole, 'opened, the whole message shows, with Show less');
    check(r3 !== null && r3.mask === null, 'opened, nothing fades');
    check(r3 !== null && r3.fromLeft < r3.fromRight, 'Show less sits at the left too');
    check(r4?.label === 'Show more', 'one long paragraph folds the same way');
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
