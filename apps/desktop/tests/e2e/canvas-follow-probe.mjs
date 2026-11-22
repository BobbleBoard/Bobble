/**
 * canvas-follow-probe.mjs — the canvas stays closed while the model works.
 *
 * The user (2026-11-22): "by default don't open the canvas when tools are run
 * anymore." What this drives, against the real routers and CanvasController
 * (only the language model skipped; the thread is folded into the pi store,
 * which is what the engine's own drain does):
 *   1. A shell command and a file write land in the Activity tab, and the rail
 *      stays CLOSED (the canvas toggle is still the thing on screen).
 *   2. The person opens it: the tab is there, showing the work.
 *   3. With Settings "Open the canvas as Bobble works" ON, the next request's
 *      first tool call opens the rail by itself, as it used to.
 *
 * Headless by default (harness.mjs). Run `pnpm build` first.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const { page, shot, check, finish, home } = await launchApp('canvas-follow', {
  waitFor: '[data-testid="composer-input"]',
  canvas: 'app-default',
});

const activityTab = () =>
  page.evaluate(
    () =>
      window
        .__pi_canvas()
        .getState()
        .tabs.find((t) => t.key === 'pi:activity') ?? null,
  );
const railOpen = () =>
  page.evaluate(() => document.querySelector('[data-testid="canvas-toggle"]') === null);
const setMessages = (messages) =>
  page.evaluate((msgs) => window.__pi_store().setState({ messages: msgs }), messages);

const user = (id, text) => ({ kind: 'user', id, text, timestamp: Date.now() });
const call = (id, name, args) => ({ type: 'toolCall', id, name, arguments: args });
const assistant = (id, blocks) => ({
  kind: 'assistant',
  id,
  blocks,
  timestamp: Date.now(),
  isStreaming: false,
});
const result = (id, toolName, text) => ({
  kind: 'toolResult',
  id: `tr-${id}`,
  toolCallId: id,
  toolName,
  text,
  isError: false,
  timestamp: Date.now(),
});

try {
  await page.waitForFunction(() => typeof window.__pi_canvas === 'function', { timeout: 20_000 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 20_000 });
  const settings = await page.evaluate(() => window.piDesktop.invoke('settings:get', undefined));
  check(settings.canvasFollowsWork === false, `the setting defaults to off (got ${settings.canvasFollowsWork})`);
  check(!(await railOpen()), 'the canvas starts closed');

  const projDir = path.join(home, 'proj');
  mkdirSync(projDir, { recursive: true });
  const notesPath = path.join(projDir, 'notes.md');
  writeFileSync(notesPath, '# Notes\nWritten by the model.\n');

  // ── 1. the model works: a command, then a file ───────────────────────────
  const turn1 = [
    user('u1', 'list the folder and write notes'),
    assistant('a1', [call('c1', 'bash', { command: 'ls -la' })]),
    result('c1', 'bash', 'total 8\n-rw-r--r--  1 user  staff  30 Nov 22 02:00 notes.md'),
    assistant('a2', [
      call('c2', 'write', { path: notesPath, content: '# Notes\nWritten by the model.\n' }),
    ]),
    result('c2', 'write', `Wrote ${notesPath}`),
  ];
  await setMessages(turn1);
  await page.waitForFunction(
    () =>
      window
        .__pi_canvas()
        .getState()
        .tabs.some((t) => t.key === 'pi:activity'),
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(1500);
  const tab1 = await activityTab();
  check(tab1 !== null, `the work landed in the Activity tab (kind ${tab1?.kind})`);
  check(!(await railOpen()), 'the canvas stayed closed while the model worked');
  await shot('1-worked-canvas-closed');

  // ── 2. the person opens it ───────────────────────────────────────────────
  await page.click('[data-testid="canvas-toggle"]');
  await page.waitForTimeout(900);
  check(await railOpen(), 'the toggle opens the canvas');
  const visible = await page.evaluate(
    () => document.querySelector('[data-testid="canvas-tabs-panel"]')?.textContent ?? '',
  );
  check(visible.includes('Activity'), 'the opened canvas shows the Activity tab');
  await shot('2-opened-by-person');

  // close it again for part 3
  await page.evaluate(() => {
    const ctl = window.__pi_canvas();
    const t = ctl.getState().tabs.find((x) => x.key === 'pi:activity');
    if (t) ctl.closeTab(t.id);
  });
  await page.waitForTimeout(900);
  check(!(await railOpen()), 'closing the last tab closes the rail');

  // ── 3. the setting on: the next request opens it by itself ──────────────
  // Through the real Settings row, so the renderer's store hears it.
  await page.click('[data-testid="profile-button"]');
  await page.click('[data-testid="open-settings"]');
  await page.click('[data-testid="settings-nav-appearance"]');
  await page.waitForSelector('[data-testid="settings-canvas-follows-work"]', { timeout: 8000 });
  await page.locator('[data-testid="settings-canvas-follows-work"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot('3a-settings-row');
  await page.click('[data-testid="settings-canvas-follows-work"] >> text=Open');
  await page.waitForTimeout(400);
  const saved = await page.evaluate(() => window.piDesktop.invoke('settings:get', undefined));
  check(saved.canvasFollowsWork === true, 'the Settings row saves the choice');
  await page.click('[data-testid="settings-back"]').catch(() => page.keyboard.press('Escape'));
  await page.waitForTimeout(500);
  await setMessages([
    ...turn1,
    user('u2', 'now check git'),
    assistant('a3', [call('c3', 'bash', { command: 'git status' })]),
    result('c3', 'bash', 'On branch main\nnothing to commit'),
  ]);
  await page.waitForTimeout(1500);
  check(await railOpen(), 'with the setting on, the work opens the canvas');
  await shot('3-setting-on-opens');
} catch (err) {
  check(false, `probe threw: ${err?.message ?? err}`);
}
await finish();
