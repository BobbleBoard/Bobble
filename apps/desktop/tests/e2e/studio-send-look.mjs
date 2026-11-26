/**
 * THE STUDIOS' SEND AND THE SIDEBAR'S USER AREA, LOOKED AT (the user, 2026-11-26):
 *  - D29: "send button on studios should be the same as the send button on chats but
 *    with a color highlight where the hover animation usually is" — the Image studio's
 *    prompt row, empty then typed and hovered, beside the chat's own send key;
 *  - D28: "make the bottom left user area not say 'local' and be 60% current height".
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/studio-send-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'studio-send-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, check, finish } = await launchApp('studio-send-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

const box = async (sel) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      w: Math.round(r.width),
      h: Math.round(r.height),
      x: r.x,
      y: r.y,
      bg: cs.backgroundColor,
      key: cs.getPropertyValue('--pd-btn-bg').trim(),
      text: (el.textContent ?? '').trim().slice(0, 60),
    };
  }, sel);

try {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await sleep(800);

  // D28: the user area.
  const row = await box('.pd-sidebar-footer-row');
  const main = await box('[data-testid="profile-button"]');
  console.log('user area', JSON.stringify({ row, main }));
  if (row !== null) {
    await page.screenshot({
      path: path.join(OUT, `${LABEL}-1-user-area.png`),
      clip: { x: 0, y: row.y - 30, width: 280, height: row.h + 50 },
    });
  }

  // The chat's send key, typed, for the comparison.
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type('a fox');
  await sleep(300);
  const chatSend = await box('[data-testid="composer-send"]');
  if (chatSend !== null) {
    await page.hover('[data-testid="composer-send"]');
    await sleep(300);
    await page.screenshot({
      path: path.join(OUT, `${LABEL}-2-chat-send.png`),
      clip: { x: chatSend.x - 120, y: chatSend.y - 16, width: 190, height: chatSend.h + 32 },
    });
  }

  // D29: the Image studio's send, empty, then typed, then hovered.
  await page.evaluate(() => window.__modality_store?.().getState().setView('image'));
  await page.waitForSelector('[data-testid="studio-run"]', { timeout: 15_000 });
  await sleep(800);
  const empty = await box('[data-testid="studio-run"]');
  const prompt = await box('[data-testid="studio-prompt"]');
  const clipFor = (b) => ({ x: b.x - 260, y: b.y - 18, width: 330, height: b.h + 36 });
  if (empty !== null)
    await page.screenshot({
      path: path.join(OUT, `${LABEL}-3-studio-empty.png`),
      clip: clipFor(empty),
    });
  await page.click('[data-testid="studio-prompt"]');
  await page.keyboard.type('a fox in the snow');
  await sleep(300);
  const typed = await box('[data-testid="studio-run"]');
  if (typed !== null)
    await page.screenshot({
      path: path.join(OUT, `${LABEL}-4-studio-typed.png`),
      clip: clipFor(typed),
    });
  await page.hover('[data-testid="studio-run"]');
  await sleep(300);
  const hovered = await box('[data-testid="studio-run"]');
  if (hovered !== null)
    await page.screenshot({
      path: path.join(OUT, `${LABEL}-5-studio-hover.png`),
      clip: clipFor(hovered),
    });
  console.log('chat send', JSON.stringify(chatSend));
  console.log('studio send', JSON.stringify({ empty, typed, hovered, prompt: prompt?.h }));
  if (LABEL === 'after') {
    check(
      main !== null && !/Local/.test(main.text),
      `the user area says no "Local" (${main?.text})`,
    );
    check(
      row !== null && row.h <= 28,
      `the user area is 60% of its height (${row?.h} px row, was 44)`,
    );
    check(
      typed !== null && chatSend !== null && typed.w === chatSend.w && typed.h === chatSend.h,
      `the studio send is the chat's key size (${typed?.w}x${typed?.h} vs ${chatSend?.w}x${chatSend?.h})`,
    );
    check(
      typed !== null && typed.key !== '' && typed.key !== 'transparent',
      `the studio key is lit in the accent (${typed?.key})`,
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
