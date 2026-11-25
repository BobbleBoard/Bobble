/**
 * CLAUDE CODE, RUNNING IN BOBBLE'S CHAT (electron/harness/claude-code-bridge.ts).
 *
 * The user (2026-11-22): Claude Code should be "one click … running a terminal session
 * in the background and rendering outputs/tools" in Bobble's own UI. A real model run,
 * so HEADED (the standing rule), never taking focus:
 *
 *   1. Settings → Harness: Claude Code's row offers "Use"; one click makes it the chat's
 *      agent (and restarts the chat on it).
 *   2. A message goes to Claude Code on the chat's model (a model on another computer,
 *      REMOTE_MODELS + MODEL): its thinking, its tool rows and its answer render in the
 *      chat, and the file it was asked for is on disk.
 *   3. The chat is a pi session file, so it is in the sidebar.
 *
 *   REMOTE_MODELS=~/.bobble/remote-models.json MODEL=remote:box-flashnext HEADED=1 \
 *     node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/claude-code-chat-probe.mjs
 */
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'remote:box-flashnext';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* KEPT: a home outside the throwaway pattern, so a failed run leaves its evidence. */
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), 'claude-code-chat');
mkdirSync(OUT, { recursive: true });
const made0 = probeHome('claude-code-chat');
const home = path.join(OUT, 'home');
cpSync(made0, home, { recursive: true });
if (process.env.REMOTE_MODELS !== undefined) {
  copyFileSync(process.env.REMOTE_MODELS, path.join(home, '.bobble', 'remote-models.json'));
}
const settingsFile = path.join(home, '.bobble', 'settings.json');
const settings = JSON.parse(readFileSync(settingsFile, 'utf8'));
writeFileSync(
  settingsFile,
  `${JSON.stringify({ ...settings, permissionMode: 'bypass' }, null, 2)}\n`,
);

const { app, page, shot, check, finish } = await launchApp('claude-code-chat', {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    ...(process.env.HEADED === '1' ? { PI_E2E_HEADED: '1' } : {}),
  },
  timeout: 120_000,
});
await page.setViewportSize({ width: 1440, height: 900 });
const life = (line) =>
  appendFileSync(path.join(OUT, 'life.log'), `${new Date().toISOString()} ${line}\n`);
app.process().stdout?.on('data', (d) => appendFileSync(path.join(OUT, 'main.log'), d));
app.process().stderr?.on('data', (d) => appendFileSync(path.join(OUT, 'main.log'), d));
app.process().on('exit', (code, signal) => life(`app exit ${code} ${signal}`));
page.on('crash', () => life('page crash'));
page.on('close', () => life('page close'));
page.on('console', (m) => {
  if (m.type() === 'error') life(`console error: ${m.text().slice(0, 300)}`);
});

try {
  await page.waitForFunction(() => typeof window.__select_model === 'function', undefined, {
    timeout: 30_000,
  });
  await page.evaluate((id) => window.__select_model?.(id), MODEL);
  await sleep(3000);

  // ── 1. One click in Settings → Harness.
  await page.click('[data-testid="profile-button"]');
  await page.click('[data-testid="open-settings"]');
  await page.waitForSelector('[data-testid="settings-view"]', { timeout: 10_000 });
  await page.click('[data-testid="settings-nav-harness"]');
  await page.waitForSelector('[data-testid="harness-row-claude-code"]', { timeout: 15_000 });
  await sleep(500);
  await shot('1-harness-page');
  const row = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="harness-row-claude-code"]');
    return {
      installed: r?.getAttribute('data-installed'),
      selectable: r?.getAttribute('data-selectable'),
      use: document.querySelector('[data-testid="harness-select-claude-code"]') !== null,
    };
  });
  console.log('row', JSON.stringify(row));
  check(row.use, 'Claude Code has a one-click "Use" in the chat section');
  await page.click('[data-testid="harness-select-claude-code"]');
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="harness-select-claude-code"]')?.textContent ===
      'In use',
    undefined,
    { timeout: 10_000 },
  );
  await shot('2-in-use');
  await page.keyboard.press('Escape');
  await sleep(4000);

  // ── 2. A message, answered by Claude Code on the chat's model.
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type(
    'Create a file called hello.py that prints "hello from claude code", run it, and tell me what it printed.',
  );
  await page.keyboard.press('Enter');
  const t0 = Date.now();
  await page.waitForFunction(
    () => window.__pi_store().getState().agent.isStreaming === true,
    undefined,
    {
      timeout: 60_000,
    },
  );
  await sleep(8000);
  await shot('3-working');
  await page.waitForFunction(
    () => {
      const s = window.__pi_store().getState();
      return !s.agent.isStreaming && !s.promptInFlight;
    },
    undefined,
    { timeout: 15 * 60_000, polling: 1000 },
  );
  const secs = Math.round((Date.now() - t0) / 1000);
  await sleep(1500);
  await shot('4-done');
  const thread = await page.evaluate(() => {
    const s = window.__pi_store().getState();
    const assistants = s.messages.filter((m) => m.kind === 'assistant');
    const calls = assistants.flatMap((m) =>
      m.blocks.filter((b) => b.type === 'toolCall').map((b) => b.name),
    );
    const text = assistants
      .flatMap((m) => m.blocks.filter((b) => b.type === 'text').map((b) => b.text))
      .join(' ');
    const model = s.agent.model?.name ?? null;
    return {
      calls,
      text: text.slice(-400),
      results: s.messages.filter((m) => m.kind === 'toolResult').length,
      file: s.session?.sessionFile ?? null,
      model,
      lastStop: assistants.at(-1)?.stopReason ?? null,
      error: assistants.at(-1)?.errorMessage ?? null,
    };
  });
  console.log(`turn ${secs}s`, JSON.stringify(thread, null, 2));
  check(thread.calls.length > 0, `tool rows rendered (${thread.calls.join(', ')})`);
  check(thread.results > 0, `tool results rendered (${thread.results})`);
  check(/hello from claude code/i.test(thread.text), 'the answer says what the script printed');
  check(
    thread.lastStop === 'stop',
    `the reply finished (${thread.lastStop} ${thread.error ?? ''})`,
  );
  const made = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory() && !f.name.startsWith('.') && made.length < 50) walk(p);
      else if (f.name === 'hello.py') made.push(p);
    }
  };
  walk(home);
  check(made.length > 0, `hello.py is on disk (${made.join(', ')})`);

  // ── 3. It is a chat like any other: a pi session file, in the sidebar.
  check(thread.file !== null && existsSync(thread.file), 'the chat has its session file');
  const rows = await page.evaluate(
    () => document.querySelectorAll('[data-testid="session-row"], .pd-session-row').length,
  );
  console.log('sidebar rows', rows);
} catch (e) {
  await shot('x-failure').catch(() => undefined);
  check(false, `ran to the end — ${String(e).slice(0, 400)}`);
}
await finish();
