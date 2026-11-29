/**
 * The thread's wait indicator, looked at (the user, 2026-11-29: "the 'working'
 * timer also is useless as nothing is happening, it indicates nothing and worse
 * yet it blinks and resets the timer"). No model:
 *   1. a send with nothing reported: no ring at all, then — after 15 s — the one
 *      still line "No answer from the model yet" (no clock);
 *   2. a send whose prompt is being read (a real %): the ring, and its clock does
 *      NOT start again, nor the ring vanish, when the turn drops out of
 *      "processing" for a moment (pi trying the request again).
 *
 *   OUT=… node tests/e2e/ring-hold-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd65-instant-reply');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish } = await launchApp('ring-hold', {
  env: { HOME: probeHome('ring-hold'), PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);
const shot = async (name) => {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};
try {
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 20_000,
  });
  // Keep the mock's state sync from undoing the turn we set up.
  await page.evaluate(() => {
    const s = window.__pi_store();
    window.__want = null;
    s.subscribe((st) => {
      const w = window.__want;
      if (w !== null && st.promptInFlight !== w) s.setState({ promptInFlight: w });
    });
  });
  const turn = (id, text) =>
    page.evaluate(
      ({ id, text }) => {
        window.__want = true;
        window.__pi_store().setState({
          session: { cwd: '/w' },
          promptInFlight: true,
          messages: [{ kind: 'user', id, text, timestamp: Date.now() }],
        });
      },
      { id, text },
    );
  const look = () =>
    page.evaluate(() => ({
      ring: document.querySelector('[data-testid="thread-processing"]')?.textContent ?? null,
      quiet: document.querySelector('[data-testid="thread-no-answer"]')?.textContent ?? null,
    }));

  /* 1. Nothing reported. */
  await turn('u1', 'hello?');
  await sleep(2000);
  const early = await look();
  console.log('2 s, nothing reported:', JSON.stringify(early));
  check(early.ring === null && early.quiet === null, 'no ring and no words while nothing is reported');
  await sleep(14_500);
  const late = await look();
  console.log('16.5 s:', JSON.stringify(late));
  check(late.quiet === 'No answer from the model yet' && late.ring === null, 'after 15 s: one still line, no ring');
  check(!/\d+(\.\d)?s/.test(late.quiet ?? ''), 'the line carries no clock');
  await shot('ring-1-no-answer');

  /* 2. A real read, with drops. */
  await page.evaluate(() => {
    window.__want = null;
    window.__pi_store().setState({ promptInFlight: false, messages: [] });
  });
  await sleep(800);
  await turn('u2', 'summarise the notes');
  await page.evaluate(() => {
    const s = window.__pi_store();
    s.setState({ extensionStatus: { ...s.getState().extensionStatus, 'harness-prefill': '37' } });
  });
  await sleep(2500);
  const before = await look();
  console.log('reading:', JSON.stringify(before));
  check(before.ring !== null && /37%/.test(before.ring), `the ring shows the real read (${before.ring})`);
  const secs = (t) => Number(/·\s*([\d.]+)s/.exec(t ?? '')?.[1] ?? Number.NaN);
  // Watch every frame through three short drops.
  await page.evaluate(() => {
    window.__ringLog = [];
    const tick = () => {
      window.__ringLog.push(document.querySelector('[data-testid="thread-processing"]') !== null);
      if (!window.__ringStop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => {
      window.__want = false;
      window.__pi_store().setState({ promptInFlight: false });
    });
    await sleep(350);
    await page.evaluate(() => {
      window.__want = true;
      window.__pi_store().setState({ promptInFlight: true });
    });
    await sleep(500);
  }
  const frames = await page.evaluate(() => {
    window.__ringStop = true;
    return window.__ringLog;
  });
  const after = await look();
  console.log('after three drops:', JSON.stringify(after), `frames without the ring: ${frames.filter((x) => !x).length}/${frames.length}`);
  check(frames.every(Boolean), 'the ring never left the screen through the drops');
  check(secs(after.ring) > secs(before.ring), `its clock went on (${secs(before.ring)}s → ${secs(after.ring)}s)`);
  await shot('ring-2-reading-held');
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
