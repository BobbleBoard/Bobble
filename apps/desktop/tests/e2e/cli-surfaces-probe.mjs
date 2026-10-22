/**
 * A CHAINED CLI COMMAND IS ITS TOOL, NOT A TERMINAL (the user, 2026-10-20):
 * "when commands contain && <custom eg. browser find> it shows the terminal
 * still and not the browser, and it might even be failing outright, the user
 * should never be shown results to these in the terminal and they should never
 * appear as terminal tools from the user pov."
 *
 * Real app, real pi, real harness, real shell and real shims; only the model
 * is scripted (_mock-openai). It types the command shapes real runs typed —
 * `… 2>&1 | head -40`, `cd x && browser read …`, `a; b`, `… || echo failed` —
 * one per turn, against a page served from this process. After each result the
 * probe records what the canvas shows, the Activity tab's kind and the thread
 * row the call became, and shoots the window.
 *
 * The bar: every CLI line shows the browser (or, for `web fetch`, leaves the
 * canvas alone), no terminal ever opens for one, its row is the tool's own
 * row, and the tool's answer says it worked. Two real shell lines at the end
 * (`ls -1`, and a `cd … && echo … && basename` chain) still get the terminal — the
 * controls that prove the terminal was not simply switched off.
 *
 *   OUT=deliverables/cli-surfaces-2026-10-21/after node apps/desktop/tests/e2e/cli-surfaces-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { startMockOpenAI, writeModelsJson } from './_mock-openai.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = path.resolve(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'cli-surfaces-2026-10-21', 'probe'),
);
mkdirSync(OUT, { recursive: true });
const MODEL = 'mock-4b';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── the page the model browses ───────────────────────────────────────────────
const PAGE = `<!doctype html><html><head><title>Wordle clone</title>
<style>body{font:16px system-ui;margin:40px;background:#fafafa;color:#222}
#board{display:grid;grid-template-columns:repeat(5,48px);gap:6px;margin:20px 0}
#board div{height:48px;border:2px solid #ccc;display:grid;place-items:center;font-weight:700}
button{font:inherit;padding:8px 18px;margin-right:8px}</style></head>
<body><h1>Wordle clone</h1><p>Guess the five-letter word.</p>
<div id="board">${[...'CRANE'].map((c) => `<div>${c}</div>`).join('')}${'<div></div>'.repeat(5)}</div>
<button id="play">Play</button><button id="reset">Reset</button>
<a href="/two">Second page</a></body></html>`;
const TWO = `<!doctype html><html><head><title>Second page</title></head>
<body style="font:16px system-ui;margin:40px"><h1>Second page</h1><p>Served after the build.</p></body></html>`;
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(req.url?.startsWith('/two') ? TWO : PAGE);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
const BASE = `http://127.0.0.1:${PORT}`;

/*
 * The command shapes, as real runs typed them. `surface` is what the canvas
 * should show, `row` the kind of row the call should become, and `result` what
 * the tool's own answer must say — a line that LOOKS right and failed is the
 * other half of the user's complaint ("it might even be failing outright").
 */
