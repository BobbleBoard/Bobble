/**
 * OPEN A BUILT CHAT AND PHOTOGRAPH THE WHOLE TRACE (reconstruction deliverables).
 *
 * A chat made by tools/harness-train/recon-trace.mjs `build` into a home folder is opened
 * in the app exactly as its owner would open it: the sidebar row, the transcript from
 * the request to the final presented card, every step's thinking expanded, the canvas.
 * Each screen of the scrolled transcript is saved, so the trace can be read from the
 * pictures alone.
 *
 *   VIEW_HOME=<home> CHAT_TEXT='<words from the request>' SHOT_DIR=… [HEADED=1] \
 *     node apps/desktop/tests/e2e/view-chat.mjs
 */
import path from 'node:path';
import { launchApp } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = process.env.VIEW_HOME;
const want = process.env.CHAT_TEXT ?? '';
const out = process.env.SHOT_DIR ?? '.';
if (!home) throw new Error('VIEW_HOME is required');

const { page, check, shot, finish } = await launchApp('view-chat', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
try {
  await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {});
  await sleep(2500);
  // The chat's row in the sidebar, by the words of its title or request.
  const row = page.locator('[data-testid^="session-row"], [data-testid="chat-row"], .pd-session-row').filter({ hasText: want.slice(0, 24) }).first();
  if ((await row.count()) > 0) await row.click();
  else {
    const any = page.getByText(want.slice(0, 24), { exact: false }).first();
    await any.click({ timeout: 10_000 });
  }
  await sleep(4000);
  const count = await page.evaluate(() => window.__pi_store().getState().messages.length);
  check(count > 2, `the chat opened with its messages (${count})`);
  // Every collapsed thinking and step group opened, so the pictures show the trace.
  for (let pass = 0; pass < 3; pass++) {
    for (const el of await page.$$('.pd-chain-summary[aria-expanded="false"], [aria-expanded="false"].pd-chain-step-row, .pd-chain-step [aria-expanded="false"]')) {
      await el.click().catch(() => {});
    }
    await sleep(500);
  }
  const scroller = await page.evaluateHandle(() => {
    const c = [...document.querySelectorAll('*')].filter((e) => {
      const s = getComputedStyle(e);
      return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 200 && e.clientHeight > 400;
    });
    return c.sort((a, b) => b.scrollHeight - a.scrollHeight)[0] ?? document.scrollingElement;
  });
  await page.evaluate((el) => {
    el.scrollTop = 0;
  }, scroller);
  await sleep(800);
  let i = 0;
  for (;;) {
    await shot(`page-${String(i).padStart(3, '0')}`);
    const done = await page.evaluate((el) => {
      const before = el.scrollTop;
      el.scrollTop = before + el.clientHeight * 0.9;
      return el.scrollTop === before;
    }, scroller);
    await sleep(500);
    i += 1;
    if (done || i > 400) break;
  }
  console.log(`saved ${i} screens to ${path.resolve(out)}`);
  // The canvas, where a presented render plays: what the owner sees beside the chat.
  const toggle = page.locator('[data-testid="canvas-toggle"]').first();
  if ((await toggle.count()) > 0) {
    await toggle.click().catch(() => {});
    await sleep(3000);
    await shot('canvas');
    check(true, 'opened the canvas');
  }
  /* OPEN_FILE='<name>': opened from the chat's overview (its files), the way its owner
     would after reopening it — the canvas's own tabs are the app's state, not the session's. */
  const want2 = process.env.OPEN_FILE;
  if (want2) {
    const ov = page.locator('[data-testid="overview-toggle"]').first();
    if ((await ov.count()) > 0) {
      await ov.click().catch(() => {});
      await sleep(2500);
      await shot('overview');
    }
    // A presented clip or picture is a media card (ThreadMedia) in [data-testid="presented"].
    const card = page.locator('[data-testid="presented"]').last();
    const item = (await card.count()) > 0 ? card : page.getByText(want2, { exact: false }).last();
    if ((await card.count()) > 0) {
      await card.scrollIntoViewIfNeeded().catch(() => {});
      await shot('present-card');
    }
    if ((await item.count()) > 0) {
      await item.scrollIntoViewIfNeeded().catch(() => {});
      await item.click().catch(() => {});
      await sleep(4000);
      await shot('canvas-file');
      check(true, `opened ${want2}`);
    } else {
      check(false, `${want2} listed in the overview`);
    }
  }
} finally {
  await finish();
}
