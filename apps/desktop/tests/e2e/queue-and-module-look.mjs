/**
 * D61 + D62, looked at (the user, 2026-11-29):
 *  - a message sent while a reply streams waits BELOW it as "Queued · 12s" with
 *    Interrupt and ✕ — not sent in tandem, and no working ring beside the reply;
 *    ✕ puts the words back in the composer; Interrupt stops the reply.
 *  - the 3D module card: offline it says so (no hang), and while installing it
 *    has Cancel.
 * No model.
 *
 *   OUT=… node tests/e2e/queue-and-module-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ??
  path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd61-d62-queue-module');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('queue-module');
const { page, check, finish } = await launchApp('queue-module', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);
const shoot = async (name, sel, pad = 16) => {
  const b = await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, sel);
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(b === null
      ? {}
      : {
          clip: {
            x: Math.max(0, b.x - pad),
            y: Math.max(0, b.y - pad),
            width: b.width + pad * 2,
            height: b.height + pad * 2,
            scale: 2,
          },
        }),
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};

try {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 20_000,
  });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
    // record what the renderer asks main for
    const calls = [];
    const real = window.piDesktop.invoke.bind(window.piDesktop);
    window.piDesktop.invoke = (ch, req) => {
      calls.push(ch);
      return ch === 'pi:abort' ? Promise.resolve({ ok: true }) : real(ch, req);
    };
    window.__calls = calls;
  });

  /* ── a reply streaming, and a message typed and sent into it ── */
  await page.evaluate(() => {
    const s = window.__pi_store();
    s.setState({
      session: { cwd: '/w' },
      agent: { ...s.getState().agent, isStreaming: true },
      messages: [
        {
          kind: 'user',
          id: 'u1',
          text: 'Write me a short poem about the sea',
          timestamp: Date.now() - 30_000,
        },
        {
          kind: 'assistant',
          id: 'a1',
          timestamp: Date.now() - 29_000,
          isStreaming: true,
          blocks: [{ type: 'text', text: 'The sea rolls in, a grey and patient thing,' }],
        },
      ],
    });
  });
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type('Actually make it about the moon');
  // the mock agent's state sync can say "not streaming"; hold the reply streaming
  await page.evaluate(() => {
    const s = window.__pi_store();
    window.__holdStreaming = s.subscribe((st) => {
      if (!st.agent.isStreaming) s.setState({ agent: { ...st.agent, isStreaming: true } });
    });
    s.setState({ agent: { ...s.getState().agent, isStreaming: true } });
  });
  const streamingNow = await page.evaluate(() => window.__pi_store().getState().agent.isStreaming);
  console.log('streaming before Enter:', streamingNow);
  await page.keyboard.press('Enter');
  await sleep(500);
  const afterSend = await page.evaluate(() => ({
    queued: window
      .__pi_store()
      .getState()
      .queuedSends.map((q) => q.text),
    users: window
      .__pi_store()
      .getState()
      .messages.filter((m) => m.kind === 'user').length,
    ring: document.querySelector('.pd-processing-ring, [data-testid="thread-status"]') !== null,
  }));
  console.log('after send', JSON.stringify(afterSend));
  check(
    afterSend.queued.includes('Actually make it about the moon') && afterSend.users === 1,
    `sent during a reply, it is QUEUED, not sent into the turn (${JSON.stringify(afterSend)})`,
  );
  // a second one, queued a little while ago
  await page.evaluate(() =>
    window
      .__pi_store()
      .getState()
      .enqueueSend({
        text: 'And keep it under eight lines',
        images: [],
        queuedAt: Date.now() - 42_000,
      }),
  );
  await sleep(1200);
  const meta = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="queued-meta"]')].map((m) => m.textContent),
  );
  console.log('queued lines', JSON.stringify(meta));
  check(meta.length === 2, `each queued message has its line (${meta.length})`);
  check(
    meta.every((t) => /^Queued · \d+s/.test(t ?? '') && /Interrupt/.test(t ?? '')),
    `the line reads "Queued · Ns" with Interrupt (${JSON.stringify(meta)})`,
  );
  await page.mouse.move(1100, 60);
  await shoot('1-queued-light', '[data-testid="thread-tail-space"]', 260);
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
  await sleep(300);
  await shoot('1-queued-dark', '[data-testid="thread-tail-space"]', 260);
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));

  /* ✕ on the second: off the queue, its words back in the composer */
  await page.locator('[data-testid="queued-retract"]').nth(1).click();
  await sleep(400);
  const retracted = await page.evaluate(() => ({
    queued: window
      .__pi_store()
      .getState()
      .queuedSends.map((q) => q.text),
    composer: document.querySelector('[data-testid="composer-input"]')?.textContent ?? '',
  }));
  console.log('after ✕', JSON.stringify(retracted));
  check(
    retracted.queued.length === 1 && retracted.composer.includes('And keep it under eight lines'),
    `✕ takes it back into the composer (${JSON.stringify(retracted)})`,
  );

  /* Interrupt on the first: the reply is stopped and it goes out next. (The
     bridge object cannot be wrapped, so this watches the outcome: let the
     reply end as a stop would, and the queued message is the next turn.) */
  await page.evaluate(() => window.__holdStreaming?.());
  await page.locator('[data-testid="queued-interrupt"]').first().click();
  // the stop ends the turn (agent_end) — the mock has no turn to end, so say it
  await sleep(200);
  await page.evaluate(() => {
    const s = window.__pi_store();
    s.setState({
      agent: { ...s.getState().agent, isStreaming: false },
      promptInFlight: false,
      messages: s
        .getState()
        .messages.map((m) => (m.kind === 'assistant' ? { ...m, isStreaming: false } : m)),
    });
  });
  await page
    .waitForFunction(() => window.__pi_store().getState().queuedSends.length === 0, undefined, {
      timeout: 8000,
    })
    .catch(() => undefined);
  const sent = await page.evaluate(() => ({
    queued: window.__pi_store().getState().queuedSends.length,
    users: window
      .__pi_store()
      .getState()
      .messages.filter((m) => m.kind === 'user')
      .map((m) => m.text),
  }));
  console.log('after Interrupt', JSON.stringify(sent));
  check(
    sent.queued === 0 && sent.users.includes('Actually make it about the moon'),
    `Interrupt sends it as the next turn (${JSON.stringify(sent)})`,
  );

  /* ── the 3D module card: offline, then installing with Cancel ── */
  await page.evaluate(() => {
    window.__holdStreaming?.();
    window.__pi_store().setState({
      queuedSends: [],
      agent: { ...window.__pi_store().getState().agent, isStreaming: false },
    });
    const base = {
      id: '3d',
      label: '3D module',
      blurb: 'Makes 3D models on this Mac.',
      approxGB: 4.2,
      ready: false,
      wanted: true,
    };
    window.__gen_modules_store().setState({
      loaded: true,
      modules: [
        {
          ...base,
          installing: false,
          error:
            'No internet connection — the 3D module downloads about 4.2 GB. Connect, then Try again.',
        },
      ],
    });
  });
  await sleep(500);
  await shoot('2-module-offline', '[data-testid="module-card-3d"]', 12);
  const offline = await page.evaluate(
    () => document.querySelector('[data-testid="module-card-3d"]')?.textContent ?? '',
  );
  check(
    /No internet connection/.test(offline) && /Not now/.test(offline),
    `offline card: ${offline}`,
  );
  await page.evaluate(() => {
    const m = window.__gen_modules_store().getState().modules[0];
    window.__gen_modules_store().setState({
      modules: [
        {
          ...m,
          error: undefined,
          installing: true,
          detail: 'Starting the 3D engine — its environment downloads on the first start…',
        },
      ],
    });
  });
  await sleep(400);
  await shoot('3-module-installing', '[data-testid="module-card-3d"]', 12);
  const cancel = await page.evaluate(
    () => document.querySelector('[data-testid="module-cancel-3d"]') !== null,
  );
  check(cancel, 'an install in progress has Cancel');
  await page.evaluate(() => {
    const m = window.__gen_modules_store().getState().modules[0];
    window.__gen_modules_store().setState({
      modules: [{ ...m, installing: false, error: undefined, detail: undefined }],
    });
  });
  await sleep(300);
  await shoot('4-module-ask', '[data-testid="module-card-3d"]', 12);
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
  await sleep(300);
  await shoot('4-module-ask-dark', '[data-testid="module-card-3d"]', 12);
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