const STEPS = [
  {
    slug: 'navigate-head',
    command: `browser navigate ${BASE}/ 2>&1 | head -40`,
    surface: 'browser',
    row: /^browser-navigate$/,
    result: /Navigated to .*\nTitle: Wordle clone/,
  },
  {
    slug: 'snapshot-head',
    command: 'browser snapshot 2>&1 | head -30',
    surface: 'browser',
    row: /^browser-read$/,
    result: /\[1\] button "Play"/,
  },
  {
    slug: 'cd-find',
    command: 'cd wordle-clone && browser find "Play"',
    surface: 'browser',
    row: /^browser-read$/,
    result: /\[1\] button "Play"/,
  },
  {
    slug: 'cd-read',
    command: 'cd wordle-clone && browser read "#board"',
    surface: 'browser',
    row: /^browser-read$/,
    result: /C\s*R\s*A\s*N\s*E/,
  },
  {
    slug: 'env-snapshot-grep',
    command: 'PAGER=cat browser snapshot 2>&1 | grep -i button',
    surface: 'browser',
    row: /^browser-read$/,
    result: /button "Reset"/,
  },
  {
    slug: 'help-grep',
    command: 'browser --help 2>&1 | grep -i find',
    // Reading the guide moves nothing: the canvas stays on the page.
    surface: 'browser',
    // A tool row ("Read the guide for browser"), not a terminal one.
    row: /^tool$/,
    result: /browser find/,
  },
  {
    slug: 'click-click',
    command: 'browser click 2 2>&1 | head -2; browser click 3 2>&1 | head -2',
    surface: 'browser',
    row: /^browser-click$/,
    result: /Clicked element \[2\][\s\S]*Clicked element \[3\]/,
  },
  {
    slug: 'fetch-or-echo',
    command: `web fetch "${BASE}/two" 2>&1 || echo failed`,
    // A page that was read, not browsed: the canvas stays where it was.
    surface: 'browser',
    row: /^page$/,
    result: /Served after the build/,
  },
  {
    slug: 'sleep-read',
    command: 'sleep 1 && browser read',
    surface: 'browser',
    row: /^browser-read$/,
    result: /Second page/,
  },
  {
    slug: 'find-or-true',
    command: 'browser find "no such words" || true',
    surface: 'browser',
    row: /^browser-read$/,
    result: /Nothing on the page matches "no such words"/,
  },
  {
    slug: 'mixed-build-navigate',
    command: `echo building && ls > /dev/null && browser navigate ${BASE}/two`,
    surface: 'browser',
    row: /^browser-navigate$/,
    result: /building[\s\S]*Navigated to .*\/two/,
  },
  {
    // The control: a real shell command is still a terminal.
    slug: 'control-ls',
    // `-1`, not `-la`: a long listing prints the account name into the evidence.
    command: 'ls -1',
    surface: 'terminal',
    row: /^bash$/,
    result: /wordle-clone/,
  },
  {
    // …and so is a shell chain with none of our commands in it.
    slug: 'control-chain',
    command: 'cd wordle-clone && echo "browser navigate is just words here" && basename "$PWD"',
    surface: 'terminal',
    row: /^bash$/,
    result: /just words here[\s\S]*wordle-clone/,
  },
];
const CONTROLS = STEPS.filter((s) => s.surface === 'terminal').length;

const toolResultsSinceUser = (messages) => {
  let n = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user') break;
    if (m.role === 'tool') n++;
  }
  return n;
};

const mock = await startMockOpenAI({
  model: MODEL,
  rules: [
    {
      name: 'step',
      match: {
        stream: true,
        hasTools: true,
        when: (ctx) => /CLI-SURFACES/.test(ctx.lastUser),
      },
      reply: (ctx) => {
        const done = toolResultsSinceUser(ctx.messages);
        const step = STEPS[done];
        if (step === undefined) return { content: 'Done — every command ran.' };
        return {
          // Room for the probe to look at the canvas between results.
          latencyMs: done === 0 ? 0 : 3500,
          // The line arrives in 16-character pieces, as a real one streams —
          // `cd wordle-clone && ` is on screen before `browser …` is, so a
          // terminal flashed up for the half-typed line is caught below.
          chunkDelayMs: 60,
          content: '\n\n',
          toolCalls: [{ name: 'bash', arguments: { command: step.command } }],
        };
      },
    },
  ],
  defaultReply: { content: 'OK.' },
});

const home = probeHome('cli-surfaces');
writeModelsJson(home, { provider: 'mock', baseUrl: mock.baseUrl, model: MODEL, name: 'Mock 4B' });

const { page, check, finish } = await launchApp('cli-surfaces', {
  env: { HOME: home, PI_BIN: undefined, PI_E2E_NO_SERVER: '1' },
  timeout: 60_000,
});

const shoot = async (name) => {
  const buf = await page.screenshot();
  writeFileSync(path.join(OUT, `${name}.png`), buf);
  check(buf.length > 5000, `screenshot ${name} came back blank (${buf.length} bytes)`);
};

