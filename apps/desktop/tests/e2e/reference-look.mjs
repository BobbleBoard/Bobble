/**
 * HIGHLIGHT TO REFERENCE, LOOKED AT (D21, the user 2026-11-26): select words in a
 * message → a small "Reference" button over them → the passage in the composer as a
 * card → the card opened above the input to reply to it → sent, the passage on the
 * sent message as the same card.
 *
 * A reply is played into the store (no model). Shot:
 *   1-selection — a sentence selected, the button over it;
 *   2-chip      — Reference pressed: the card in the composer;
 *   3-reply     — the card opened: the passage over "Reply to this passage";
 *   4-sent      — a reply typed and sent: the card on the sent message (a send is
 *                 refused without a model, so the sent turn is played in from the
 *                 body the composer built).
 * Light, then dark for 3.
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/reference-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'reference-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PASSAGE =
  'Before scaling up, the pipeline needs two things: a check of each target’s original for bugs, and a rewrite step that keeps more of the thinking.';

const { page, check, finish } = await launchApp('reference-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

try {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 15_000,
  });
  const t = Date.now() - 60_000;
  await page.evaluate(
    ({ t, passage }) =>
      window.__pi_store().setState({
        messages: [
          { kind: 'user', id: 'u1', text: 'Where does the training pipeline stand?', timestamp: t },
          {
            kind: 'assistant',
            id: 'a1',
            timestamp: t + 1000,
            blocks: [
              {
                type: 'text',
                text: `Three of the five targets are installed and checked.\n\n${passage}\n\nThe grid and scale transitions are the next two.`,
              },
            ],
            stopReason: 'stop',
          },
        ],
      }),
    { t, passage: PASSAGE },
  );
  await sleep(800);

  // 1. Select the sentence, as a drag would leave it, and let go.
  const selected = await page.evaluate((passage) => {
    const paras = [...document.querySelectorAll('[data-testid="chat-scroll"] .pd-msg p')];
    const p = paras.find((el) => (el.textContent ?? '').includes(passage.slice(0, 30)));
    if (p === undefined) return null;
    const range = document.createRange();
    range.selectNodeContents(p);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return sel?.toString() ?? null;
  }, PASSAGE);
  check(selected !== null, 'the passage is in the thread and selected');
  await sleep(400);
  const btn = await page.$('[data-testid="selection-reference"]');
  check(btn !== null, 'a Reference button stands over the selection');
  await page.screenshot({ path: path.join(OUT, `${LABEL}-1-selection.png`) });
  if (btn === null) throw new Error('no Reference button');
  const geo = await page.evaluate(() => {
    const b = document
      .querySelector('[data-testid="selection-reference"]')
      ?.getBoundingClientRect();
    const r = window.getSelection()?.getRangeAt(0).getBoundingClientRect();
    return b && r
      ? { btnBottom: b.bottom, selTop: r.top, btnMid: b.x + b.width / 2, selMid: r.x + r.width / 2 }
      : null;
  });
  console.log('button vs selection', JSON.stringify(geo));
  check(geo !== null && geo.btnBottom <= geo.selTop + 1, 'the button stands above the selection');

  // 2. Reference.
  await btn.click();
  await sleep(500);
  const chip = await page.evaluate(() => ({
    chips: document.querySelectorAll(
      '[data-testid="composer-attachments"] [data-testid="quote-chip"]',
    ).length,
    selection: window.getSelection()?.toString() ?? '',
    button: document.querySelector('[data-testid="selection-reference"]') !== null,
  }));
  console.log('after Reference', JSON.stringify(chip));
  check(
    chip.chips === 1 && !chip.button,
    'the passage is a card in the composer and the button is gone',
  );
  const composer = await page.locator('.pd-composer').first().boundingBox();
  const around = composer
    ? {
        x: composer.x - 20,
        y: composer.y - 40,
        width: composer.width + 40,
        height: composer.height + 60,
      }
    : undefined;
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-2-chip.png`),
    ...(around ? { clip: around } : {}),
  });

  // 3. Open it to reply.
  await page.click('[data-testid="quote-chip"] button.pd-qcard-face');
  await sleep(400);
  await page.keyboard.type('Which of the two comes first?');
  await sleep(300);
  const reply = await page.evaluate(() => ({
    open: document.querySelector('[data-testid="quote-reply"]') !== null,
  }));
  check(reply.open, 'the passage opens above the input to reply to it');
  const c3 = await page.locator('.pd-composer').first().boundingBox();
  const around3 = c3
    ? { x: c3.x - 20, y: c3.y - 40, width: c3.width + 40, height: c3.height + 60 }
    : undefined;
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-3-reply.png`),
    ...(around3 ? { clip: around3 } : {}),
  });
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
  await sleep(300);
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-3-reply-dark.png`),
    ...(around3 ? { clip: around3 } : {}),
  });
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
  // The empty placeholder while open.
  await page.keyboard.press('Meta+A');
  await page.keyboard.press('Backspace');
  await sleep(200);
  const ph = await page.evaluate(
    () => document.querySelector('.pd-composer-placeholder')?.textContent ?? null,
  );
  console.log('placeholder', ph);
  check(ph === 'Reply to this passage…', `the input says Reply to this passage (${ph})`);
  await page.keyboard.type('Which of the two comes first?');

  // 4. Sent, and that turn on screen.
  await page.keyboard.press('Enter');
  await sleep(1500);
  const sent = await page.evaluate(() => {
    const msgs = window.__pi_store().getState().messages;
    const u = [...msgs].reverse().find((m) => m.kind === 'user');
    return { text: u?.text ?? null, agentText: u?.agentText ?? null, n: msgs.length };
  });
  console.log('sent', JSON.stringify(sent));
  const t2 = Date.now();
  if (sent.agentText === null || !sent.agentText.includes('Referring to this passage:')) {
    // No model: play the turn in from the body the composer builds.
    await page.evaluate(
      ({ t2, passage }) => {
        const s = window.__pi_store();
        const quote = `Referring to this passage:\n> ${passage}`;
        s.setState({
          messages: [
            ...s.getState().messages.filter((m) => m.id !== 'u2'),
            {
              kind: 'user',
              id: 'u2',
              text: 'Which of the two comes first?',
              agentText: `${quote}\n\nWhich of the two comes first?`,
              timestamp: t2,
            },
          ],
        });
      },
      { t2, passage: PASSAGE },
    );
    await sleep(600);
  }
  const sentCard = await page.evaluate(() => {
    const cards = document.querySelectorAll(
      '[data-testid="user-attachments"] [data-testid="quote-chip"]',
    );
    const last = cards[cards.length - 1];
    last?.scrollIntoView({ block: 'center' });
    return cards.length;
  });
  await sleep(400);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-4-sent.png`) });
  check(sentCard >= 1, 'the sent message carries the passage as its card');
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
