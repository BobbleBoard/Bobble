/**
 * THE BAR UNDER A MESSAGE: WHEN, READ ALOUD, REWIND (D38, the user 2026-11-26).
 *
 * "add a button next to the bottom of message hover stuff w/ copy and such a
 * timestamp (time ago w/ hover for stamp), read aloud, and then instead of the
 * current 'retry' button make it a 'rewind' button that moves the latest user
 * message back into the composer and removes up until there from context,
 * literally rewinding, this requires a confirm from a popup".
 *
 * A real conversation with the mock pi (alpha, bravo, charlie: three turns, each
 * recorded in pi's session, which forks like pi's). Then, on bravo's reply:
 *  - the bar: its controls in order, "2 hours ago" (the thread's clock set back),
 *    and the whole stamp in the tooltip over it;
 *  - Read aloud: the page's speech engine stubbed so nothing is heard; what it
 *    was handed, Stop while reading, and Stop stopping. The real engine is also
 *    asked to speak a word at volume 0, to see it runs in the app;
 *  - Rewind: the dialog (Cancel leaves everything), then Rewind: the thread is
 *    back to alpha's turn, "bravo" is in the composer, pi's own list of the
 *    chat's messages is back to alpha alone, and sending again answers it.
 *
 *   TAG=before|after OUT=… node tests/e2e/message-bar-look.mjs
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd38-message-bar'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG === 'after';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One scripted reply, in the shape pi streams it. */
function turn(match, reply) {
  const msg = {
    role: 'assistant',
    content: [{ type: 'text', text: reply }],
    api: 'openai-completions',
    provider: 'llamacpp',
    model: 'qwen3.6-27b',
    usage: { input: 20, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 30 },
    stopReason: 'stop',
    timestamp: Date.now(),
  };
  return {
    match,
    response: { success: true },
    steps: [
      { emit: { type: 'agent_start' } },
      { delayMs: 3, emit: { type: 'turn_start' } },
      { emit: { type: 'message_start', message: { role: 'assistant', content: [] } } },
      {
        delayMs: 40,
        emit: {
          type: 'message_update',
          message: { role: 'assistant', content: [{ type: 'text', text: reply }] },
          assistantMessageEvent: {
            type: 'text_delta',
            contentIndex: 0,
            delta: reply,
            partial: { role: 'assistant', content: [{ type: 'text', text: reply }] },
          },
        },
      },
      { emit: { type: 'message_end', message: msg } },
      { emit: { type: 'turn_end', message: msg, toolResults: [] } },
      { emit: { type: 'agent_end', messages: [msg] } },
    ],
  };
}