/** What the person is looking at: the canvas, the Activity tab, the rows. */
const look = () =>
  page.evaluate(() => {
    const canvas = window.__pi_canvas().getState();
    const active = canvas.tabs.find((t) => t.id === canvas.activeTabId);
    const activity = canvas.tabs.find((t) => t.key === 'pi:activity');
    const rows = [...document.querySelectorAll('.pd-chain-step:not(.pd-chain-step--prefill)')]
      .filter((el) => !['thinking', null].includes(el.getAttribute('data-kind')))
      .map((el) => ({
        kind: el.getAttribute('data-kind'),
        text:
          (
            el.querySelector('.pd-chain-step-row, .pd-chain-step-open-main') ?? el
          ).textContent?.trim() ?? '',
        status: el.getAttribute('data-status'),
        failed: el.getAttribute('data-failed') === 'true',
      }));
    return {
      canvasOpen: window.__canvas_store?.().getState().canvasOpen ?? null,
      active: active === undefined ? null : { kind: active.kind, title: active.title },
      activity:
        activity === undefined
          ? null
          : { kind: activity.kind, subtitle: activity.subtitle ?? null },
      tabs: canvas.tabs.map((t) => `${t.kind}:${t.key ?? t.title}`),
      rows,
      toolResults: window
        .__pi_store()
        .getState()
        .messages.filter((m) => m.kind === 'toolResult')
        .map((m) => ({ isError: m.isError === true, text: m.text ?? '' })),
    };
  });

