/**
 * THE THREAD MEETS THE COMPOSER (D35, the user 2026-11-26, a shot of a reply cut off
 * a strip above the composer: "there shouldn't be this little buffer background
 * color block, between bottom and cut off of chat area, it should just be fading out
 * on the composer itself, keep the (extremely subtle and short) fade out though,
 * not hard cut off").
 *
 * A long thread played in (no model), scrolled off the bottom so the foot fade is
 * on. Read: the gap between the thread's scroll box and the composer card's top
 * edge, and how deep the foot fade is. Shot at 2x round the composer's top edge,
 * light and dark.
 *
 *   TAG=before|after OUT=… node tests/e2e/composer-foot-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ??
    path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd35-composer-foot'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG === 'after';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, check, finish } = await launchApp('composer-foot-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);

const read = () =>
  page.evaluate(() => {
    const scroll = document.querySelector('[data-testid="chat-scroll"]');
    const card = document.querySelector('.pd-composer');
    if (scroll === null || card === null) return null;
    const s = scroll.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const cs = getComputedStyle(scroll);
    return {
      gap: Math.round((c.top - s.bottom) * 10) / 10,
      // The foot's own depth; --pd-fade-end eases to 0 over the last 8% of the scroll.
      foot: cs.getPropertyValue('--pd-fade-foot').trim(),
      end: cs.getPropertyValue('--pd-fade-end').trim(),
      mask: (cs.maskImage || cs.webkitMaskImage || '').slice(0, 80),
      scrollBottom: Math.round(s.bottom),
      cardTop: Math.round(c.top),
    };
  });

async function shot(name) {
  const c = await page.locator('.pd-composer').first().boundingBox();
  if (c === null) return;
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: c.x - 40, y: c.y - 110, width: c.width + 80, height: 170, scale: 2 },
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
}

try {
  await page.setViewportSize({ width: 1200, height: 820 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 15_000,
  });
  // A model on this Mac, so the Download card does not sit between the two.
  await page.evaluate(() => {
    const llm = window.__llm_store?.();
    if (llm)
      llm.setState((s) => ({ status: { ...s.status, downloadedModelIds: ['probe-model'] } }));
  });
  const t = Date.now() - 600_000;
  await page.evaluate((t) => {
    const messages = [];
    for (let i = 0; i < 14; i += 1) {
      messages.push({
        kind: 'user',
        id: `u${i}`,
        text: `Question ${i + 1}: how does step ${i + 1} go?`,
        timestamp: t + i * 10,
      });
      messages.push({
        kind: 'assistant',
        id: `a${i}`,
        timestamp: t + i * 10 + 5,
        blocks: [
          {
            type: 'text',
            text: `Step ${i + 1} reads the target, checks it for bugs, and rewrites the step so it keeps more of the thinking. The visual language is clear: a dense dot-halftone field over light pools, cream headlines, and real mocks.`,
          },
        ],
        stopReason: 'stop',
      });
    }
    window.__pi_store().setState({ messages });
  }, t);
  await sleep(900);
  // Mid-thread, so the foot fade is on at its full depth.
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="chat-scroll"]');
    if (el) el.scrollTop = Math.max(0, (el.scrollHeight - el.clientHeight) / 2);
  });
  await sleep(500);
  const r = await read();
  console.log('foot', JSON.stringify(r));
  await shot('1-light');
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
  await sleep(300);
  await shot('2-dark');
  if (AFTER) {
    check(
      r !== null && Math.abs(r.gap) <= 1,
      `the thread runs to the composer's edge (gap ${r?.gap}px)`,
    );
    check(r !== null && r.foot === '8px', `the foot fade is short (${r?.foot})`);
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
