/**
 * The working row, looked at (the shimmer label, the working mark, the spinner) after
 * they got their own compositing layers (gpu-load-probe.mjs has why).
 *
 *   node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/working-look.mjs
 */
import { launchApp, probeHome } from './harness.mjs';

const home = probeHome('working-look');
const { page, shot, check, finish } = await launchApp('working-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
try {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    const store = window.__pi_store();
    store.setState((s) => ({
      agent: { ...s.agent, isStreaming: true, agentStartedAt: Date.now() },
      messages: [
        { kind: 'user', id: 'u1', text: 'make a motion graphic', timestamp: 1 },
        {
          kind: 'assistant',
          id: 'a1',
          timestamp: 2,
          isStreaming: true,
          blocks: [
            { type: 'thinking', thinking: 'Planning the scenes.' },
            { type: 'toolCall', id: 'c1', name: 'bash', arguments: { command: 'motion render' } },
          ],
        },
      ],
      runningToolCalls: ['c1'],
    }));
  });
  await new Promise((r) => setTimeout(r, 1800));
  await shot('working');
  const parts = await page.evaluate(() =>
    ['.pd-shimmer', '.pd-working-mark', '.pd-loader-ring'].map((q) => {
      const el = document.querySelector(q);
      const b = el?.getBoundingClientRect();
      return { q, found: el !== null, w: Math.round(b?.width ?? 0), h: Math.round(b?.height ?? 0) };
    }),
  );
  console.log(JSON.stringify(parts));
  check(parts.every((p) => p.found && p.w > 0 && p.h > 0), 'all three parts drawn with a size');
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
