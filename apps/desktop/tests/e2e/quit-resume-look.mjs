/**
 * QUIT MID-REPLY, OPEN AGAIN, IT CARRIES ON (D22, the user 2026-11-26: "closing an app
 * mid session should gracefully pause it and then resume (same functionality as the
 * pause/resume button we have) automatically, place a setting in the settings menu
 * that stops this from automatically resuming and alternatively hides the pause
 * button").
 *
 * One home across three launches (no model; the mock pi):
 *   1. a chat with a reply running (played in) — the app is quit; main must hold the
 *      quit while the window pauses, and write down the chat (quit-paused.json);
 *   2. launched again: that chat is on screen with "Session stopped" counting down,
 *      then it carries on by itself (the resume message goes out), and the record is
 *      gone;
 *   3. auto-resume off (Settings → Agent → Pausing: Wait for me), quit mid-reply,
 *      launched again: the card waits with Resume. Settings → Agent shot, and the
 *      Pause button hidden (Hide) with a reply running.
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/quit-resume-look.mjs
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'quit-resume-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Not '…-resume': a name ending in six letters reads as a throwaway home and is deleted.
const home = probeHome('quitpause', { stable: true });
const sessions = path.join(home, '.pi', 'agent', 'sessions', 'proj');
rmSync(sessions, { recursive: true, force: true });
mkdirSync(sessions, { recursive: true });
const marker = path.join(home, '.bobble', 'quit-paused.json');
rmSync(marker, { force: true });
const chatFile = path.join(sessions, 'release-notes.jsonl');
const row = (o) => JSON.stringify(o);
writeFileSync(
  chatFile,
  [
    row({ type: 'session', version: 3, id: 'release-notes', timestamp: 't', cwd: home }),
    row({
      type: 'message',
      id: 'u1',
      parentId: null,
      timestamp: 't',
      message: { role: 'user', content: 'Write the release notes', timestamp: 1 },
    }),
    row({
      type: 'message',
      id: 'a1',
      parentId: 'u1',
      timestamp: 't',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'Here are the notes for this release: the composer' }],
        stopReason: 'aborted',
        timestamp: 2,
      },
    }),
  ].join('\n'),
);
const failures = [];
const note = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures.push(msg);
};

async function launch(tag) {
  const run = await launchApp(`quit-resume-${tag}`, {
    env: { HOME: home, PI_E2E_NO_SERVER: '1' },
    args: ['--', '--piE2E=1'],
    waitFor: '[data-testid="composer-input"]',
  });
  await run.page.setViewportSize({ width: 1200, height: 800 });
  await run.page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await run.page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 15_000,
  });
  return run;
}

/** Open the chat from the sidebar and play a reply in as running. */
async function runReply(page) {
  if (
    (await page.evaluate(() => window.__pi_store().getState().session?.sessionFile)) !== chatFile
  ) {
    await page.click('[data-testid="chat-row-Write the release notes"]', { timeout: 15_000 });
    await page.waitForFunction(
      (f) => window.__pi_store().getState().session?.sessionFile === f,
      chatFile,
      { timeout: 10_000 },
    );
  }
  await sleep(500);
  await page.evaluate(() => {
    const s = window.__pi_store();
    s.setState({
      agent: { ...s.getState().agent, isStreaming: true },
      promptInFlight: true,
      pausedChat: null,
    });
  });
  await sleep(300);
}

/** Quit the way ⌘Q does, and wait for the process to be gone. */
async function quit(app) {
  const t0 = Date.now();
  const closed = new Promise((r) => app.once('close', r));
  await app.evaluate(({ app: a }) => {
    setTimeout(() => a.quit(), 20);
  });
  await Promise.race([closed, sleep(15_000)]);
  return Date.now() - t0;
}

