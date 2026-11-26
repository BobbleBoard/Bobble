/**
 * THE HARNESS'S NOTES TO THE MODEL STAY OUT OF THE STEP VIEW (D36, 2026-11-26).
 *
 * Tool results can end with the time stamp the harness adds for the model
 * (`<harness>15:24:44 · 43s since the request</harness>`, packages/harness
 * time/stamps.ts). A real chat that has such results (CHAT=its session file; it is
 * copied into a throwaway home, never into the repo) is opened, its chains and steps
 * expanded, and the page read: the results' own words are there, the stamp is not.
 *
 *   CHAT=…/session.jsonl SEEN='words a shown result holds' TAG=after OUT=… \
 *     node tests/e2e/harness-note-look.mjs
 */
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const CHAT = process.env.CHAT;
if (CHAT === undefined) throw new Error('CHAT=<a session file whose tool results carry stamps>');
const SEEN = process.env.SEEN ?? '';
const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd36-harness-note'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

rmSync(probeHome('harnessnote', { stable: true }), { recursive: true, force: true });
const home = probeHome('harnessnote', { stable: true });
copyFileSync(CHAT, path.join(home, '.pi', 'agent', 'sessions', 'proj', path.basename(CHAT)));

const { page, check, finish } = await launchApp('harness-note-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);

try {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.click('[data-testid^="chat-row-"]', { timeout: 15_000 });
  await page.waitForSelector('.pd-chain', { timeout: 20_000 });
  await sleep(800);
  // Every chain open, every step open.
  for (let round = 0; round < 40; round += 1) {
    const closed = page.locator('.pd-chain [aria-expanded="false"]');
    if ((await closed.count()) === 0) break;
    await closed.first().scrollIntoViewIfNeeded();
    await closed
      .first()
      .click({ timeout: 3000 })
      .catch(() => undefined);
    await sleep(120);
  }
  await sleep(500);
  const read = await page.evaluate((seen) => {
    const text = document.querySelector('[data-testid="chat-scroll"]')?.textContent ?? '';
    const steps = [...document.querySelectorAll('.pd-chain-step')];
    const shown = steps.find((s) => seen !== '' && (s.textContent ?? '').includes(seen));
    shown?.scrollIntoView({ block: 'center' });
    return {
      steps: steps.length,
      tag: text.includes('<harness>') || text.includes('</harness>'),
      stamp: /\d\d:\d\d:\d\d · [0-9hms ]+ since the request/.test(text),
      seen: seen === '' ? null : text.includes(seen),
    };
  }, SEEN);
  console.log('read', JSON.stringify(read));
  await sleep(300);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(OUT, '1-steps.png'), Buffer.from(data, 'base64'));

  check(read.steps > 0, `the chat's steps are drawn (${read.steps})`);
  if (read.seen !== null) check(read.seen, 'a stamped result shows its own words');
  check(!read.tag, 'no raw <harness> tag on the page');
  check(!read.stamp, 'no time stamp in the step view');
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
