/**
 * THE OVERVIEW PANEL, LOOKED AT — headless.
 *
 * The user (2026-10-14): the right-hand "overview" other desktop chat apps now
 * have — environment, context, outputs, changes, background tasks as separate
 * rounded cards beside the chat, toggled from a list icon in the top bar.
 *
 * A realistic chat is seeded through the app's own stores (no model): files
 * written and edited in a real git working folder, a generated picture, a
 * running subagent, 62% of a 12,288-token window. (Not a queued message: one
 * seeded while the chat is idle is sent at once, to the mock pi.) Then:
 *
 *   1. the panel is closed until the toggle is pressed, and opens to ~296px;
 *   2. every card is there and says what the seed says (branch read from the
 *      folder's real .git/HEAD through main, the ± totals, five outputs and
 *      "Show 2 more", the background summary);
 *   3. light and dark, the whole window and the panel cropped;
 *   4. with a file open in the canvas: three columns side by side, docked;
 *   5. a narrow window (canvas closed): the panel floats over the chat rather
 *      than squeezing it below a readable width;
 *   6. the toggle hides it again;
 *   7. the Context bar's amber and red, cropped (6-context-82, 6-context-94).
 *
 * No ground-truth request is seeded here, so the Context card shows its one
 * fill; context-breakdown-look.mjs covers the breakdown.
 *
 * Shots go to SHOT_DIR (default deliverables/overview-panel). Build first
 * (`pnpm exec vite build` in apps/desktop) — the app runs from dist.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const OUT = process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'overview-panel');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A working folder that is a real git checkout on a named branch. Under /tmp
// rather than $TMPDIR so the row's "where" reads as a short path in the shots.
const ws = mkdtempSync(path.join('/tmp', 'quarterly-report-'));
mkdirSync(path.join(ws, '.git'), { recursive: true });
writeFileSync(path.join(ws, '.git', 'HEAD'), 'ref: refs/heads/quarterly-report\n');

const REPORT_V1 = [
  '# Quarterly report',
  '',
  'Revenue grew in every region.',
  'Costs held flat.',
  '',
  '## Next steps',
  '- Hire two engineers',
].join('\n');
const REPORT_V2 = REPORT_V1.replace('Costs held flat.', 'Costs fell 4%.\nMargins improved.');
const CHART =
  'import matplotlib.pyplot as plt\n\nplt.bar(["Q1", "Q2"], [4, 6])\nplt.savefig("chart.png")\n';
const CSV = 'region,revenue\nNorth,120\nSouth,95\nEast,110\n';
const HTML =
  '<!doctype html>\n<title>Summary</title>\n<h1>Summary</h1>\n<p>Up and to the right.</p>\n';
const NOTES = 'Call with finance on Tuesday.\nAsk about the East numbers.\n';
const CSS = 'body {\n  font: 14px system-ui;\n}\n';
writeFileSync(path.join(ws, 'report.md'), REPORT_V2);
writeFileSync(path.join(ws, 'chart.py'), CHART);
writeFileSync(path.join(ws, 'data.csv'), CSV);
writeFileSync(path.join(ws, 'summary.html'), HTML);
writeFileSync(path.join(ws, 'notes.txt'), NOTES);
writeFileSync(path.join(ws, 'styles.css'), CSS);
// A real (tiny) picture for the generated-media row.
const fox = path.join(ws, 'fox-under-oak.png');
writeFileSync(
  fox,
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

let t = 100;
const write = (id, file, content) => ({
  type: 'toolCall',
  id,
  name: 'write',
  arguments: { path: file, content },
});
const result = (id, toolName, text) => ({
  kind: 'toolResult',
  id: `tr-${id}`,
  toolCallId: id,
  toolName,
  text,
  isError: false,
  timestamp: ++t,
});
const turn = (id, blocks) => ({ kind: 'assistant', id, timestamp: ++t, blocks });
const messages = [
  {
    kind: 'user',
    id: 'u1',
    text: 'Write up the quarterly report with a chart and the raw numbers',
    timestamp: ++t,
  },
  turn('a1', [
    { type: 'text', text: 'I will draft the report first.' },
    write('w1', 'report.md', REPORT_V1),
  ]),
  result('w1', 'write', 'Wrote report.md'),
  turn('a2', [write('w2', 'chart.py', CHART), write('w3', 'data.csv', CSV)]),
  result('w2', 'write', 'Wrote chart.py'),
  result('w3', 'write', 'Wrote data.csv'),
  turn('a3', [
    {
      type: 'toolCall',
      id: 'e1',
      name: 'edit',
      arguments: {
        path: 'report.md',
        old_string: 'Costs held flat.',
        new_string: 'Costs fell 4%.\nMargins improved.',
      },
    },
  ]),
  result('e1', 'edit', 'Edited report.md'),
  turn('a4', [
    write('w4', 'summary.html', HTML),
    write('w5', 'notes.txt', NOTES),
    write('w6', 'styles.css', CSS),
  ]),
  result('w4', 'write', 'Wrote summary.html'),
  result('w5', 'write', 'Wrote notes.txt'),
  result('w6', 'write', 'Wrote styles.css'),
  turn('a5', [
    {
      type: 'toolCall',
      id: 'g1',
      name: 'generate_image',
      arguments: { prompt: 'a fox under an oak' },
    },
  ]),
  result('g1', 'generate_image', `Generated 1 image:\n1. ${fox}`),
  turn('a6', [
    {
      type: 'text',
      text: 'The report is in **report.md**, with the chart script, the raw numbers and a one-page summary beside it.',
    },
  ]),
];

const { app, page, check, finish } = await launchApp('overview-panel', {
  args: ['--', '--piE2E=1'],
  env: { PI_E2E_NO_SERVER: '1' },
  waitFor: '[data-testid="composer-input"]',
});

async function setMode(mode) {
  await page.evaluate((m) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', m);
  }, mode);
  await sleep(250);
}

async function shoot(name, selector) {
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    let clip;
    if (selector !== undefined) {
      const box = await page.evaluate((sel) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      }, selector);
      if (box !== null) clip = box;
    }
    writeFileSync(
      path.join(OUT, `${name}-${mode}.png`),
      await page.screenshot(clip !== undefined ? { clip } : {}),
    );
  }
  await setMode('light');
}

const panelState = () =>
  page.evaluate(() => {
    const el = document.querySelector('[data-testid="overview-panel"]');
    const main = document.querySelector('.pd-main-surface');
    const text = (sel) =>
      document.querySelector(sel)?.innerText?.replace(/\s+/g, ' ').trim() ?? null;
    return {
      open: el?.getAttribute('data-open') ?? null,
      placement: el?.getAttribute('data-placement') ?? null,
      width: el === null ? null : Math.round(el.getBoundingClientRect().width),
      chatWidth: main === null ? null : Math.round(main.getBoundingClientRect().width),
      pressed:
        document.querySelector('[data-testid="overview-toggle"]')?.getAttribute('aria-pressed') ??
        null,
      cards: ['environment', 'context', 'outputs', 'changes', 'background'].filter(
        (c) => document.querySelector(`[data-testid="overview-${c}"]`) !== null,
      ),
      folder: text('[data-testid="overview-folder"]'),
      branch: text('[data-testid="overview-branch"]'),
      model: text('[data-testid="overview-model"]'),
      effort: text('[data-testid="overview-effort"]'),
      permission: text('[data-testid="overview-permission"]'),
      context: text('[data-testid="overview-context-percent"]'),
      tokens: text('[data-testid="overview-context-tokens"]'),
      changes: text('[data-testid="overview-changes-stat"]'),
      outputs: [...document.querySelectorAll('[data-testid="overview-output"]')].map((r) =>
        r.innerText?.replace(/\s+/g, ' ').trim(),
      ),
      more: text('[data-testid="overview-outputs-more"]'),
      background: text('[data-testid="overview-background"] .pd-overview-card-meta'),
      backgroundRows: [...document.querySelectorAll('[data-testid="overview-background-row"]')].map(
        (r) => r.innerText?.replace(/\s+/g, ' ').trim(),
      ),
      switches: [...document.querySelectorAll('[data-testid="overview-panel"] .pd-switch')].map(
        (s) => s.getAttribute('aria-label'),
      ),
    };
  });

try {
  await page.waitForFunction(
    () =>
      typeof window.__pi_store === 'function' &&
      typeof window.__overview_store === 'function' &&
      typeof window.__llm_store === 'function' &&
      typeof window.__pi_project === 'function' &&
      window.__child_store !== undefined,
    { timeout: 15_000 },
  );
  await setMode('light');

  // The model, as the supervisor would report it once it is up.
  await page.evaluate(() => {
    const llm = window.__llm_store();
    llm.setState({
      status: {
        ...llm.getState().status,
        phase: 'ready',
        serverRunning: true,
        downloadedModelIds: ['qwen3.8-27b'],
        model: {
          id: 'qwen3.8-27b',
          displayName: 'Qwen3.8 27B',
          quant: 'UD-Q3_K_XL',
          contextWindow: 12288,
        },
        profile: { engine: 'llamacpp', spec: 'none' },
        visionReady: true,
      },
    });
  });
  // The working folder as a selected project (state only — no respawn).
  await page.evaluate((dir) => {
    window.__pi_project().setState({
      activeId: 'probe-project',
      activePath: dir,
      projectMissing: false,
      usingSandbox: false,
      fullAccess: false,
      loaded: true,
    });
  }, ws);
  await page.evaluate(
    ({ m, dir }) => {
      window.__pi_store().setState({
        messages: m,
        extensionStatus: {
          harness: JSON.stringify({
            workspaceRoot: dir,
            contextPercent: 62,
            mode: 'reviewer',
            effort: 'medium',
            changedFiles: [
              { path: `${dir}/report.md`, created: false },
              { path: `${dir}/summary.html`, created: true },
            ],
          }),
        },
      });
    },
    { m: messages, dir: ws },
  );
  const sessionFile = await page.evaluate(
    () => window.__pi_store().getState().session?.sessionFile ?? null,
  );
  console.log('session file', sessionFile);
  if (sessionFile !== null) {
    await page.evaluate((parent) => {
      window.__child_store
        .getState()
        .ensureChild('probe-researcher', parent, 'Researcher', 'Find last year’s figures');
    }, sessionFile);
  }
  await sleep(1200);

  // 1. Closed until asked.
  const before = await panelState();
  console.log('before the toggle', JSON.stringify(before));
  check(before.open === 'false' && before.width === 0, 'the panel starts closed, at no width');
  check(before.pressed === 'false', 'the toggle is not lit while closed');

  // The file writes opened the canvas on their own; close it for the first shots.
  const closeCanvas = await page.$('[aria-label="Close canvas panel"]');
  if (closeCanvas !== null) await closeCanvas.click();
  await sleep(600);

  await page.click('[data-testid="overview-toggle"]');
  await sleep(800);
  const open = await panelState();
  console.log('open', JSON.stringify(open, null, 1));

  // 2. Every card, saying what the seed says.
  check(open.open === 'true', 'the toggle opens the panel');
  check(
    open.width !== null && Math.abs(open.width - 296) <= 1,
    `the panel is 296px (${open.width})`,
  );
  check(open.pressed === 'true', 'the toggle is lit while open');
  check(open.placement === 'dock', `a roomy window docks the panel (${open.placement})`);
  check(open.cards.length === 5, `every card is present (${open.cards.join(', ')})`);
  check(
    /quarterly-report/.test(open.branch ?? ''),
    `the branch comes from .git/HEAD (${open.branch})`,
  );
  check(
    open.folder?.startsWith(path.basename(ws)) === true,
    `the folder is named (${open.folder})`,
  );
  check(
    /Qwen3\.8 27B/.test(open.model ?? '') && /UD-Q3_K_XL/.test(open.model ?? ''),
    'model + quant',
  );
  check(/llama\.cpp/.test(open.model ?? ''), 'and the engine');
  check(
    open.permission === 'Asks before risky commands',
    `permission in words (${open.permission})`,
  );
  check(open.context === '62% used', `context percent (${open.context})`);
  check(open.tokens === '7.6k / 12.3k', `token counts (${open.tokens})`);
  check(/^\+\d+\s*−\d+\s*6 files$/.test(open.changes ?? ''), `changes stat (${open.changes})`);
  check(open.outputs.length === 5, `five outputs before Show more (${open.outputs.length})`);
  check(open.outputs[0]?.startsWith('fox-under-oak.png') === true, 'the newest output first');
  check(open.more === 'Show 2 more', `the rest behind Show more (${open.more})`);
  if (sessionFile !== null) {
    check(open.background === '1 running', `the background summary (${open.background})`);
    check(open.backgroundRows[0]?.startsWith('Researcher') === true, 'the subagent is listed');
  }
  // Nothing ran behind the seed (a mock turn would add files of its own).
  check(
    (await page.evaluate(() => window.__pi_store().getState().messages.length)) === messages.length,
    'the seeded transcript is untouched',
  );
  check(
    open.switches.join(',') === 'Vision,Computer use,Full access',
    `three quick switches (${open.switches.join(',')})`,
  );

  // 3. The shots: whole window and the panel, light and dark.
  await shoot('1-window');
  await shoot('2-panel', '[data-testid="overview-panel"]');

  // Context details and the full outputs list.
  await page.click('[data-testid="overview-context-toggle"]');
  await page.click('[data-testid="overview-outputs-more"]');
  await sleep(300);
  const expanded = await page.evaluate(() => ({
    details:
      document.querySelector('[data-testid="overview-context-details"]')?.textContent ?? null,
    outputs: document.querySelectorAll('[data-testid="overview-output"]').length,
  }));
  check(
    /left before trimming/.test(expanded.details ?? ''),
    'the context details say how far trimming is',
  );
  check(expanded.outputs === 7, `Show more lists all seven (${expanded.outputs})`);
  await shoot('3-panel-expanded', '[data-testid="overview-panel"]');
  await page.click('[data-testid="overview-context-toggle"]');
  await page.click('[data-testid="overview-outputs-more"]');

  // The bar's tones: amber above three quarters, red above nine tenths.
  const setPercent = (pct) =>
    page.evaluate(
      ({ dir, pct }) => {
        const pi = window.__pi_store();
        pi.setState({
          extensionStatus: {
            ...pi.getState().extensionStatus,
            harness: JSON.stringify({ workspaceRoot: dir, contextPercent: pct }),
          },
        });
      },
      { dir: ws, pct },
    );
  for (const [pct, tone] of [
    [82, 'warn'],
    [94, 'danger'],
  ]) {
    await setPercent(pct);
    await sleep(300);
    const seen = await page.evaluate(
      () =>
        document.querySelector('[data-testid="overview-context"] .pd-ctx-seg--fill')?.dataset.tone,
    );
    check(seen === tone, `${pct}% reads as ${tone} (${seen})`);
    // Trimming has started at both; the line is red only beside a red headline.
    const line = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="overview-context-trim"]');
      return { text: el?.textContent ?? null, red: el?.hasAttribute('data-red') ?? null };
    });
    check(
      line.text === 'Older steps are being trimmed to fit' && line.red === (tone === 'danger'),
      `${pct}%: the trimming line, in the headline's tone (${JSON.stringify(line)})`,
    );
    await shoot(`6-context-${pct}`, '[data-testid="overview-context"]');
  }
  await setPercent(62);
  await sleep(300);

  // 4. An output opens in the canvas: three columns side by side.
  await page.click('[data-testid="overview-output"] >> text=report.md');
  await sleep(1500);
  const withCanvas = await panelState();
  const canvas = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="canvas-tabs-panel"]');
    const tabs = window
      .__pi_canvas()
      .getState()
      .tabs.map((tab) => tab.key);
    return {
      open: el?.getAttribute('data-open') ?? null,
      width: el === null ? null : Math.round(el.getBoundingClientRect().width),
      right: el === null ? null : Math.round(el.getBoundingClientRect().right),
      tabs,
    };
  });
  const panelLeft = await page.evaluate(() =>
    Math.round(
      document.querySelector('[data-testid="overview-panel"]').getBoundingClientRect().left,
    ),
  );
  console.log('with the canvas', JSON.stringify({ withCanvas, canvas, panelLeft }));
  check(canvas.open === 'true', 'clicking an output opens the canvas');
  check(
    canvas.tabs.some((k) => k.endsWith('report.md')),
    'on that file',
  );
  check(withCanvas.placement === 'dock', 'still docked beside the canvas');
  check(canvas.right === panelLeft, 'the panel sits right of the canvas, flush');
  check(
    (withCanvas.chatWidth ?? 0) >= 420,
    `the chat keeps a readable width (${withCanvas.chatWidth})`,
  );
  await shoot('4-with-canvas');

  // 5. A narrow window: the panel floats rather than squeezing the chat. The
  // canvas is closed first so the only thing that could squeeze it is the panel.
  await page.click('[aria-label="Close canvas panel"]');
  await sleep(600);
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setSize(960, win.getSize()[1]);
  });
  await sleep(900);
  const narrow = await panelState();
  console.log('narrow', JSON.stringify({ placement: narrow.placement, chat: narrow.chatWidth }));
  check(narrow.placement === 'overlay', `a narrow window floats the panel (${narrow.placement})`);
  check((narrow.chatWidth ?? 0) >= 420, `and the chat keeps its width (${narrow.chatWidth})`);
  // Floating, it must not cover the top bar's own toggle.
  const toggleOnTop = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="overview-toggle"]').getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit?.closest('[data-testid="overview-toggle"]') !== null;
  });
  check(toggleOnTop, 'the floating panel leaves the toggle uncovered');
  await shoot('5-narrow-overlay');
  // Escape puts a floating panel away; the toggle brings it back.
  await page.keyboard.press('Escape');
  await sleep(500);
  check((await panelState()).open === 'false', 'Escape closes the floating panel');
  await page.click('[data-testid="overview-toggle"]');
  await sleep(500);
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setSize(1440, win.getSize()[1]);
  });
  await sleep(900);

  // A studio takes the whole surface: no overview beside it, and no toggle.
  const wentToStudio = await page.evaluate(() =>
    window.__app_nav().getState().navigate('studio:image'),
  );
  await sleep(1200);
  const inStudio = await page.evaluate(() => ({
    panel: document.querySelector('[data-testid="overview-panel"]') !== null,
    toggle: document.querySelector('[data-testid="overview-toggle"]') !== null,
  }));
  console.log('in a studio', JSON.stringify({ wentToStudio, ...inStudio }));
  check(wentToStudio && !inStudio.panel && !inStudio.toggle, 'a studio hides the panel and toggle');
  await page.evaluate(() => window.__app_nav().getState().navigate('chat'));
  await sleep(1200);
  check((await panelState()).open === 'true', 'back in the chat, the panel is as it was');

  // 6. The toggle hides it again.
  await page.click('[data-testid="overview-toggle"]');
  await sleep(700);
  const closed = await panelState();
  check(
    closed.open === 'false' && closed.width === 0,
    `the toggle hides the panel (${closed.width})`,
  );
  check(closed.pressed === 'false', 'and the toggle goes dark');
  check(
    (await page.evaluate(() => window.__overview_store().getState().open)) === false,
    'the store agrees',
  );
} finally {
  await finish();
}
