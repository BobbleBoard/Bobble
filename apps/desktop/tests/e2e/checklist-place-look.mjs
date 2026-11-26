/**
 * THE CHECKLIST'S PLACE, LOOKED AT (the user, 2026-11-23: pin it just above the
 * latest working block with no big header; closed with its X, "Step N of M" at the
 * top right of the overview and the checklist in that panel).
 *
 * A turn at work on a four-item plan is played into the stores (no model): the
 * harness status carries the plan, the thread an earlier finished turn and the
 * live one. Shot:
 *   1-inline     — the list just above the live working block;
 *   2-closed     — after its X: the top bar's "Step 2 of 4", overview closed;
 *   3-overview   — the overview open: the Steps card first, its readout top right;
 *   4-back       — "Show in chat" puts it back above the working block.
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/checklist-place-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'checklist-place-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const now = Date.now() - 90_000;
const plan = [
  { id: 'p1', text: 'Read the problem set', status: 'done' },
  { id: 'p2', text: 'Solve problem 7', status: 'in_progress' },
  { id: 'p3', text: 'Solve problem 8', status: 'pending' },
  { id: 'p4', text: 'Check both answers', status: 'pending' },
];
const messages = [
  { kind: 'user', id: 'u0', text: 'What is in problems.md?', timestamp: now - 60_000 },
  {
    kind: 'assistant',
    id: 'a0',
    timestamp: now - 59_000,
    blocks: [{ type: 'toolCall', id: 'c0', name: 'read', arguments: { path: 'problems.md' } }],
  },
  {
    kind: 'toolResult',
    id: 'tr-c0',
    toolCallId: 'c0',
    toolName: 'read',
    text: '7. ...\n8. ...',
    isError: false,
    timestamp: now - 58_000,
  },
  {
    kind: 'assistant',
    id: 'a0b',
    timestamp: now - 57_000,
    blocks: [{ type: 'text', text: 'Two problems: a recurrence (7) and an integral (8).' }],
  },
  { kind: 'user', id: 'u1', text: 'Solve both and check the answers.', timestamp: now },
  {
    kind: 'assistant',
    id: 'a1',
    timestamp: now + 1000,
    isStreaming: true,
    blocks: [
      { type: 'toolCall', id: 'c1', name: 'update_plan', arguments: { plan } },
      { type: 'thinking', thinking: 'Problem 7 is a recurrence; compute the first terms.' },
      { type: 'toolCall', id: 'c2', name: 'bash', arguments: { command: 'python3 p7.py' } },
    ],
  },
  {
    kind: 'toolResult',
    id: 'tr-c1',
    toolCallId: 'c1',
    toolName: 'update_plan',
    text: 'Plan updated',
    isError: false,
    timestamp: now + 2000,
  },
];

const { page, check, finish } = await launchApp('checklist-place-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const set = (patch) => page.evaluate((p) => window.__pi_store().setState(p), patch);
const shot = async (name) => {
  await sleep(450);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-${name}.png`) });
};

try {
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 20_000,
  });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await set({
    session: { cwd: '/w/problems', sessionFile: '/tmp/probe-checklist.jsonl' },
    agent: { isStreaming: true },
  });
  await set({
    messages,
    runningToolCalls: ['c2'],
    extensionStatus: {
      harness: JSON.stringify({
        workspaceRoot: '/w/problems',
        plan,
        planTitle: 'Problems',
        contextPercent: 18,
      }),
    },
  });
  await sleep(1200);
  const where = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="inline-checklist"]');
    const chains = [...document.querySelectorAll('[data-testid="activity-chain"]')];
    const live = chains.at(-1);
    if (list === null || live === undefined) return { list: list !== null, chains: chains.length };
    const a = list.getBoundingClientRect();
    const b = live.getBoundingClientRect();
    return {
      list: true,
      chains: chains.length,
      gap: Math.round(b.top - a.bottom),
      above: a.bottom <= b.top + 1,
    };
  });
  console.log('inline', JSON.stringify(where));
  await shot('1-inline');
  if (LABEL === 'after') {
    check(
      where.list === true && where.above === true && where.gap < 24,
      `the list sits just above the latest working block (${JSON.stringify(where)})`,
    );
    check(
      (await page.$('[data-testid="harness-checklist"]')) === null,
      'no pinned panel above the thread',
    );
  }

  if (LABEL === 'after') {
    await page.click('[data-testid="inline-checklist-close"]');
    await sleep(500);
    const readout = await page.evaluate(
      () => document.querySelector('[data-testid="steps-readout"]')?.textContent ?? null,
    );
    console.log('readout', readout);
    await shot('2-closed');
    check(readout === 'Step 2 of 4', `the top bar says where the plan stands (${readout})`);
    check((await page.$('[data-testid="inline-checklist"]')) === null, 'the inline list is gone');

    await page.click('[data-testid="steps-readout"]');
    await sleep(900);
    const card = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="overview-steps"]');
      const first = document.querySelector('.pd-overview-scroll')?.firstElementChild;
      return {
        meta: c?.querySelector('.pd-overview-card-meta')?.textContent ?? null,
        first: first?.getAttribute('data-testid') ?? null,
        items: c?.querySelectorAll('.pd-task-item').length ?? 0,
      };
    });
    console.log('overview', JSON.stringify(card));
    await shot('3-overview');
    check(
      card.meta === 'Step 2 of 4' && card.first === 'overview-steps' && card.items === 4,
      'the Steps card leads the overview',
    );

    await page.click('[data-testid="overview-steps-back"]');
    await sleep(600);
    await shot('4-back');
    check(
      (await page.$('[data-testid="inline-checklist"]')) !== null,
      '"Show in chat" brings it back',
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
