/**
 * BACKGROUND TASKS, LOOKED AT (the user, 2026-11-27): "change subagents in the
 * canvas to 'background tasks' showing shell commands and such running in the
 * background as well as others … add a dedicated button", and "display them
 * compact but with good info and easy stop and view buttons with core info".
 *
 * No model: the harness payloads are injected as the harness would publish them
 * (`harness-jobs`, `harness-subagents`) — a command waiting at a prompt, a dev
 * server, a build past its clock, a passed test run, a crashed script, a tail the
 * person stopped; a subagent at work, one queued, one done. Then a chat whose
 * command is still running (the "Run in background" button), and the row a
 * command leaves when it moves to the background.
 *
 * Shots (Bobble flavor, light, 1240×860; 2x crops):
 *   1-panel       the window with the panel
 *   c-panel       the panel
 *   2-open        a server unfolded: its output, where it runs, Open full log
 *   3-button      a running command with "Run in background" under it
 *   4-moved       the row it leaves once it is a job
 *   5-dark        the panel, dark
 *   6-empty       the panel with nothing in the background
 *
 *   TAG=before|after OUT=… node tests/e2e/background-tasks-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ??
    path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd43-background-tasks'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG === 'after';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, check, finish } = await launchApp('background-tasks-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);
const png = async (name, clip) => {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(clip !== undefined ? { clip: { ...clip, scale: 2 } } : {}),
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};
const box = (sel) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, sel);
const crop = async (name, sel, pad = 8) => {
  const b = await box(sel);
  if (b === null || b.height === 0) return false;
  await png(name, {
    x: Math.max(0, b.x - pad),
    y: Math.max(0, b.y - pad),
    width: b.width + pad * 2,
    height: b.height + pad * 2,
  });
  return true;
};
const set = (state) => page.evaluate((s) => window.__pi_store().setState(s), state);

const now = Date.now();
const CWD = '/Users/you/Projects/site';
const JOBS = {
  jobs: [
    {
      id: 4,
      callId: 'c4',
      command: 'npx create-vite@latest landing --template react-ts',
      state: 'running',
      reason: 'prompt',
      waiting: true,
      startedAt: now - 14_000,
      backgroundedAt: now - 9_000,
      cwd: CWD,
      log: '.logs/npx-4.log',
      tail: 'Need to install the following packages:\n  create-vite@6.1.0\nOk to proceed? (y) ',
    },
    {
      id: 3,
      callId: 'c3',
      command: 'npm run dev',
      state: 'running',
      reason: 'server',
      port: '5173',
      startedAt: now - 134_000,
      backgroundedAt: now - 126_000,
      cwd: CWD,
      log: '.logs/npm-3.log',
      tail: '> site@0.1.0 dev\n> vite\n\n  VITE v6.0.3  ready in 412 ms\n\n  ➜  Local:   http://localhost:5173/\n  ➜  Network: use --host to expose\n  ➜  press h + enter to show help\n9:41:07 AM [vite] hmr update /src/App.tsx\n',
    },
    {
      id: 5,
      callId: 'c5',
      command: 'cargo build --release',
      state: 'running',
      reason: 'clock',
      startedAt: now - 340_000,
      backgroundedAt: now - 40_000,
      cwd: `${CWD}/engine`,
      log: '.logs/cargo-5.log',
      tail: '   Compiling serde v1.0.215\n   Compiling tokio v1.41.1\n   Compiling engine v0.3.0 (/engine)\n',
    },
    {
      id: 2,
      callId: 'c2',
      command: 'pytest -q tests/',
      state: 'done',
      reason: 'person',
      exitCode: 0,
      startedAt: now - 190_000,
      endedAt: now - 70_000,
      cwd: CWD,
      log: '.logs/pytest-2.log',
      tail: '........................................  [100%]\n42 passed in 118.21s\n',
    },
    {
      id: 1,
      callId: 'c1',
      command: 'python3 scrape.py --pages 40',
      state: 'error',
      reason: 'idle',
      exitCode: 1,
      startedAt: now - 260_000,
      endedAt: now - 200_000,
      cwd: CWD,
      log: '.logs/python3-1.log',
      tail: 'Traceback (most recent call last):\n  File "scrape.py", line 3, in <module>\n    from bs4 import BeautifulSoup\nModuleNotFoundError: No module named \'bs4\'\n',
    },
    {
      id: 6,
      callId: 'c6',
      command: 'tail -f logs/server.log',
      state: 'stopped',
      reason: 'asked',
      exitCode: null,
      startedAt: now - 600_000,
      endedAt: now - 30_000,
      cwd: CWD,
      tail: '[09:40:58] GET /api/items 200 4ms\n',
    },
  ],
};
const SUBAGENTS = {
  subagents: [
    { id: 'sa1', name: 'Researcher', status: 'running', step: 'Reading the Vite plugin docs…' },
    { id: 'sa2', name: 'Test writer', status: 'queued' },
    { id: 'sa3', name: 'Reviewer', status: 'done', step: 'Done' },
  ],
};

/** The panel's rows and sections, as numbers and words. */
const readPanel = () =>
  page.evaluate(() => {
    const root = document.querySelector('[data-testid="bg-tasks"]');
    const tabTitle = [...document.querySelectorAll('.pd-canvas-tab')]
      .map((t) => t.textContent ?? '')
      .find((t) => /Background|Subagent/.test(t));
    if (root === null) return { found: false, tabTitle };
    const sections = [...root.querySelectorAll('[data-section]')].map((s) => ({
      id: s.getAttribute('data-section'),
      rows: [...s.querySelectorAll('.pd-bgt-item')].map((r) => ({
        id: r.getAttribute('data-testid'),
        kind: r.getAttribute('data-kind'),
        state: r.getAttribute('data-state'),
        title: r.querySelector('.pd-bgt-title')?.textContent ?? '',
        line2: r.querySelector('.pd-bgt-line2')?.textContent ?? '',
        time: r.querySelector('.pd-bgt-time')?.textContent ?? '',
        view: r.querySelector('[data-testid^="bg-task-view-"]') !== null,
        stop: r.querySelector('[data-testid^="bg-task-stop-"]') !== null,
        open: r.getAttribute('data-open') === 'true',
        reply: r.querySelector('.pd-bgt-reply-input') !== null,
        h: Math.round(r.querySelector('.pd-bgt-row')?.getBoundingClientRect().height ?? 0),
        viewX: Math.round(
          r.querySelector('[data-testid^="bg-task-view-"]')?.getBoundingClientRect().x ?? -1,
        ),
      })),
    }));
    const btn = root.querySelector('.pd-bgt-btn');
    return {
      found: true,
      tabTitle,
      summary: root.querySelector('[data-testid="bg-tasks-summary"]')?.textContent ?? '',
      sections,
      btnSize: btn
        ? [
            Math.round(btn.getBoundingClientRect().width),
            Math.round(btn.getBoundingClientRect().height),
          ]
        : null,
      legacyRows: document.querySelectorAll('.pd-subagent-row').length,
    };
  });

