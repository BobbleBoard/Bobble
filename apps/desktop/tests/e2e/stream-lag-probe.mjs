/**
 * WHAT A STREAMED TOKEN COSTS IN A HEAVY CHAT.
 *
 * The user (2026-11-23): "significant lag/performance issues in the app
 * unresponsiveness and such specifically noticed after swapping back between
 * different apps". The composer's re-prime (chat/composer/attachment-prefill.ts) ran
 * on every change to the thread and parsed the whole resident conversation — its
 * screenshots as base64 — before asking whether a prime could happen at all.
 *
 * A chat with forty screenshots in its resident conversation (about 12 MB of JSON),
 * a turn streaming 200 tokens into it, then the window "coming back" (focus) with
 * the turn over. Measured: main-thread long tasks (over 50 ms) and their total, plus
 * what one parse of that conversation costs on this Mac.
 *
 *   node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/stream-lag-probe.mjs
 */
import { launchApp, probeHome } from './harness.mjs';

const home = probeHome('stream-lag');
const { page, check, finish } = await launchApp('stream-lag', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

try {
  const result = await page.evaluate(async () => {
    const store = window.__pi_store();
    // ~300 KB of base64 per screenshot, as a browser/computer-use chat carries.
    const shot = `data:image/png;base64,${'A'.repeat(300_000)}`;
    const wire = [{ role: 'system', content: 'You are Bobble.' }];
    const messages = [];
    for (let i = 0; i < 40; i += 1) {
      wire.push({
        role: 'user',
        content: [
          { type: 'text', text: `look ${i}` },
          { type: 'image_url', image_url: { url: shot } },
        ],
      });
      wire.push({ role: 'assistant', content: `seen ${i}` });
      messages.push({ kind: 'user', id: `u${i}`, text: `look ${i}`, timestamp: i });
      messages.push({
        kind: 'assistant',
        id: `a${i}`,
        blocks: [{ type: 'text', text: `seen ${i}` }],
        timestamp: i,
        stopReason: 'stop',
      });
    }
    const json = JSON.stringify(wire);
    const t0 = performance.now();
    JSON.parse(json);
    const parseMs = performance.now() - t0;

    const long = [];
    const obs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) long.push(e.duration);
    });
    obs.observe({ type: 'longtask', buffered: false });

    store.setState((s) => ({
      messages,
      extensionStatus: { ...s.extensionStatus, 'harness-prefill-history': json },
    }));
    await new Promise((r) => setTimeout(r, 500));
    long.length = 0;

    // A turn streams 200 tokens.
    store.setState((s) => ({
      agent: { ...s.agent, isStreaming: true },
      messages: [
        ...s.messages,
        {
          kind: 'assistant',
          id: 'live',
          blocks: [{ type: 'text', text: '' }],
          timestamp: 99,
          isStreaming: true,
        },
      ],
    }));
    const s0 = performance.now();
    for (let i = 0; i < 200; i += 1) {
      store.setState((s) => {
        const msgs = s.messages.slice();
        const last = msgs[msgs.length - 1];
        msgs[msgs.length - 1] = {
          ...last,
          blocks: [{ type: 'text', text: `${last.blocks[0].text}tok ` }],
        };
        return { messages: msgs };
      });
      await new Promise((r) => setTimeout(r, 10));
    }
    const streamMs = performance.now() - s0;
    const streamLong = long.splice(0);

    // The turn ends; the window comes back.
    store.setState((s) => ({ agent: { ...s.agent, isStreaming: false } }));
    window.dispatchEvent(new Event('focus'));
    await new Promise((r) => setTimeout(r, 1500));
    const backLong = long.splice(0);
    obs.disconnect();
    const sum = (a) => Math.round(a.reduce((x, y) => x + y, 0));
    return {
      jsonMB: +(json.length / 1e6).toFixed(1),
      parseMs: Math.round(parseMs),
      streamMs: Math.round(streamMs),
      streamLongTasks: streamLong.length,
      streamLongMs: sum(streamLong),
      backLongTasks: backLong.length,
      backLongMs: sum(backLong),
    };
  });
  console.log(JSON.stringify(result, null, 2));
  check(
    result.streamLongMs < 500,
    `streaming 200 tokens stays smooth (${result.streamLongMs} ms of long tasks)`,
  );
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
