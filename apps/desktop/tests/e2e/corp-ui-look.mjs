/**
 * THE CORP RUN'S UI, HELD STILL — the four things the user asked for on
 * 2026-10-25, photographed in both themes:
 *
 *  1. the corp chat is never blank: one working row, "Orchestrating", with the
 *     mark, the run's clock and a chevron to the Subagents tab;
 *  2. the sidebar's subchats hang off a tree — a trunk that curves into each
 *     row, the running rows' branches shimmering;
 *  3. the Subagents tab, restyled;
 *  4. a live chain head: the mark on the left, the verb, the turn's clock, the
 *     chevron.
 *
 * No model runs. The corp store and the canvas are fed the same shapes the
 * engine produces (as corp-role-view-probe does); a 70-minute corp run is a poor
 * way to look at a branch's colour. Offscreen, like every probe (harness.mjs).
 *
 *   TAG=before|after node tests/e2e/corp-ui-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'corp-ui-2026-10-25'),
  process.env.TAG ?? 'after',
);
mkdirSync(OUT, { recursive: true });

const home = probeHome('corp-ui-look');
const sessions = path.join(home, '.pi', 'agent', 'sessions', 'proj');
mkdirSync(sessions, { recursive: true });
const l = (o) => JSON.stringify(o);
const ASK = 'Ask the manager to set up a sample Godot game to demo Godot in ~/Desktop/godot-demo.';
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

const { page, check, finish } = await launchApp('corp-ui-look', {
  env: { HOME: home },
  colorScheme: 'dark',
});

const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

try {
  await page.waitForFunction(() => window.__corp_store !== undefined && window.__pi_canvas, {
    timeout: 20_000,
  });
  await page.evaluate(() => window.__pi_theme().setMode('dark'));
  await page.click(`text=${ASK.slice(0, 30)}`);
  await page.waitForTimeout(800);

  await page.evaluate(async (ask) => {
    const listed = await window.piDesktop.invoke('fs:list-sessions', undefined);
    const file = listed.find((s) => s.file.endsWith('corp.jsonl'))?.file ?? listed[0]?.file;
    const pi = window.__pi_store();
    pi.setState({
      session: { ...(pi.getState().session ?? {}), sessionFile: file },
      // Seven minutes into the run, as the user's screenshot was.
      messages: [
        { kind: 'user', id: 'u1', text: ask, images: [], timestamp: Date.now() - 412_000 },
      ],
    });
    const chart = {
      taskId: 't',
      nodes: [
        { id: 'manager', role: 'manager', name: 'Manager', state: 'working' },
        {
          id: 'eng1',
          role: 'engineer',
          name: 'Engineer 1',
          parentId: 'manager',
          state: 'working',
          currentAction: 'Writing scenes/main.tscn',
        },
        {
          id: 'eng2',
          role: 'engineer',
          name: 'Engineer 2',
          parentId: 'manager',
          state: 'done',
        },
        { id: 'eng3', role: 'engineer', name: 'Engineer 3', parentId: 'manager', state: 'idle' },
      ],
      edges: [],
    };
    const corp = window.__corp_store;
    corp.setState({
      taskId: 't',
      corpRunning: true,
      situation: {
        ...(corp.getState().situation ?? {}),
        taskId: 't',
        status: 'working',
        chart,
        artifacts: [],
        activities: [],
        checklist: [],
      },
      nodeTiming: {
        eng1: { startedAt: Date.now() - 410_000 },
        eng2: { workedMs: 95_000, finishedAt: Date.now() - 60_000 },
      },
    });
    // The sidebar's subchats, as syncCorpChildren mirrors them.
    const child = window.__child_store.getState();
    const rows = [
      ['corp:manager', 'Manager', false, 'waiting'],
      ['corp:eng1', 'Engineer 1', true, 'working'],
      ['corp:eng2', 'Engineer 2', false, 'done'],
      ['corp:eng3', 'Engineer 3', false, 'queued'],
    ];
    for (const [id, name, running, word] of rows) {
      child.ensureChild(id, file, name, undefined);
      child.setRunning(id, running);
      child.setStatusLabel(id, word);
    }
    // The Subagents tab, fed the stream the run would feed it.
    const events = [
      { type: 'status', status: 'working' },
      { type: 'org-chart', chart },
      {
        type: 'checklist',
        items: [
          { id: 'c1', label: 'Project and main scene', state: 'in-progress' },
          { id: 'c2', label: 'Player movement', state: 'done' },
          { id: 'c3', label: 'Run it headless and look', state: 'queued' },
        ],
      },
    ];
    const stream = {
      async *[Symbol.asyncIterator]() {
        for (const e of events) yield e;
        await new Promise(() => {});
      },
    };
    window.__pi_canvas().upsertTab('situation:t', {
      kind: 'situation',
      title: 'Subagents',
      situationEvents: stream,
      situationTaskId: 't',
      situationNodeTiming: {
        eng1: { startedAt: Date.now() - 410_000 },
        eng2: { workedMs: 95_000, finishedAt: Date.now() - 60_000 },
      },
    });
  }, ASK);
  await page.waitForTimeout(2500);

  const row = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="corp-chat-working"]');
    return el === null
      ? null
      : {
          text: el.textContent,
          mark: el.querySelector('[data-testid="working-mark"]') !== null,
        };
  });
  check(row !== null, `the corp chat shows a working row: ${JSON.stringify(row)}`);
  check(row?.mark === true, 'the row carries the mark');
  check(/Orchestrating/.test(row?.text ?? ''), 'the row says Orchestrating');
  check(/\d+m \d+s/.test(row?.text ?? ''), 'the row carries the run clock');

  const tree = await page.evaluate(() =>
    [...document.querySelectorAll('.pd-child-row')].map((r) => {
      const b = getComputedStyle(r, '::after');
      return {
        running: r.getAttribute('data-running'),
        branch: b.borderLeftWidth,
        anim: b.animationName,
      };
    }),
  );
  check(tree.length === 4, `four subchat rows: ${JSON.stringify(tree)}`);
  check(
    tree.some((t) => t.running === 'true' && t.anim === 'pd-tree-flow'),
    'the running branch shimmers',
  );
  // The Subagents panel's producing row shimmers too, on the same rules.
  const panelBranch = await page.evaluate(() => {
    const row = document.querySelector('.pd-sitroom-agent[data-generating]');
    if (row === null) return null;
    const b = getComputedStyle(row, '::after');
    return {
      depth: row.getAttribute('data-depth'),
      anim: b.animationName,
      layers: b.backgroundImage.split('linear-gradient').length - 1,
    };
  });
  console.log('panel branch', JSON.stringify(panelBranch));
  check(
    panelBranch?.anim === 'pd-sitroom-tree-flow',
    `the panel's working branch shimmers: ${JSON.stringify(panelBranch)}`,
  );
  await shot('01-corp-chat-dark');
  // The branch shimmer is motion: six frames of each tree, 150 ms apart.
  const side = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="child-rows"]')?.getBoundingClientRect();
    return r === undefined
      ? null
      : { x: r.x - 30, y: r.y - 10, width: r.width + 30, height: r.height + 14 };
  });
  const panel = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="subagent-list"]')?.getBoundingClientRect();
    return r === undefined ? null : { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  for (let i = 0; i < 6; i++) {
    if (side !== null)
      await page.screenshot({ path: path.join(OUT, `tree-side-${i}.png`), clip: side });
    if (panel !== null)
      await page.screenshot({ path: path.join(OUT, `tree-panel-${i}.png`), clip: panel });
    await page.waitForTimeout(150);
  }

  await page.evaluate(() => window.__pi_theme().setMode('light'));
  await page.waitForTimeout(1500);
  await shot('02-corp-chat-light');

  // The ordinary path: the chat's own turn is open inside talk_to_manager, so
  // its chain head is the live row and the corp row stands aside.
  await page.evaluate(() => {
    const st = window.__pi_store().getState();
    window.__pi_store().setState({ agent: { ...st.agent, isStreaming: true } });
  });
  await page.waitForTimeout(500);
  check(
    (await page.$('[data-testid="corp-chat-working"]')) === null,
    'no second live row while the chat turn itself is live',
  );
  await page.evaluate(() => {
    const st = window.__pi_store().getState();
    window.__pi_store().setState({ agent: { ...st.agent, isStreaming: false } });
  });

  // A plain chat's live chain: a command running for a minute and a half.
  await page.evaluate(() => {
    window.__corp_store.setState({ taskId: null, situation: null, corpRunning: false });
    window.__pi_canvas().reset?.();
    const now = Date.now();
    window.__pi_store().setState({
      messages: [
        { kind: 'user', id: 'u2', text: 'run the tests', images: [], timestamp: now - 93_000 },
        {
          kind: 'assistant',
          id: 'a2',
          isStreaming: true,
          timestamp: now - 92_000,
          blocks: [
            { type: 'thinking', thinking: 'The suite is in tests/; run it.' },
            {
              type: 'toolCall',
              id: 'tc1',
              name: 'bash',
              arguments: { command: 'npm test' },
            },
          ],
        },
      ],
      agent: { ...window.__pi_store().getState().agent, isStreaming: true },
      runningToolCalls: ['tc1'],
    });
  });
  await page.waitForTimeout(1500);
  const head = await page.evaluate(() => {
    const el = document.querySelector('.pd-chain-summary');
    return el === null
      ? null
      : {
          text: el.textContent,
          mark: el.querySelector('[data-testid="working-mark"]') !== null,
        };
  });
  check(head?.mark === true, `the live chain head carries the mark: ${JSON.stringify(head)}`);
  check(/\dm \d+s/.test(head?.text ?? ''), 'the live chain head carries the clock');
  await shot('03-live-chain-light');
  await page.evaluate(() => window.__pi_theme().setMode('dark'));
  await page.waitForTimeout(1200);
  await shot('04-live-chain-dark');
} finally {
  await finish();
}
