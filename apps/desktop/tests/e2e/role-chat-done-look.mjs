/**
 * A CORP ROLE'S CHAT, MID-TURN (the user, 2026-10-25, on a role's sidebar chat:
 * "Thinking... 29882379m 19s" — "1. that time is wrong, 2. thinking blocks …
 * show a 'done' w/ checkmark at the bottom, and yet then come back to being
 * generating … a block is either still in progress or it's done").
 *
 * The role's chat is fed exactly what the corp bridge produced for it on the
 * old build: messages stamped `timestamp: 0`, and between two steps (a command
 * finished, the next request not yet streaming) a last turn with no message
 * streaming, while the role is still working. Two moments, each shot with the
 * chain opened:
 *
 *  A. mid-thought — the head's clock must be a real clock, not the time since 1970;
 *  B. between steps — the role is working, so no "Done" under the chain.
 *
 * Hidden window, no model.
 *
 *   TAG=before|after node tests/e2e/role-chat-done-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'role-chat-done-2026-10-25'),
  process.env.TAG ?? 'after',
);
mkdirSync(OUT, { recursive: true });

const home = probeHome('role-chat-done-look');
const sessions = path.join(home, '.pi', 'agent', 'sessions', 'proj');
mkdirSync(sessions, { recursive: true });
const ASK = 'Make me a desktop tool that loads the orders export.';
const l = (o) => JSON.stringify(o);
writeFileSync(
  path.join(sessions, 'corp.jsonl'),
  [
    l({ type: 'session', version: 3, id: 'sess-corp', timestamp: 't', cwd: '/tmp' }),
    l({
      type: 'message',
      id: 'u1',
      parentId: null,
      timestamp: 't',
      message: { role: 'user', content: ASK, timestamp: 1 },
    }),
  ].join('\n'),
);

const { page, check, finish } = await launchApp('role-chat-done-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  colorScheme: 'dark',
});

const ID = 'corp:eng1';
const BRIEF = 'Build the loader: read orders_export.csv and show its rows.';

/** Put the role's chat in the given state, as the old bridge left it. */
const feed = (phase) =>
  page.evaluate(
    ({ phase, id, brief }) => {
      const child = window.__child_store.getState();
      const thinking = {
        type: 'thinking',
        thinking: 'The file has mixed date formats; parse each row before summing.',
      };
      const call = {
        type: 'toolCall',
        id: `${id}:t:turn:c1`,
        name: 'bash',
        arguments: { detail: 'python3 loader.py --check' },
      };
      const turn =
        phase === 'thinking'
          ? { blocks: [thinking], isStreaming: true }
          : { blocks: [thinking, call], isStreaming: false };
      const messages = [
        { kind: 'user', id: `${id}:brief:0`, text: brief, timestamp: 0 },
        { kind: 'assistant', id: `${id}:t:turn`, timestamp: 0, ...turn },
        ...(phase === 'between'
          ? [
              {
                kind: 'toolResult',
                id: `tr-${id}:t:turn:c1`,
                toolCallId: `${id}:t:turn:c1`,
                assistantId: `${id}:t:turn`,
                toolName: 'bash',
                text: 'loaded 273 rows, 12 duplicates',
                isError: false,
                timestamp: 0,
              },
            ]
          : []),
      ];
      child.replaceMessages(id, messages);
      child.setRunning(id, true);
      child.setStatusLabel(id, 'working');
    },
    { phase, id: ID, brief: BRIEF },
  );

/** Open the chain under the role's turn and read its head and foot. */
const read = async () => {
  await page.evaluate(() => {
    const chain = document.querySelector('[data-testid="child-chat-view"] .pd-chain');
    const btn = chain?.querySelector('.pd-chain-summary');
    if (btn !== null && btn !== undefined && chain?.getAttribute('data-expanded') !== 'true') {
      btn.click();
    }
  });
  await page.waitForTimeout(1500);
  return page.evaluate(() => {
    const view = document.querySelector('[data-testid="child-chat-view"]');
    const chain = view?.querySelector('.pd-chain');
    return {
      head: chain?.querySelector('.pd-chain-summary')?.textContent ?? null,
      clock: chain?.querySelector('.pd-chain-summary-clock')?.textContent ?? null,
      done: chain?.querySelector('.pd-chain-done') !== null && chain !== undefined,
      expanded: chain?.getAttribute('data-expanded') ?? null,
    };
  });
};

