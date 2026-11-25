/**
 * CLAUDE CODE OR CODEX, IN BOBBLE'S CHAT, WITH THEIR QUESTIONS ON BOBBLE'S CARDS.
 *
 * The user (2026-11-25): "a one click install and setup from the settings panel to have
 * the full codex / cc harnesses working in bobble with full support for whatever TUI
 * controls they may have". A real model run, so HEADED (never focused):
 *
 *   1. Settings → Harness → Use on AGENT (claude-code | codex).
 *   2. Approvals on (not bypass): a message that needs a command. The agent's own
 *      approval prompt arrives as Bobble's permission card; the probe presses Allow once.
 *   3. The command runs, the answer renders, the chat is a session file.
 *
 *   AGENT=codex REMOTE_MODELS=~/.bobble/remote-models.json MODEL=remote:box-flashnext HEADED=1 \
 *     node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/agent-chat-probe.mjs
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const AGENT = process.env.AGENT ?? 'codex';
const MODEL = process.env.MODEL ?? 'remote:box-flashnext';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), `agent-chat-${AGENT}`);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = path.join(OUT, 'home');
cpSync(probeHome(`agent-chat-${AGENT}`), home, { recursive: true });
if (process.env.REMOTE_MODELS !== undefined) {
  copyFileSync(process.env.REMOTE_MODELS, path.join(home, '.bobble', 'remote-models.json'));
}
const settingsFile = path.join(home, '.bobble', 'settings.json');
const settings = JSON.parse(readFileSync(settingsFile, 'utf8'));
// Approvals ON: the agent has to ask before it runs a command.
writeFileSync(
  settingsFile,
  `${JSON.stringify({ ...settings, permissionMode: process.env.PERMISSION ?? 'reviewer' }, null, 2)}\n`,
);

const { page, shot, check, finish } = await launchApp(`agent-chat-${AGENT}`, {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    ...(process.env.HEADED === '1' ? { PI_E2E_HEADED: '1' } : {}),
  },
  timeout: 120_000,
});
await page.setViewportSize({ width: 1440, height: 900 });
try {
  await page.waitForFunction(() => typeof window.__select_model === 'function', undefined, {
    timeout: 30_000,
  });
  await page.evaluate((id) => window.__select_model?.(id), MODEL);
  await sleep(3000);

  // 1. One click.
  await page.click('[data-testid="profile-button"]');
  await page.click('[data-testid="open-settings"]');
  await page.waitForSelector('[data-testid="settings-view"]', { timeout: 10_000 });
  await page.click('[data-testid="settings-nav-harness"]');
  await page.waitForSelector(`[data-testid="harness-row-${AGENT}"]`, { timeout: 15_000 });
  await sleep(400);
  await shot('1-harness-page');
  await page.click(`[data-testid="harness-select-${AGENT}"]`);
  await page.waitForFunction(
    (a) => document.querySelector(`[data-testid="harness-select-${a}"]`)?.textContent === 'In use',
    AGENT,
    { timeout: 10_000 },
  );
  await page.keyboard.press('Escape');
  await sleep(4000);

  // 2. A message that needs a command; its approval on Bobble's card.
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type(
    process.env.PROMPT ??
      'Run the shell command `echo hello-from-the-agent > proof.txt && cat proof.txt` and tell me exactly what it printed.',
  );
  await page.keyboard.press('Enter');
  const t0 = Date.now();
  let cards = 0;
  for (;;) {
    const state = await page.evaluate(() => {
      const s = window.__pi_store().getState();
      return {
        busy: s.agent.isStreaming || s.promptInFlight,
        card: document.querySelector('[data-testid="permission-once"]') !== null,
      };
    });
    if (state.card) {
      cards += 1;
      await shot(`2-card-${cards}`);
      await page.click('[data-testid="permission-once"]');
      await sleep(800);
      continue;
    }
    if (!state.busy && Date.now() - t0 > 8000) break;
    if (Date.now() - t0 > 12 * 60_000) break;
    await sleep(700);
  }
  const secs = Math.round((Date.now() - t0) / 1000);
  await sleep(1500);
  await shot('3-done');
  const thread = await page.evaluate(() => {
    const s = window.__pi_store().getState();
    const assistants = s.messages.filter((m) => m.kind === 'assistant');
    return {
      calls: assistants.flatMap((m) =>
        m.blocks.filter((b) => b.type === 'toolCall').map((b) => b.name),
      ),
      text: assistants
        .flatMap((m) => m.blocks.filter((b) => b.type === 'text').map((b) => b.text))
        .join(' ')
        .slice(-300),
      results: s.messages.filter((m) => m.kind === 'toolResult').length,
      lastStop: assistants.at(-1)?.stopReason ?? null,
      error: assistants.at(-1)?.errorMessage ?? null,
      file: s.session?.sessionFile ?? null,
    };
  });
  console.log(`${AGENT}: ${secs}s, ${cards} card(s)`, JSON.stringify(thread, null, 2));
  check(thread.calls.length > 0, `tool rows rendered (${thread.calls.join(', ')})`);
  check(/hello-from-the-agent/.test(thread.text), 'the answer says what the command printed');
  check(
    thread.lastStop === 'stop',
    `the reply finished (${thread.lastStop} ${thread.error ?? ''})`,
  );
  check(thread.file !== null && existsSync(thread.file), 'the chat is a session file');
  console.log(`approval cards answered: ${cards}`);
} catch (e) {
  await shot('x-failure').catch(() => undefined);
  check(false, `ran to the end — ${String(e).slice(0, 400)}`);
}
await finish();
