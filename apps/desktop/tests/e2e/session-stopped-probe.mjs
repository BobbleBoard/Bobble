/**
 * "SESSION STOPPED" — THE RESUME CARD, DRIVEN (chat/SessionStoppedCard.tsx,
 * state/session-stopped.ts).
 *
 * The user (2026-11-22): "I constantly try to resume and it auto pauses again and
 * doesn't actually do anything. If I leave in the middle of a session then it should
 * pause and there should be a 'resume' button prominently at the bottom … 'Session
 * Stopped' … Auto resume on interruptions."
 *
 *   1. A chat whose last reply FAILED (a remote model's dropped connection) opens with
 *      the card — "Session stopped", the reason in words, Resume — and waits.
 *   2. Resume carries the turn on THROUGH THE AGENT: one message goes to pi, drawn as a
 *      quiet "Resumed" line, and the reply streams. The card does not come back.
 *   3. A reply that fails WHILE you are there: the card counts down and resumes by
 *      itself (auto-resume, on by default).
 *   4. A pause the person made reads "Paused", with no auto-resume switch.
 *
 *   node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/session-stopped-probe.mjs
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchApp, probeHome } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');
const mockPi = path.join(repoRoot, 'packages/engine/tools/mock-pi/mock-pi.mjs');
const fixture = path.join(repoRoot, 'packages/engine/tools/mock-pi/fixtures/simple-chat.json');
const RESUME = 'Continue where you left off.';

const home = probeHome('session-stopped');
const file = path.join(home, '.pi', 'agent', 'sessions', 'proj', 'stopped.jsonl');
const line = (o) => JSON.stringify(o);
writeFileSync(
  file,
  [
    line({ type: 'session', version: 3, id: 'sess-stopped', timestamp: 't', cwd: home }),
    line({
      type: 'message',
      id: 'u1',
      parentId: null,
      timestamp: 't',
      message: { role: 'user', content: 'Make a short motion graphic about tides', timestamp: 1 },
    }),
    line({
      type: 'message',
      id: 'a1',
      parentId: 'u1',
      timestamp: 't',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'Starting with a greybox of the tide chart' }],
        stopReason: 'error',
        errorMessage: 'TypeError: fetch failed',
        timestamp: 2,
      },
    }),
  ].join('\n'),
);

const { page, shot, check, finish } = await launchApp('session-stopped', {
  env: { HOME: home, PI_BIN: mockPi, MOCK_PI_FIXTURE: fixture },
});
await page.setViewportSize({ width: 1280, height: 860 });
await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 10_000 });

const card = () =>
  page.evaluate(() => {
    const el = document.querySelector('[data-testid="session-stopped"]');
    if (el === null) return null;
    const composer = document.querySelector('.pd-composer')?.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    return {
      reason: el.getAttribute('data-reason'),
      counting: el.getAttribute('data-counting') === 'true',
      title: el.querySelector('h2')?.textContent ?? '',
      why: el.querySelector('[data-testid="session-stopped-why"]')?.textContent ?? '',
      toggle: el.querySelector('[data-testid="auto-resume-toggle"]') !== null,
      above: composer === undefined ? null : b.bottom <= composer.top,
      widthMatch:
        composer === undefined
          ? null
          : Math.abs(b.left - composer.left) <= 1 && Math.abs(b.right - composer.right) <= 1,
    };
  });
const resumedLines = () =>
  page.evaluate(() => document.querySelectorAll('[data-testid="resumed-line"]').length);

// ── 1. A chat that failed while nobody was looking: the card, and it waits.
await page.click('text=Make a short motion graphic about tides');
await page.waitForSelector('text=Starting with a greybox', { timeout: 8000 });
await page
  .waitForSelector('[data-testid="session-stopped"]', { timeout: 8000 })
  .catch(async (e) => {
    await shot('1-missing');
    console.log(
      'state',
      await page.evaluate(() => {
        const s = window.__pi_store().getState();
        return JSON.stringify({
          paused: s.pausedChat,
          file: s.session?.sessionFile,
          streaming: s.agent.isStreaming,
          inFlight: s.promptInFlight,
          bg: s.bgRun?.sessionFile ?? null,
          tail: s.messages.slice(-2),
        });
      }),
    );
    throw e;
  });
await page.waitForTimeout(400);
await shot('1-opened-stopped');
const c1 = await card();
console.log('opened', JSON.stringify(c1));
check(c1?.title === 'Session stopped', `titled "Session stopped" (got ${c1?.title})`);
check(
  c1?.why.includes('The connection to the model dropped'),
  `says why in words (got "${c1?.why}")`,
);
check(c1?.counting === false, 'an opened chat waits for the person — no countdown');
check(c1?.toggle === true, 'the auto-resume switch is on the card');
check(c1?.above === true, 'above the composer, never over it');
check(
  (await page.$('[data-testid="turn-problem"]')) === null,
  'one card, not two: no "engine was not running" card under the reply',
);
check(c1?.widthMatch === true, "the composer's width");
await page.click('.pd-composer-editor');
await page.keyboard.type('x');
await page.waitForTimeout(150);
check(
  (await page.$('.pd-composer [data-testid="composer-send"]')) !== null &&
    (await page.$('.pd-composer [data-testid="composer-resume"]')) === null,
  'the composer keeps Send (a new message is one Enter away); Resume lives on the card',
);
await page.keyboard.press('Backspace');

// ── 2. Resume goes on through the agent.
await page.click('[data-testid="composer-resume"]');
await page.waitForSelector('[data-testid="resumed-line"]', { timeout: 8000 });
await page
  .waitForFunction(
    () => {
      const s = window.__pi_store().getState();
      return !s.agent.isStreaming && !s.promptInFlight;
    },
    { timeout: 15_000 },
  )
  .catch(() => undefined);
await page.waitForTimeout(2200);
await shot('2-resumed');
const sent = await page.evaluate(
  (resume) =>
    window
      .__pi_store()
      .getState()
      .messages.filter((m) => m.kind === 'user' && m.text === resume).length,
  RESUME,
);
check(sent === 1, `Resume sent one message through the agent (got ${sent})`);
check((await resumedLines()) === 1, 'drawn as one quiet "Resumed" line, not a user bubble');
const bubbles = await page.evaluate(
  (resume) =>
    [...document.querySelectorAll('[data-user-turn]')].filter((el) =>
      (el.textContent ?? '').includes(resume),
    ).length,
  RESUME,
);
check(bubbles === 0, 'the resume words are not shown as something the person said');
check((await card()) === null, 'the card does not come back after a resume that ran');

// ── 3. A reply that fails while you are here: the countdown, then it resumes itself.
await page.evaluate(() => {
  const store = window.__pi_store();
  store.setState((s) => ({ agent: { ...s.agent, isStreaming: true } }));
});
await page.waitForTimeout(100);
await page.evaluate(() => {
  const store = window.__pi_store();
  store.setState((s) => ({
    agent: { ...s.agent, isStreaming: false },
    messages: [
      ...s.messages,
      {
        kind: 'assistant',
        id: 'a-live-fail',
        blocks: [{ type: 'text', text: 'Now the moon layer' }],
        timestamp: Date.now(),
        stopReason: 'error',
        errorMessage: 'TypeError: fetch failed',
        isStreaming: false,
      },
    ],
  }));
});
await page.waitForSelector('[data-testid="session-stopped"][data-counting="true"]', {
  timeout: 6000,
});
await shot('3-auto-resume-countdown');
const c3 = await card();
console.log('live failure', JSON.stringify(c3));
check(c3?.reason === 'interrupted' && c3.counting, 'a live failure counts down to resuming');
check(/Resuming in \ds/.test(c3?.why ?? ''), `the countdown is said (got "${c3?.why}")`);
await page.waitForFunction(
  () => document.querySelectorAll('[data-testid="resumed-line"]').length >= 2,
  undefined,
  { timeout: 8000 },
);
check(true, 'it resumed by itself');
await page.waitForTimeout(2200);
await shot('3b-auto-resumed');

// ── 4. A pause the person made: "Paused", no switch, no countdown.
await page.evaluate((f) => {
  window.__pi_store().setState({
    pausedChat: {
      sessionFile: f,
      userText: 'Make a short motion graphic about tides',
      reason: 'user',
      why: 'You paused this reply. Resume picks it up where it stopped.',
    },
  });
}, file);
await page.waitForSelector('[data-testid="session-stopped"][data-reason="user"]', {
  timeout: 5000,
});
await page.waitForTimeout(300);
await shot('4-paused-by-person');
const c4 = await card();
console.log('paused', JSON.stringify(c4));
check(c4?.title === 'Paused', `a pause the person made reads "Paused" (got ${c4?.title})`);
check(c4?.toggle === false && c4.counting === false, 'no auto-resume for a pause the person made');
await page.click('[data-testid="composer-discard"]');
await page.waitForTimeout(300);
check((await card()) === null, 'dismiss takes the card away');

await finish();
