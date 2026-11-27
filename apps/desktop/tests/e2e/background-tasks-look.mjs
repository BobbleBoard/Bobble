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
 * v2 (the user, 2026-11-27, on the first version): no "Needs you"; one line a
 * row — a chevron, the title and its time, View and Stop; a click anywhere else
 * unfolds the command (bordered, coloured) and its live output (plain, under
 * it); a subagent's eye opens its chat in the panel under a Back button; a
 * command's eye opens a terminal tab with it running; grey dots solid; and the
 * chat shows a command the same way, an error too, with no merged block.
 *
 * Shots (Bobble flavor, light, 1240×860; 2x crops):
 *   1-panel       the window with the panel
 *   c-panel       the panel
 *   2-open        a server unfolded: its command and output, its facts
 *   7-terminal    a command's eye: its terminal tab
 *   8-subagent    a subagent's eye: its chat in the panel, Back at the top left
 *   3-button      a running command with "Run in background" on the live line
 *   4-moved       the row it leaves once it is a job
 *   9-chat-steps  the chat: a command and its output, a failed one and its error
 *   5-dark        the panel, dark
 *   6-empty       the panel with nothing in the background
 *
 *   TAG=before|after|v2 OUT=… node tests/e2e/background-tasks-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'v2';
const OUT = path.join(
  process.env.OUT ??
    path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd43-background-tasks'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG !== 'before';
const V2 = TAG === 'v2';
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
    const alpha = (el) => {
      if (el === null) return null;
      const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(el).backgroundColor);
      const parts = m?.[1].split(/[\s,/]+/).filter(Boolean) ?? [];
      return parts.length === 4 ? Number(parts[3]) : 1;
    };
    const sections = [...root.querySelectorAll('[data-section]')].map((s) => ({
      id: s.getAttribute('data-section'),
      rows: [...s.querySelectorAll('.pd-bgt-item')].map((r) => ({
        id: r.getAttribute('data-testid'),
        kind: r.getAttribute('data-kind'),
        state: r.getAttribute('data-state'),
        title: r.querySelector('.pd-bgt-title')?.textContent ?? '',
        time: r.querySelector('.pd-bgt-time')?.textContent ?? '',
        chevron: r.querySelector('.pd-bgt-chev') !== null,
        view: r.querySelector('[data-testid^="bg-task-view-"]') !== null,
        stop: r.querySelector('[data-testid^="bg-task-stop-"]') !== null,
        open: r.getAttribute('data-open') === 'true',
        unfolded: r.querySelector('.pd-cmdrun, .pd-bgt-detail') !== null,
        dotAlpha: alpha(r.querySelector('.pd-bgt-dot')),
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

/** How a command block and its output are drawn. */
const readCmdRun = (scope) =>
  page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const code = root?.querySelector('.pd-cmdrun-code') ?? null;
    const out = root?.querySelector('.pd-cmdrun-out') ?? null;
    if (code === null) return null;
    const cs = getComputedStyle(code);
    const os = out === null ? null : getComputedStyle(out);
    return {
      code: code.textContent ?? '',
      codeBorder: cs.borderTopWidth,
      codeColoured: code.querySelectorAll('[class^="hljs-"]').length,
      out: out?.textContent ?? '',
      outBorder: os?.borderTopWidth ?? null,
      outBg: os?.backgroundColor ?? null,
      outColoured: out?.querySelectorAll('[class^="hljs-"]').length ?? 0,
      outBelow:
        out === null
          ? null
          : out.getBoundingClientRect().top >= code.getBoundingClientRect().bottom - 1,
      frames: root?.querySelectorAll('.pd-chain-output-frame').length ?? 0,
      rule: root?.querySelector('.pd-chain-failed-error') !== null,
    };
  }, scope);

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
  // A live child for the subagent "Researcher", so its eye has a chat to show.
  await page.evaluate((t) => {
    const cs = window.__child_store;
    if (cs === undefined) return;
    cs.getState().ensureChild(
      'sa1',
      'main',
      'Researcher',
      'Read the Vite plugin docs and list the hooks a plugin can use, with one line each.',
    );
    cs.getState().updateMessages('sa1', (m) => [
      ...m,
      {
        kind: 'assistant',
        id: 'sa1-a1',
        blocks: [
          { type: 'thinking', thinking: 'Start with the plugin API page, then the hooks list.' },
          { type: 'toolCall', id: 'sa1-c1', name: 'bash', arguments: { command: 'ls docs/guide' } },
        ],
        timestamp: t - 8000,
      },
      {
        kind: 'toolResult',
        id: 'sa1-r1',
        toolCallId: 'sa1-c1',
        assistantId: 'sa1-a1',
        toolName: 'bash',
        text: 'api-plugin.md\napi-hmr.md\nfeatures.md\n',
        isError: false,
        timestamp: t - 7000,
      },
      {
        kind: 'assistant',
        id: 'sa1-a2',
        blocks: [
          { type: 'text', text: 'The plugin API lives in **api-plugin.md**. Reading it now.' },
        ],
        timestamp: t - 5000,
      },
    ]);
    cs.getState().setRunning('sa1', true);
  }, now);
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

  if (V2) {
    const sectionIds = panel.sections?.map((s) => s.id) ?? [];
    const rows = panel.sections?.flatMap((s) => s.rows) ?? [];
    check(
      /Background tasks/.test(panel.tabTitle ?? title ?? ''),
      `the tab is "Background tasks" (${panel.tabTitle ?? title})`,
    );
    check(
      JSON.stringify(sectionIds) === JSON.stringify(['running', 'queued', 'finished']),
      `sections: running, queued, finished — no "Needs you" (${sectionIds.join(', ')})`,
    );
    const running = panel.sections?.find((s) => s.id === 'running')?.rows ?? [];
    check(
      running.some((r) => r.id === 'bg-task-job:4'),
      'the command at a prompt is in Running',
    );
    check(
      running.some((r) => r.kind === 'command') && running.some((r) => r.kind === 'subagent'),
      `commands and subagents share Running (${running.map((r) => r.kind).join(', ')})`,
    );
    check(
      rows.every((r) => r.chevron && r.view && !r.unfolded),
      'every row: a chevron, View, and folded until clicked',
    );
    check(
      rows.filter((r) => r.state === 'running' && r.kind === 'command').every((r) => r.stop) &&
        rows.filter((r) => ['done', 'error', 'stopped'].includes(r.state)).every((r) => !r.stop),
      'Stop on what is running, not on what has ended',
    );
    check(
      rows.every((r) => r.h > 0 && r.h <= 36),
      `one line a row (${[...new Set(rows.map((r) => r.h))].join('/')} px)`,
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
      rows.every((r) => r.dotAlpha === 1),
      `every state dot is solid (${[...new Set(rows.map((r) => r.dotAlpha))].join('/')})`,
    );

    /* A server unfolded by clicking its row. */
    await page.click('[data-testid="bg-task-toggle-job:3"]');
    await sleep(500);
    await page.mouse.move(5, 5);
    await crop('2-open', '[data-testid="bg-task-job:3"]', 6);
    await png('2-panel-open');
    const run = await readCmdRun('[data-testid="bg-task-detail-job:3"]');
    const facts = await page.evaluate(
      () =>
        document.querySelector('[data-testid="bg-task-detail-job:3"] .pd-bgt-facts')?.textContent ??
        '',
    );
    console.log('open', JSON.stringify({ run, facts }));
    check(
      run !== null && run.code === 'npm run dev' && run.codeBorder !== '0px',
      `the unfolded row shows the command in a bordered block (${JSON.stringify(run)})`,
    );
    check(
      run !== null &&
        run.out.includes('localhost:5173') &&
        run.outBorder === '0px' &&
        run.outColoured === 0 &&
        run.outBelow === true,
      'its output is plain text under it, no frame, no colour',
    );
    check(
      facts.includes('Server on port 5173') && facts.includes('Full log'),
      `its facts: the port and the log (${facts})`,
    );

    /* A command's eye: a terminal tab with it running. */
    await page.click('[data-testid="bg-task-view-job:5"]');
    await sleep(1200);
    const term = await page.evaluate(() => {
      const c = window.__pi_canvas?.();
      const st = c?.getState();
      const tab = st?.tabs.find((t) => t.key === 'bgjob:job:5');
      return {
        kind: tab?.kind,
        active: tab !== undefined && st?.activeTabId === tab.id,
        text: String(tab?.data?.mirrorText ?? '').slice(0, 400),
        xterm: document.querySelector('.pd-terminal .xterm') !== null,
      };
    });
    await page.mouse.move(5, 5);
    await crop('7-terminal', '.pd-canvas-tabs', 0);
    console.log('terminal', JSON.stringify(term));
    check(
      term.kind === 'terminal' && term.active && term.text.includes('cargo build --release'),
      `a command's eye opens its terminal tab (${JSON.stringify(term)})`,
    );

    /* A subagent's eye: its chat here, Back at the top left. */
    await focusBackgroundTab();
    await sleep(500);
    await page.click('[data-testid="bg-task-view-sa1"]');
    await sleep(900);
    await page.mouse.move(5, 5);
    await crop('8-subagent', '.pd-canvas-tabs', 0);
    const sub = await page.evaluate(() => {
      const view = document.querySelector('[data-testid="bg-task-viewing-sa1"]');
      const back = view?.querySelector('[data-testid="bg-task-back"]');
      const head = view?.querySelector('.pd-bgt-viewhead')?.getBoundingClientRect();
      const b = back?.getBoundingClientRect();
      return {
        view: view !== null && view !== undefined,
        backLeft: b !== undefined && head !== undefined ? Math.round(b.x - head.x) : null,
        chat: view?.querySelector('[data-testid="child-chat-embedded"]') !== null,
        text: (view?.textContent ?? '').slice(0, 300),
      };
    });
    console.log('subagent', JSON.stringify(sub));
    check(
      sub.view && sub.chat && sub.backLeft !== null && sub.backLeft <= 10,
      `a subagent's eye shows its chat here, Back at the top left (${JSON.stringify(sub)})`,
    );
    check(
      /Read the Vite plugin docs/.test(sub.text) && /api-plugin/.test(sub.text),
      'its chat: what it was asked, its steps and its words',
    );
    await page.click('[data-testid="bg-task-back"]');
    await sleep(500);
    check((await page.$('[data-testid="bg-task-sa1"]')) !== null, 'Back returns to the list');

    /* Dark. */
    await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
    await sleep(500);
    await crop('5-dark', '.pd-canvas-tabs', 0);
    await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
    await sleep(300);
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

  /* ── the chat: a command and its output, a failed one and its error ─────── */
  if (V2) {
    const ok = {
      type: 'toolCall',
      id: 'call-ls',
      name: 'bash',
      arguments: { command: 'ls -la src && echo "found $(ls src | wc -l) files"' },
    };
    const bad = {
      type: 'toolCall',
      id: 'call-py',
      name: 'bash',
      arguments: { command: 'python3 scrape.py --pages 40' },
    };
    await set({
      agent: { isStreaming: false },
      runningToolCalls: [],
      messages: [
        {
          kind: 'user',
          id: 'u2',
          text: 'Look at src, then run the scraper',
          timestamp: now - 9000,
        },
        { kind: 'assistant', id: 'a2', blocks: [ok, bad], timestamp: now - 8000 },
        {
          kind: 'toolResult',
          id: 'tr-ls',
          toolCallId: 'call-ls',
          assistantId: 'a2',
          toolName: 'bash',
          text: 'total 24\ndrwxr-xr-x  5 you  staff  160 Nov 27 09:12 .\n-rw-r--r--  1 you  staff  812 Nov 27 09:12 App.tsx\n-rw-r--r--  1 you  staff  204 Nov 27 09:12 main.tsx\nfound 3 files',
          isError: false,
          timestamp: now - 7000,
        },
        {
          kind: 'toolResult',
          id: 'tr-py',
          toolCallId: 'call-py',
          assistantId: 'a2',
          toolName: 'bash',
          text: 'Traceback (most recent call last):\n  File "scrape.py", line 3, in <module>\n    from bs4 import BeautifulSoup\nModuleNotFoundError: No module named \'bs4\'\n\nCommand exited with code 1',
          isError: true,
          timestamp: now - 6000,
        },
        {
          kind: 'assistant',
          id: 'a3',
          blocks: [{ type: 'text', text: 'The scraper needs `bs4`; I will install it.' }],
          timestamp: now - 5000,
        },
      ],
    });
    await page.waitForSelector('.pd-chain-summary', { timeout: 10_000 });
    await sleep(400);
    await page.click('.pd-chain-summary');
    await sleep(500);
    for (const t of await page.$$(
      '.pd-chain-step .pd-chain-step-disclose, .pd-chain-step > button.pd-chain-step-row[aria-expanded="false"]',
    )) {
      await t.click().catch(() => undefined);
      await sleep(150);
    }
    await sleep(600);
    await page.mouse.move(5, 5);
    const steps = await page.evaluate(() =>
      [...document.querySelectorAll('.pd-chain-step')].map((s, i) => {
        s.setAttribute('data-probe-step', String(i));
        return { i, text: (s.textContent ?? '').slice(0, 60) };
      }),
    );
    const okRun = await readCmdRun(
      `[data-probe-step="${steps.find((x) => /ls -la/.test(x.text))?.i ?? 0}"]`,
    );
    const badRun = await readCmdRun(
      `[data-probe-step="${steps.find((x) => /scrape/.test(x.text))?.i ?? 1}"]`,
    );
    console.log('chat', JSON.stringify({ steps, okRun, badRun }));
    const chain3 = await box('.pd-chain');
    if (chain3 !== null) {
      await png('9-chat-steps', {
        x: chain3.x - 8,
        y: chain3.y - 8,
        width: Math.min(chain3.width + 16, 760),
        height: Math.min(chain3.height + 16, 800),
      });
    }
    check(
      okRun !== null && okRun.codeColoured > 0 && okRun.codeBorder !== '0px',
      `chat: the command is a bordered, coloured block (${JSON.stringify(okRun)})`,
    );
    check(
      okRun !== null &&
        okRun.out.includes('found 3 files') &&
        okRun.outBorder === '0px' &&
        okRun.outColoured === 0 &&
        okRun.outBelow === true &&
        okRun.frames === 0,
      'chat: its output is plain under it, no frame',
    );
    check(
      badRun !== null &&
        badRun.out.includes('ModuleNotFoundError') &&
        badRun.outBelow === true &&
        badRun.rule === false &&
        badRun.frames === 0,
      `chat: a failure is the command block, then its error as plain text — no merged block (${JSON.stringify(badRun)})`,
    );
  }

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
