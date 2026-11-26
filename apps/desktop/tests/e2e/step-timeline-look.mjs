/**
 * THE NAMED-STEP TIMELINE, LOOKED AT (the user, 2026-11-23: "Ran a command / used
 * the browser / read the page" says almost nothing; each working block should name
 * its subtask, "Solving problem 8" → "Solved problem 8", as a timeline of high-level
 * steps that opens into the calls, with a setting for the level and the old view
 * still available).
 *
 * A turn of four named steps is played into the stores (no model): the harness's
 * `harness-steps` status as it publishes it, and the calls under each. One step
 * has a failed command. Shot:
 *   1-live      — while the fourth step runs (the head names it; it is open);
 *   2-done      — the turn over, the chain folded to its head;
 *   3-open      — the chain opened: four named steps;
 *   4-step-open — the failed step opened into its calls;
 *   5-calls     — Settings' "Every call": the flat list as before.
 * Light and dark for 2–4. Build first (the app runs from dist), or point
 * VITE_DEV_SERVER_URL at a renderer build.
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/step-timeline-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'step-timeline-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const now = Date.now() - 6 * 60_000;
let t = now;
const user = {
  kind: 'user',
  id: 'u1',
  text: 'Work through problems 7 and 8 in problems.md and check the answers.',
  timestamp: t,
};
const tc = (id, name, args) => ({ type: 'toolCall', id, name, arguments: args });
const think = (text) => ({ type: 'thinking', thinking: text });
const result = (id, name, text, isError = false) => ({
  kind: 'toolResult',
  id: `tr-${id}`,
  toolCallId: id,
  assistantId: 'a1',
  toolName: name,
  text,
  isError,
  timestamp: (t += 20_000),
});
const blocks = [
  think('Start by reading the problem set.'),
  tc('c1', 'read', { path: 'problems.md' }),
  tc('c2', 'bash', { command: 'ls answers/' }),
  think('Problem 7 is a recurrence; compute the first terms.'),
  tc('c3', 'python', {
    code: 'a=[1,1]\nfor i in range(20): a.append(a[-1]+2*a[-2])\nprint(a[:10])',
  }),
  tc('c4', 'write', {
    path: 'answers/p7.md',
    content: '# Problem 7\n\na(n) = (2^(n+1) + (-1)^n)/3\n',
  }),
  think('Problem 8: the integral needs a substitution.'),
  tc('c5', 'bash', { command: 'python3 check_p8.py --n 200' }),
  tc('c6', 'bash', { command: 'python3 check_p8.py --n 2000' }),
  tc('c7', 'write', { path: 'answers/p8.md', content: '# Problem 8\n\nThe integral is pi/4.\n' }),
  think('Now check both against the key.'),
  tc('c8', 'bash', { command: 'python3 grade.py answers/' }),
];
const results = [
  result(
    'c1',
    'read',
    '# Problems\n\n7. Solve the recurrence a(n) = a(n-1) + 2a(n-2)...\n8. Evaluate the integral...',
  ),
  result('c2', 'bash', 'p1.md\np2.md\np3.md'),
  result('c3', 'python', '[1, 1, 3, 5, 11, 21, 43, 85, 171, 341]'),
  result('c4', 'write', 'Wrote answers/p7.md'),
  result(
    'c5',
    'bash',
    'Traceback (most recent call last):\n  File "check_p8.py", line 4\nZeroDivisionError: division by zero\nCommand exited with code 1',
    true,
  ),
  result('c6', 'bash', 'n=2000  estimate=0.785398  pi/4=0.785398'),
  result('c7', 'write', 'Wrote answers/p8.md'),
];
const steps = [
  {
    id: 'c1',
    doing: 'Reading the problems',
    done: 'Read the problems',
    calls: ['c1', 'c2'],
    source: 'model',
  },
  {
    id: 'c3',
    doing: 'Solving problem 7',
    done: 'Solved problem 7',
    calls: ['c3', 'c4'],
    source: 'model',
  },
  {
    id: 'c5',
    doing: 'Solving problem 8',
    done: 'Solved problem 8',
    calls: ['c5', 'c6', 'c7'],
    source: 'model',
  },
  {
    id: 'c8',
    doing: 'Checking the answers',
    done: 'Checked the answers',
    calls: ['c8'],
    source: 'model',
  },
];

const { page, check, finish } = await launchApp('step-timeline-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const set = (patch) => page.evaluate((p) => window.__pi_store().setState(p), patch);
const setMode = (m) =>
  page.evaluate((mode) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', mode);
  }, m);
const shotChat = async (name) => {
  await sleep(450);
  const box = await page.evaluate(() => {
    const el =
      document
        .querySelector('[data-testid="activity-chain"]')
        ?.closest('.pd-thread-row, [data-message-id], .pd-assistant-group') ??
      document.querySelector('[data-testid="activity-chain"]');
    const r = el?.getBoundingClientRect();
    return r
      ? {
          x: Math.max(0, r.x - 24),
          y: Math.max(0, r.y - 70),
          width: Math.min(820, r.width + 48),
          height: r.height + 110,
        }
      : null;
  });
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-${name}.png`),
    ...(box ? { clip: box } : {}),
  });
};

try {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 20_000,
  });
  await setMode('light');
  const statusOf = (live) => ({
    harness: JSON.stringify({ workspaceRoot: '/w/problems', contextPercent: 22 }),
    'harness-steps': JSON.stringify(live ? steps : steps),
  });

  // 1. Live: the fourth step's command is running.
  await set({ session: { cwd: '/w/problems' }, agent: { isStreaming: true } });
  await set({
    messages: [
      user,
      { kind: 'assistant', id: 'a1', timestamp: now, isStreaming: true, blocks },
      ...results,
    ],
    runningToolCalls: ['c8'],
    toolOutputPartials: { c8: 'grading p7 ... ok\n' },
    extensionStatus: statusOf(true),
  });
  await sleep(900);
  // Open the live chain so its steps show.
  const summary = await page.$('.pd-chain-summary');
  if (summary !== null) await summary.click();
  await sleep(500);
  const live = await page.evaluate(() => ({
    head: document.querySelector('.pd-chain-summary-text')?.textContent ?? null,
    groups: [...document.querySelectorAll('[data-testid="chain-group"]')].map((g) => ({
      label: g.querySelector('.pd-chain-group-label')?.textContent,
      running: g.getAttribute('data-running'),
      open: g.getAttribute('data-open'),
    })),
  }));
  console.log('live', JSON.stringify(live));
  await shotChat('1-live');
  if (LABEL === 'after') {
    check(live.head === 'Checking the answers', `the live head names the step (${live.head})`);
    check(live.groups.length === 4, `four named steps (${live.groups.length})`);
    check(
      live.groups.at(-1)?.running === 'true' && live.groups.at(-1)?.open === 'true',
      'the live step is open',
    );
  }

  // 2. The turn ends.
  await set({
    agent: { isStreaming: false },
    messages: [
      user,
      { kind: 'assistant', id: 'a1', timestamp: now, isStreaming: false, blocks },
      ...results,
      result('c8', 'bash', 'p7 ok\np8 ok\n2/2 correct'),
      {
        kind: 'assistant',
        id: 'a2',
        timestamp: (t += 5000),
        blocks: [
          {
            type: 'text',
            text: 'Both are right: problem 7 is a(n) = (2^(n+1) + (-1)^n)/3 and problem 8 is π/4. The answers are in `answers/`.',
          },
        ],
      },
    ],
    runningToolCalls: [],
    toolOutputPartials: {},
    extensionStatus: statusOf(false),
  });
  await sleep(1200);
  // A finished chain folds itself; make sure it is folded for the head shot.
  const expanded = await page
    .$eval('.pd-chain', (el) => el.getAttribute('data-expanded'))
    .catch(() => null);
  if (expanded === 'true') await page.click('.pd-chain-summary');
  await sleep(400);
  const head = await page.evaluate(
    () => document.querySelector('.pd-chain-summary-text')?.textContent ?? null,
  );
  console.log('done head', head);
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    await shotChat(`2-done-${mode}`);
  }
  if (LABEL === 'after') {
    check(head === 'Read the problems, solved problem 7 and 2 more', `the done head (${head})`);
  }

  // 3. Opened: the named steps.
  await setMode('light');
  await page.click('.pd-chain-summary');
  await sleep(500);
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    await shotChat(`3-open-${mode}`);
  }

  // 4. The failed step opened into its calls.
  await setMode('light');
  const failed = await page.$(
    '[data-testid="chain-group"][data-failed="true"] .pd-chain-group-row',
  );
  if (failed !== null) await failed.click();
  await sleep(500);
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    await shotChat(`4-step-open-${mode}`);
  }
  if (LABEL === 'after') check(failed !== null, 'the step with a failed call is marked');

  // 5. Every call: the old view, from the setting.
  await setMode('light');
  // Through the real setting (persisted by main, which clamps what it does not know).
  await page.evaluate(() => window.__settings_store?.().getState().update({ chainView: 'calls' }));
  await sleep(900);
  const view = await page.evaluate(() => window.__settings_store?.().getState().settings.chainView);
  const flat = await page.evaluate(
    () => document.querySelectorAll('[data-testid="chain-group"]').length,
  );
  console.log('chainView after the update:', view, '· groups in "Every call":', flat);
  if (LABEL === 'after')
    check(view === 'calls' && flat === 0, 'Every call holds and shows the flat list');
  await shotChat('5-calls');
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