const openCanvas = async () => {
  const shown = await page.evaluate(() => {
    const el = document.querySelector('.pd-canvas-tabs');
    return el !== null && el.getBoundingClientRect().width > 50;
  });
  if (!shown) {
    await page.evaluate(() => document.querySelector('[data-testid="canvas-toggle"]')?.click());
    await sleep(900);
  }
};
const focusBackgroundTab = () =>
  page.evaluate(() => {
    const c = window.__pi_canvas?.();
    const tab = c?.getState().tabs.find((t) => t.key === 'pi:subagents');
    if (tab !== undefined) c.focusTab(tab.id);
    return tab?.title ?? null;
  });

try {
  await page.setViewportSize({ width: 1240, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 20_000,
  });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await sleep(600);

  /* ── the panel ─────────────────────────────────────────────────────────── */
  await set({
    session: { cwd: CWD },
    extensionStatus: {
      'harness-jobs': JSON.stringify(JOBS),
      'harness-subagents': JSON.stringify(SUBAGENTS),
    },
  });
  await sleep(700);
  await openCanvas();
  const title = await focusBackgroundTab();
  await sleep(900);
  await page.mouse.move(5, 5);
  await png('1-panel');
  await crop('c-panel', '.pd-canvas-tabs', 0);
  const panel = await readPanel();
  writeFileSync(path.join(OUT, 'panel.json'), JSON.stringify({ title, panel }, null, 2));
  console.log('panel', JSON.stringify({ title, panel }).slice(0, 1500));

  if (AFTER) {
    /* A server unfolded. */
    await page.click('[data-testid="bg-task-view-job:3"]');
    await sleep(500);
    await page.mouse.move(5, 5);
    await crop('2-open', '[data-testid="bg-task-job:3"]', 6);
    const openRow = await page.evaluate(() => ({
      output:
        document.querySelector('[data-testid="bg-task-detail-job:3"] .pd-bgt-output')
          ?.textContent ?? '',
      log: document.querySelector('[data-testid="bg-task-log-job:3"]')?.textContent ?? '',
      facts:
        document.querySelector('[data-testid="bg-task-detail-job:3"] .pd-bgt-facts')?.textContent ??
        '',
    }));
    console.log('open', JSON.stringify(openRow));
    await png('2-panel-open');

    /* Dark. */
    await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
    await sleep(500);
    await crop('5-dark', '.pd-canvas-tabs', 0);
    await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
    await sleep(300);

    const sectionIds = panel.sections?.map((s) => s.id) ?? [];
    const rows = panel.sections?.flatMap((s) => s.rows) ?? [];
    check(
      /Background tasks/.test(panel.tabTitle ?? title ?? ''),
      `the tab is "Background tasks" (${panel.tabTitle ?? title})`,
    );
    check(
      JSON.stringify(sectionIds) === JSON.stringify(['needs-you', 'running', 'queued', 'finished']),
      `sections in order: needs you, running, queued, finished (${sectionIds.join(', ')})`,
    );
    const running = panel.sections?.find((s) => s.id === 'running')?.rows ?? [];
    check(
      running.some((r) => r.kind === 'command') && running.some((r) => r.kind === 'subagent'),
      `commands and subagents share Running (${running.map((r) => r.kind).join(', ')})`,
    );
    check(
      rows.every((r) => r.view),
      `every row has View (${
        rows
          .filter((r) => !r.view)
          .map((r) => r.id)
          .join(', ') || 'all'
      })`,
    );
    check(
      rows
        .filter((r) => ['running', 'waiting'].includes(r.state) && r.kind === 'command')
        .every((r) => r.stop) &&
        rows.filter((r) => ['done', 'error', 'stopped'].includes(r.state)).every((r) => !r.stop),
      'Stop on what is running, not on what has ended',
    );
    check(
      rows.some((r) => r.state === 'waiting' && r.open && r.reply),
      'the command waiting for an answer is unfolded with a reply box',
    );
    check(
      // Two lines at the body and caption sizes, 6px above and below.
      rows.every((r) => r.h > 0 && r.h <= 52),
      `rows are compact (${[...new Set(rows.map((r) => r.h))].join('/')} px)`,
    );
    check(
      new Set(rows.map((r) => r.viewX)).size === 1,
      `every row's View stands at the same x (${[...new Set(rows.map((r) => r.viewX))].join('/')})`,
    );
    check(
      panel.btnSize !== null && panel.btnSize[0] === 26 && panel.btnSize[1] === 26,
      `View and Stop are 26 px (${panel.btnSize})`,
    );
    check(
      rows.find((r) => r.id === 'bg-task-job:3')?.line2.includes('Server on port 5173') === true,
      'a server reads "Server on port 5173"',
    );
    check(
      rows.find((r) => r.id === 'bg-task-job:1')?.line2.includes('exit 1') === true,
      'a failure shows its exit code',
    );
    check(
      openRow.log.includes('Open full log') && openRow.output.includes('localhost:5173'),
      'View unfolds the output and the log',
    );
  }

  /* ── the chat: a command at work, then the row it leaves ───────────────── */
  await set({ extensionStatus: {} });
  const user = {
    kind: 'user',
    id: 'u1',
    text: 'Build the release binary',
    timestamp: now - 20_000,
  };
  const call = {
    type: 'toolCall',
    id: 'call-build',
    name: 'bash',
    arguments: { command: 'cargo build --release' },
  };
  const a1 = {
    kind: 'assistant',
    id: 'a1',
    blocks: [call],
    timestamp: now - 19_000,
    isStreaming: true,
  };
  await set({
    agent: { isStreaming: true },
    messages: [user, a1],
    runningToolCalls: ['call-build'],
    toolOutputPartials: {
      'call-build': '   Compiling serde v1.0.215\n   Compiling tokio v1.41.1\n',
    },
  });
  await sleep(3800);
  await page.mouse.move(5, 5);
  const button = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="run-in-background-call-build"]');
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    const head = el.closest('.pd-chain-head')?.querySelector('.pd-chain-summary');
    const h = head?.getBoundingClientRect();
    return {
      visible: el.checkVisibility() && r.height > 0,
      w: Math.round(r.width),
      h: Math.round(r.height),
      gapAfterSummary: h === undefined ? null : Math.round(r.x - h.right),
      sameLine: h === undefined ? null : Math.abs(r.y + r.height / 2 - (h.y + h.height / 2)) < 2,
    };
  });
  const chain = await box('.pd-chain');
  if (chain !== null) {
    await png('3-button', {
      x: chain.x - 8,
      y: chain.y - 8,
      width: Math.min(chain.width + 16, 760),
      height: chain.height + 16,
    });
  }
  await png('3-chat');
  if (AFTER)
    check(
      button?.visible === true && button.sameLine === true,
      `"Run in background" stands on the chain's live line, visible (${JSON.stringify(button)})`,
    );

  const moved =
    '   Compiling serde v1.0.215\n   Compiling tokio v1.41.1\n\nThe person moved it to the background, so it is now background job 7, still running (all of its output goes to .logs/cargo-7.log). Carry on with your work; it will not hold you up. New output: `job output 7`.';
  await set({
    agent: { isStreaming: false },
    messages: [
      user,
      { ...a1, isStreaming: false },
      {
        kind: 'toolResult',
        id: 'tr-call-build',
        toolCallId: 'call-build',
        assistantId: 'a1',
        toolName: 'bash',
        text: moved,
        isError: false,
        timestamp: now - 5000,
      },
    ],
    runningToolCalls: [],
    toolOutputPartials: {},
  });
  await sleep(900);
  await page.mouse.move(5, 5);
  const movedRow = await page.evaluate(() =>
    [...document.querySelectorAll('.pd-chain')].map((c) => c.textContent ?? '').join(' | '),
  );
  const chain2 = await box('.pd-chain');
  if (chain2 !== null) {
    await png('4-moved', {
      x: chain2.x - 8,
      y: chain2.y - 8,
      width: Math.min(chain2.width + 16, 760),
      height: chain2.height + 16,
    });
  }
  console.log('moved', movedRow.slice(0, 300));
  if (AFTER)
    check(
      /Moved to the background · job 7/.test(movedRow),
      'the row says it moved to the background',
    );

  /* ── nothing in the background ─────────────────────────────────────────── */
  if (AFTER) {
    await set({ messages: [], runningToolCalls: [] });
    await openCanvas();
    await focusBackgroundTab();
    await page.evaluate(() => {
      const c = window.__pi_canvas?.();
      const tab = c?.getState().tabs.find((t) => t.key === 'pi:subagents');
      if (tab !== undefined) c.updateTab(tab.id, { backgroundTasks: [] });
    });
    await sleep(500);
    await crop('6-empty', '.pd-canvas-tabs', 0);
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