try {
  await page.waitForFunction(() => window.__child_store !== undefined, { timeout: 20_000 });
  await page.evaluate(() => window.__pi_theme?.().setMode('dark'));
  await page.click(`text=${ASK.slice(0, 30)}`);
  await page.waitForTimeout(800);
  await page.evaluate((id) => {
    const listed = window.__pi_store().getState().session?.sessionFile ?? '';
    const child = window.__child_store.getState();
    child.ensureChild(id, listed, 'Engineer 1', undefined);
    child.setViewedChild(id);
  }, ID);
  await page.waitForSelector('[data-testid="child-chat-view"]', { timeout: 10_000 });

  // A. Mid-thought. The clock needs two seconds before it shows at all.
  await feed('thinking');
  await page.waitForTimeout(2500);
  const a = await read();
  console.log('mid-thought', JSON.stringify(a));
  await page.screenshot({ path: path.join(OUT, '01-mid-thought.png') });
  const minutes = Number(/(\d+)m/.exec(a.clock ?? '')?.[1] ?? 0);
  check(a.clock !== null, `the live head carries a clock: ${JSON.stringify(a)}`);
  check(minutes < 5, `the clock counts this turn, not since 1970: ${a.clock}`);
  // "no '...' on the thinking text" (the user, 2026-10-25).
  check(!/…|\.\.\./.test(a.head ?? ''), `no ellipsis on the live head: ${a.head}`);

  // B. Between two steps: the command is back, the next request not streaming.
  await feed('between');
  await page.waitForTimeout(1500);
  const b = await read();
  console.log('between steps', JSON.stringify(b));
  await page.screenshot({ path: path.join(OUT, '02-between-steps.png') });
  check(!b.done, `no "Done" while the role is still working: ${JSON.stringify(b)}`);
  // "it can't go to a past tense verb until it's totally done".
  check(/^Working/.test(b.head ?? ''), `present tense between steps: ${b.head}`);

  // C. The role stops: now it is done, and says so.
  await page.evaluate((id) => window.__child_store.getState().setRunning(id, false), ID);
  await page.waitForTimeout(1500);
  const c = await read();
  console.log('stopped', JSON.stringify(c));
  await page.screenshot({ path: path.join(OUT, '03-stopped.png') });
  // D. A chat opened late: its turn began 5 min ago, its command 3 min ago (the
  //    times the corp bridge now carries). The clocks must say so on first view.
  const LATE = 'corp:eng2';
  await page.evaluate(
    ({ id, file }) => {
      const child = window.__child_store.getState();
      child.ensureChild(id, file, 'Engineer 2', undefined);
      const turnAt = Date.now() - 300_000;
      child.replaceMessages(id, [
        { kind: 'user', id: `${id}:brief:0`, text: 'Check the totals.', timestamp: turnAt },
        {
          kind: 'assistant',
          id: `${id}:t:turn`,
          timestamp: turnAt,
          isStreaming: true,
          blocks: [
            {
              type: 'toolCall',
              id: `${id}:t:turn:c1`,
              name: 'bash',
              arguments: { detail: 'python3 main.py --check', __startedAt: Date.now() - 180_000 },
            },
          ],
        },
      ]);
      child.setRunning(id, true);
      // What the store now knows: this call is executing (absent on the old build).
      child.setRunningToolCalls?.(id, [`${id}:t:turn:c1`]);
      child.setViewedChild(id);
    },
    {
      id: LATE,
      file: await page.evaluate(() => window.__pi_store().getState().session?.sessionFile ?? ''),
    },
  );
  await page.waitForTimeout(1200);
  const d = await read();
  const stepClock = await page.evaluate(
    () =>
      document.querySelector('[data-testid="child-chat-view"] .pd-chain-step-elapsed')
        ?.textContent ?? null,
  );
  console.log('opened late', JSON.stringify({ ...d, stepClock }));
  await page.screenshot({ path: path.join(OUT, '04-opened-late.png') });
  check(/^[45]m/.test(d.clock ?? ''), `the turn's clock on first view: ${d.clock}`);
  check(/^[23]m/.test(stepClock ?? ''), `the command's clock on first view: ${stepClock}`);
  writeFileSync(path.join(OUT, 'read.json'), JSON.stringify({ a, b, c, d, stepClock }, null, 1));
} finally {
  await finish();
}