try {
  // 1. Running, then quit.
  {
    const { app, page, finish } = await launch('1');
    await runReply(page);
    await page.screenshot({ path: path.join(OUT, `${LABEL}-1-running.png`) });
    const ms = await quit(app);
    const rec = existsSync(marker) ? JSON.parse(readFileSync(marker, 'utf8')) : null;
    console.log('quit took', ms, 'ms; record', JSON.stringify(rec));
    note(rec !== null && rec.sessionFile === chatFile, 'the quit wrote down the chat it paused');
    note(ms < 6000, `the quit did not hang (${ms} ms)`);
    await finish().catch(() => undefined);
  }

  // 2. Launched again: the chat, the card, and it carries on.
  {
    const { page, finish } = await launch('2');
    const opened = await page
      .waitForFunction((f) => window.__pi_store().getState().session?.sessionFile === f, chatFile, {
        timeout: 15_000,
      })
      .then(() => true)
      .catch(() => false);
    note(opened, 'the next launch opened the paused chat');
    const card = await page
      .waitForSelector('[data-testid="session-stopped"]', { timeout: 8000 })
      .then(() => true)
      .catch(() => false);
    const why = await page.evaluate(
      () => document.querySelector('[data-testid="session-stopped-why"]')?.textContent ?? null,
    );
    console.log('card', card, 'says', why);
    await page.screenshot({ path: path.join(OUT, `${LABEL}-2-reopened.png`) });
    note(
      card && (why ?? '').includes('closed during this reply'),
      'it says the reply was stopped by the close',
    );
    note(!existsSync(marker), 'the record is taken (gone)');
    await sleep(4000);
    const after = await page.evaluate(() => {
      const s = window.__pi_store().getState();
      return {
        paused: s.pausedChat !== null,
        users: s.messages.filter((m) => m.kind === 'user').map((m) => m.text.slice(0, 40)),
        busy: s.agent.isStreaming || s.promptInFlight,
      };
    });
    console.log('after the countdown', JSON.stringify(after));
    await page.screenshot({ path: path.join(OUT, `${LABEL}-3-resumed.png`) });
    note(!after.paused && after.users.length >= 2, 'it carried on by itself (a resume went out)');
    // Turn auto-resume off for the next round, the way Settings does.
    await page.evaluate(() => window.__settings_store().getState().update({ autoResume: false }));
    await sleep(400);
    await finish().catch(() => undefined);
  }

  // 3. Auto-resume off: quit mid-reply, the card waits.
  {
    const { app, page, finish } = await launch('3');
    await page.waitForTimeout(1500);
    await runReply(page);
    await quit(app);
    await finish().catch(() => undefined);
  }
  {
    const { page, finish } = await launch('4');
    await page
      .waitForSelector('[data-testid="session-stopped"]', { timeout: 15_000 })
      .catch(() => undefined);
    await sleep(3500);
    const waiting = await page.evaluate(() => ({
      card: document.querySelector('[data-testid="session-stopped"]') !== null,
      counting: document.querySelector('[data-testid="auto-resume-cancel"]') !== null,
      paused: window.__pi_store().getState().pausedChat !== null,
    }));
    console.log('auto-resume off', JSON.stringify(waiting));
    await page.screenshot({ path: path.join(OUT, `${LABEL}-4-waits.png`) });
    note(
      waiting.card && waiting.paused && !waiting.counting,
      'with auto-resume off it waits with Resume',
    );
    // Settings → Agent → Pausing.
    await page.click('[data-testid="profile-button"]', { timeout: 5000 });
    await sleep(300);
    await page.click('[data-testid="open-settings"]', { timeout: 5000 });
    await sleep(600);
    await page.click('[data-testid="settings-nav-agent"]', { timeout: 5000 });
    await sleep(700);
    await page.evaluate(() =>
      document
        .querySelector('[data-testid="settings-pause-button"]')
        ?.scrollIntoView({ block: 'center' }),
    );
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, `${LABEL}-5-settings.png`) });
    const hide = page.locator('[data-testid="settings-pause-button"] [role="radio"]', {
      hasText: 'Hide',
    });
    if ((await hide.count()) > 0) await hide.first().click();
    else
      await page.evaluate(() =>
        window.__settings_store().getState().update({ showPauseButton: false }),
      );
    await sleep(400);
    await page.keyboard.press('Escape');
    await sleep(400);
    await runReply(page);
    const keys = await page.evaluate(() => ({
      pause: document.querySelector('[data-testid="composer-pause"]') !== null,
      stop: document.querySelector('[data-testid="composer-stop"]') !== null,
      setting: window.__settings_store().getState().settings.showPauseButton,
    }));
    console.log('pause hidden', JSON.stringify(keys));
    const stop = await page.locator('[data-testid="composer-stop"]').first().boundingBox();
    if (stop !== null) {
      await page.screenshot({
        path: path.join(OUT, `${LABEL}-6-no-pause.png`),
        clip: { x: stop.x - 260, y: stop.y - 40, width: 340, height: 90 },
      });
    }
    note(!keys.pause && keys.stop && keys.setting === false, 'Pause hidden: Stop stands alone');
    await page.evaluate(() =>
      window.__settings_store().getState().update({ showPauseButton: true, autoResume: true }),
    );
    await sleep(300);
    await page.evaluate(() => {
      const s = window.__pi_store();
      s.setState({ agent: { ...s.getState().agent, isStreaming: false }, promptInFlight: false });
    });
    await finish().catch(() => undefined);
  }
} catch (e) {
  note(false, `threw: ${e instanceof Error ? e.message : e}`);
}
rmSync(marker, { force: true });
console.log(
  failures.length === 0 ? 'quit-resume-look OK' : `quit-resume-look: ${failures.length} failure(s)`,
);
process.exitCode = failures.length === 0 ? 0 : 1;