const MODEL = {
  id: 'qwen3.6-27b',
  name: 'Qwen3.6 27B Q6',
  api: 'openai-completions',
  provider: 'llamacpp',
  baseUrl: 'http://127.0.0.1:8080/v1',
  reasoning: true,
  input: ['text', 'image'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 131072,
  maxTokens: 16384,
};
rmSync(probeHome('messagebar', { stable: true }), { recursive: true, force: true });
const home = probeHome('messagebar', { stable: true });
const fixture = path.join(home, 'message-bar-fixture.json');
writeFileSync(
  fixture,
  JSON.stringify({
    name: 'message-bar',
    state: {
      model: MODEL,
      sessionFile: '/mock/sessions/message-bar-0.jsonl',
      sessionId: 'mock-message-bar',
    },
    models: [MODEL],
    prompts: [
      turn('alpha', 'Reply to alpha: the **first** answer, with a [link](https://example.com).'),
      turn('bravo', 'Reply to bravo: the second answer.\n\n```bash\nnpm test\n```\n\nThat is all.'),
      turn('charlie', 'Reply to charlie: the third answer.'),
      turn('bravo', 'Reply to bravo, again: asked a second time.'),
    ],
  }),
);

const { page, check, finish } = await launchApp('message-bar-look', {
  fixture,
  // No chat server: sends go straight to the mock pi (pi-connect's no-server path).
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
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

const dismissBlockers = async () => {
  for (let i = 0; i < 4; i++) {
    const open = await page.evaluate(
      () => document.querySelector('.pd-dialog-overlay[data-state="open"]') !== null,
    );
    if (!open) return;
    await page.evaluate(() =>
      window.__model_selection_store?.().setState({ pendingDownload: null }),
    );
    await page.keyboard.press('Escape');
    await sleep(250);
  }
};
const send = async (text) => {
  await dismissBlockers();
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
};
const threadHas = (text, ms = 12_000) =>
  page
    .waitForFunction(
      (t) => (document.querySelector('[data-testid="chat-scroll"]')?.textContent ?? '').includes(t),
      text,
      { timeout: ms },
    )
    .then(() => true)
    .catch(() => false);
const userTexts = () =>
  page.evaluate(() =>
    window
      .__pi_store()
      .getState()
      .messages.filter((m) => m.kind === 'user')
      .map((m) => m.text),
  );
const piList = () =>
  page.evaluate(() =>
    window.piDesktop
      .invoke('pi:get-fork-messages', undefined)
      .then((r) => (r.success ? r.messages.map((m) => m.text) : null)),
  );
/** The reply row holding `needle`, hovered so its bar shows; its box. */
const hoverReply = async (needle) => {
  const row = page.locator('.pd-msg--assistant', { hasText: needle }).first();
  await row.scrollIntoViewIfNeeded();
  await row.hover();
  await sleep(350);
  return row;
};
const readBar = (needle) =>
  page.evaluate((n) => {
    const row = [...document.querySelectorAll('.pd-msg--assistant')].find((el) =>
      (el.textContent ?? '').includes(n),
    );
    const bar = row?.querySelector('.pd-msg-action-bar');
    if (bar === null || bar === undefined) return null;
    return {
      controls: [...bar.children].map(
        (c) =>
          c.getAttribute('aria-label') ??
          c.querySelector('[aria-label]')?.getAttribute('aria-label') ??
          (c.textContent ?? '').trim(),
      ),
      time: bar.querySelector('[data-testid="msg-time"]')?.textContent ?? null,
      box: (() => {
        const r = row.getBoundingClientRect();
        const b = bar.getBoundingClientRect();
        return { x: r.x, y: b.y, width: Math.max(r.width, 420), height: b.height };
      })(),
    };
  }, needle);

try {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 15_000,
  });
  await page.evaluate(() => {
    const llm = window.__llm_store?.();
    if (llm)
      llm.setState((s) => ({ status: { ...s.status, downloadedModelIds: ['probe-model'] } }));
  });

  await send('alpha: the first question');
  const a1 = await threadHas('Reply to alpha');
  await sleep(400);
  await send('bravo: the second question');
  const a2 = await threadHas('Reply to bravo: the second');
  await sleep(400);
  await send('charlie: the third question');
  const a3 = await threadHas('Reply to charlie');
  await sleep(600);
  console.log('conversation', JSON.stringify({ a1, a2, a3, users: await userTexts() }));

  // The thread's clock two hours back, so the bar says what the user's shot does.
  await page.evaluate(() => {
    const back = 2 * 3600_000 + 5 * 60_000;
    window.__pi_store().setState((s) => ({
      messages: s.messages.map((m) => ({ ...m, timestamp: m.timestamp - back })),
    }));
  });
  await sleep(300);

  await hoverReply('Reply to bravo');
  const bar = await readBar('Reply to bravo');
  console.log('bar', JSON.stringify(bar));
  if (bar !== null) {
    await png('1-bar', {
      x: bar.box.x - 12,
      y: bar.box.y - 70,
      width: bar.box.width + 24,
      height: bar.box.height + 84,
    });
  }

  // Your own message's bar: the time first, then copy and edit.
  const userRow = page.locator('.pd-msg--user', { hasText: 'charlie' }).first();
  await userRow.hover();
  await sleep(350);
  const ub = await userRow.boundingBox();
  if (ub !== null) {
    await png('1b-user-bar', {
      x: ub.x + ub.width - 420,
      y: ub.y,
      width: 432,
      height: ub.height + 12,
    });
  }

  const userBar = await page.evaluate(() => {
    const row = document.querySelector('.pd-msg--user');
    const bar = row?.querySelector('.pd-msg-action-bar');
    return bar
      ? [...bar.children].map(
          (c) =>
            c.getAttribute('aria-label') ??
            c.querySelector('[aria-label]')?.getAttribute('aria-label') ??
            (c.textContent ?? '').trim(),
        )
      : null;
  });
  console.log('user bar', JSON.stringify(userBar));

  let stamp = null;
  let spoken = null;
  let speechEngine = null;
  let readingState = null;
  let stopped = null;
  let dialog = null;
  let cancelKept = null;
  let after = null;
  let resent = null;

  if (AFTER) {
    // The stamp on hover.
    const time = page
      .locator('.pd-msg--assistant', { hasText: 'Reply to bravo' })
      .locator('[data-testid="msg-time"]');
    await time.hover();
    await sleep(900);
    stamp = await page.evaluate(
      () => document.querySelector('[role="tooltip"]')?.textContent ?? null,
    );
    console.log('stamp', JSON.stringify(stamp));
    const bb = await readBar('Reply to bravo');
    if (bb !== null) {
      await png('2-stamp', {
        x: bb.box.x - 12,
        y: bb.box.y - 70,
        width: bb.box.width + 24,
        height: bb.box.height + 120,
      });
    }

    // The real speech engine, silently: does it run in the app?
    speechEngine = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const s = window.speechSynthesis;
          const u = new SpeechSynthesisUtterance('test');
          u.volume = 0;
          let started = false;
          u.onstart = () => {
            started = true;
          };
          u.onend = () => resolve({ voices: s.getVoices().length, started, ended: true });
          u.onerror = (e) => resolve({ voices: s.getVoices().length, started, error: e.error });
          s.speak(u);
          setTimeout(() => resolve({ voices: s.getVoices().length, started, timeout: true }), 6000);
        }),
    );
    console.log('engine', JSON.stringify(speechEngine));

    // Read aloud, with the engine stubbed: nothing is heard.
    await page.evaluate(() => {
      window.__spoken = [];
      window.__cancels = 0;
      const s = window.speechSynthesis;
      s.speak = (u) => window.__spoken.push(u.text);
      s.cancel = () => {
        window.__cancels += 1;
      };
    });
    await hoverReply('Reply to bravo');
    const readBtn = page
      .locator('.pd-msg--assistant', { hasText: 'Reply to bravo' })
      .locator('[data-testid="msg-read-aloud"]');
    await readBtn.click();
    await sleep(300);
    spoken = await page.evaluate(() => window.__spoken);
    readingState = {
      pressed: await readBtn.getAttribute('aria-pressed'),
      label: await readBtn.getAttribute('aria-label'),
    };
    console.log('reading', JSON.stringify({ spoken, readingState }));
    const rb = await readBar('Reply to bravo');
    if (rb !== null) {
      await png('3-reading', {
        x: rb.box.x - 12,
        y: rb.box.y - 70,
        width: rb.box.width + 24,
        height: rb.box.height + 84,
      });
    }
    await readBtn.click();
    await sleep(300);
    stopped = {
      pressed: await readBtn.getAttribute('aria-pressed'),
      label: await readBtn.getAttribute('aria-label'),
      cancels: await page.evaluate(() => window.__cancels),
    };
    console.log('stopped', JSON.stringify(stopped));

    // Rewind: Cancel first.
    await hoverReply('Reply to bravo');
    const rewindBtn = page
      .locator('.pd-msg--assistant', { hasText: 'Reply to bravo' })
      .locator('[data-testid="msg-rewind"]');
    await rewindBtn.click();
    await page.waitForSelector('[data-testid="rewind-dialog"]', { timeout: 4000 });
    await sleep(400);
    dialog = await page.evaluate(() => ({
      title: document.querySelector('[data-testid="rewind-dialog"] h2')?.textContent ?? null,
      quote: document.querySelector('[data-testid="rewind-quote"]')?.textContent ?? null,
      sentence: document.querySelector('[data-testid="rewind-sentence"]')?.textContent ?? null,
    }));
    console.log('dialog', JSON.stringify(dialog));
    await png('4-dialog');
    await page.click('[data-testid="rewind-dialog"] button:has-text("Cancel")');
    await sleep(500);
    cancelKept = { users: await userTexts(), pi: await piList() };
    console.log('cancel', JSON.stringify(cancelKept));

    // Rewind for real.
    const fileBefore = await page.evaluate(
      () => window.__pi_store().getState().session?.sessionFile ?? null,
    );
    await hoverReply('Reply to bravo');
    await rewindBtn.click();
    await page.waitForSelector('[data-testid="rewind-dialog"]', { timeout: 4000 });
    await sleep(300);
    await page.click('[data-testid="rewind-confirm"]');
    await page
      .waitForSelector('[data-testid="rewind-dialog"]', { state: 'detached', timeout: 8000 })
      .catch(() => undefined);
    await sleep(700);
    after = {
      users: await userTexts(),
      pi: await piList(),
      composer: await page.evaluate(
        () => document.querySelector('[data-testid="composer-input"]')?.textContent ?? null,
      ),
      thread: await page.evaluate(
        () => document.querySelector('[data-testid="chat-scroll"]')?.textContent ?? '',
      ),
      fileBefore,
      fileAfter: await page.evaluate(
        () => window.__pi_store().getState().session?.sessionFile ?? null,
      ),
      problem: await page.evaluate(
        () => document.querySelector('[data-testid="rewind-problem"]')?.textContent ?? null,
      ),
    };
    console.log('after', JSON.stringify({ ...after, thread: after.thread.slice(0, 160) }));
    await png('5-rewound');

    // Sent again from the composer.
    await page.click('[data-testid="composer-input"]');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    const again = await threadHas('Reply to bravo, again');
    await sleep(500);
    resent = { again, users: await userTexts(), pi: await piList() };
    console.log('resent', JSON.stringify(resent));
    await png('6-resent');
  }

  if (AFTER) {
    check(a1 && a2 && a3, 'three turns with the mock pi');
    check(
      bar !== null &&
        JSON.stringify(bar.controls.filter((c) => !/tok\/s/.test(c))) ===
          JSON.stringify(['Copy message', 'Read aloud', 'Rewind', '2 hours ago']),
      `the reply's bar: copy, read aloud, rewind, speed, when (${JSON.stringify(bar?.controls)})`,
    );
    check(
      userBar !== null && userBar[0] === '2 hours ago',
      `your message's bar starts with when (${JSON.stringify(userBar)})`,
    );
    check(
      stamp !== null && /^[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}\s?[AP]M$/.test(stamp),
      `the whole stamp on hover (${stamp})`,
    );
    check(
      speechEngine !== null && speechEngine.ended === true,
      `the Mac's speech engine runs in the app (${JSON.stringify(speechEngine)})`,
    );
    check(
      spoken !== null &&
        spoken.join(' ') ===
          'Reply to bravo: the second answer. There is a code block here. That is all.',
      `read aloud says the reply, not its code (${JSON.stringify(spoken)})`,
    );
    check(
      readingState?.pressed === 'true' && readingState.label === 'Stop reading',
      'while reading, the control is Stop',
    );
    check(
      stopped?.pressed === 'false' && stopped.label === 'Read aloud' && stopped.cancels > 0,
      'Stop stops it',
    );
    check(
      dialog?.title === 'Rewind to before this message?' &&
        dialog.quote === 'bravo: the second question' &&
        /the message you sent after it/.test(dialog.sentence ?? ''),
      'the dialog names the message and what goes with it',
    );
    check(
      cancelKept?.users.length === 3 && cancelKept.pi?.length === 3,
      'Cancel leaves the chat and pi as they were',
    );
    check(
      after !== null &&
        JSON.stringify(after.users) === JSON.stringify(['alpha: the first question']),
      `rewound, the thread is back to the first turn (${JSON.stringify(after?.users)})`,
    );
    check(
      after !== null &&
        !after.thread.includes('Reply to bravo') &&
        !after.thread.includes('charlie'),
      'the reply and the later turn are gone from the page',
    );
    check(
      after !== null && after.pi !== null && after.pi.length === 1 && after.pi[0].includes('alpha'),
      `and from what pi holds (${JSON.stringify(after?.pi)})`,
    );
    check(
      after?.composer === 'bravo: the second question',
      `the message is back in the composer (${JSON.stringify(after?.composer)})`,
    );
    check(
      after !== null && after.fileAfter !== after.fileBefore,
      `pi is on the rewound branch (${after?.fileBefore} → ${after?.fileAfter})`,
    );
    check(
      resent?.again === true &&
        resent.pi?.length === 2 &&
        JSON.stringify(resent.users) ===
          JSON.stringify(['alpha: the first question', 'bravo: the second question']),
      `sent again, it is answered on the rewound chat (${JSON.stringify(resent)})`,
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