const report = { base: BASE, steps: [], kinds: [] };
try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  const started = await page.evaluate(() => window.piDesktop.invoke('pi:start', {}));
  check(started.pid > 0, `pi did not start: ${JSON.stringify(started)}`);
  const set = await page.evaluate(
    (m) => window.piDesktop.invoke('pi:set-model', { provider: 'mock', modelId: m }),
    MODEL,
  );
  check(set.success === true, `pi:set-model failed: ${JSON.stringify(set)}`);
  await page.waitForFunction((m) => window.__pi_store().getState().agent.model?.id === m, MODEL, {
    timeout: 20_000,
  });

  // Every kind the Activity tab takes, as it happens — a terminal that flashes
  // up for one tick between two browser calls is still a terminal shown.
  await page.evaluate(() => {
    window.__cliKinds = [];
    setInterval(() => {
      const c = window.__pi_canvas().getState();
      const a = c.tabs.find((t) => t.key === 'pi:activity');
      const active = c.tabs.find((t) => t.id === c.activeTabId);
      const sig = `${a?.kind ?? '-'}|${active?.kind ?? '-'}|${c.tabs.length}`;
      const n = window
        .__pi_store()
        .getState()
        .messages.filter((m) => m.kind === 'toolResult').length;
      const last = window.__cliKinds.at(-1);
      if (last?.sig !== sig) window.__cliKinds.push({ sig, afterResults: n, t: Date.now() });
    }, 50);
  });

  await page.click('[data-testid="composer-input"]');
  await page.keyboard.insertText('CLI-SURFACES: try the wordle clone in the browser');
  await page.keyboard.press('Enter');

  // The folder the `cd wordle-clone` lines go into, in the chat's workspace.
  const root = await page
    .waitForFunction(
      () => {
        try {
          return (
            JSON.parse(window.__pi_store().getState().extensionStatus?.harness ?? '{}')
              .workspaceRoot ?? false
          );
        } catch {
          return false;
        }
      },
      undefined,
      { timeout: 30_000 },
    )
    .then((h) => h.jsonValue())
    .catch(() => null);
  check(typeof root === 'string', 'the harness never said where the workspace is');
  if (typeof root === 'string') mkdirSync(path.join(root, 'wordle-clone'), { recursive: true });

  for (let i = 0; i < STEPS.length; i++) {
    const step = STEPS[i];
    await page.waitForFunction(
      (n) =>
        window
          .__pi_store()
          .getState()
          .messages.filter((m) => m.kind === 'toolResult').length >= n,
      i + 1,
      { timeout: 90_000 },
    );
    // The surface settles a beat after the result (the bridge, a disk read).
    await sleep(1500);
    // The chain opened, so the rows are on screen for the shot (it folds by default).
    await page
      .click('.pd-chain-summary[aria-expanded="false"]', { timeout: 1000 })
      .then(() => sleep(400))
      .catch(() => undefined);
    const seen = await look();
    const row = seen.rows.at(-1) ?? null;
    const result = seen.toolResults.at(-1) ?? null;
    report.steps.push({
      step: step.slug,
      command: step.command,
      active: seen.active,
      activity: seen.activity,
      tabs: seen.tabs,
      row,
      result: result === null ? null : { isError: result.isError, text: result.text.slice(0, 600) },
      succeeded: result !== null && !result.isError && step.result.test(result.text),
    });
    console.log(
      `${String(i + 1).padStart(2)} ${step.slug.padEnd(22)} canvas=${seen.active?.kind ?? '-'} activity=${seen.activity?.kind ?? '-'} row=${row?.kind ?? '-'} "${(row?.text ?? '').slice(0, 60)}" ${report.steps.at(-1).succeeded ? 'ok' : 'FAILED'}`,
    );
    const shot = `${String(i + 1).padStart(2, '0')}-${step.slug}`;
    await shoot(shot);
    // The row itself, close up: what the person reads in the thread.
    await page
      .locator('.pd-chain-step[data-kind]:not(.pd-chain-step--prefill):not([data-kind="thinking"])')
      .last()
      .screenshot({ path: path.join(OUT, `${shot}-row.png`) })
      .catch(() => undefined);
    check(
      result !== null && !result.isError,
      `${step.slug}: the tool failed: ${(result?.text ?? 'no result').slice(0, 300)}`,
    );
    check(
      result !== null && step.result.test(result.text),
      `${step.slug}: the result does not say ${step.result}: ${(result?.text ?? '').slice(0, 300)}`,
    );
    check(
      seen.active?.kind === step.surface,
      `${step.slug}: the canvas shows ${seen.active?.kind ?? 'nothing'}, not ${step.surface}`,
    );
    if (step.surface !== 'terminal') {
      check(
        !seen.tabs.some((t) => t.startsWith('terminal:')),
        `${step.slug}: a terminal tab is open (${seen.tabs.join(', ')})`,
      );
    }
    check(
      row !== null && step.row.test(row.kind ?? ''),
      `${step.slug}: its row is ${row?.kind ?? 'missing'} "${row?.text ?? ''}"`,
    );
    if (step.surface !== 'terminal') {
      check(
        !/Ran a command|Running a command/.test(row?.text ?? ''),
        `${step.slug}: its row reads as a terminal command ("${row?.text}")`,
      );
    }
  }

  await page.waitForFunction(
    () => {
      const s = window.__pi_store().getState();
      return !s.messages.some((m) => m.isStreaming) && s.promptInFlight !== true;
    },
    undefined,
    { timeout: 60_000 },
  );
  await sleep(1200);
  report.kinds = await page.evaluate(() => window.__cliKinds);
  // A terminal shown at any moment before the control step is a terminal shown.
  const terminalSeen = report.kinds.filter(
    (k) => k.sig.split('|')[1] === 'terminal' && k.afterResults < STEPS.length - CONTROLS,
  );
  check(
    terminalSeen.length === 0,
    `a terminal was on screen during the CLI steps: ${JSON.stringify(terminalSeen)}`,
  );

  // The finished turn, with its chain opened: every row at once.
  await page
    .click('.pd-chain-summary[aria-expanded="false"]', { timeout: 1000 })
    .catch(() => undefined);
  await sleep(800);
  const end = await look();
  report.finalRows = end.rows;
  console.log('rows:', end.rows.map((r) => `${r.kind}: ${r.text.slice(0, 50)}`).join('\n      '));
  await shoot(`${String(STEPS.length + 1).padStart(2, '0')}-final-rows`);
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.stack : e}`);
  await shoot('error').catch(() => undefined);
} finally {
  // Evidence is committed: no account name, no machine path in it.
  const redact = (text) =>
    text.split(home).join('<home>').split(os.userInfo().username).join('<user>');
  writeFileSync(path.join(OUT, 'report.json'), redact(JSON.stringify(report, null, 2)));
  await mock.close?.();
  server.close();
  await finish();
}
