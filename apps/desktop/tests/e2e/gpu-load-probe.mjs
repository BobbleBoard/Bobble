/**
 * HOW MUCH GPU BOBBLE'S WINDOW BURNS, AND ON WHAT.
 *
 * MEASURED 2026-11-25 by the freeze guard: GPU use fell from ~73% to ~18–20% the moment
 * a headed test app quit, while its chat had been working on a model on another
 * computer — the window itself kept half the GPU busy. The user, the same day:
 * "significant system wide lag … cursor freezes", and earlier "lag in the sliding
 * squares animation".
 *
 * The window shown (inactive, never focused — a hidden window has no compositor to
 * measure), no model (mock pi). For SECONDS each: idle, a reply streaming (the working
 * row), the same with the canvas open, and a generation's loader. GPU "Device
 * Utilization %" from ioreg, sampled every 500 ms, minus nothing: read the baseline
 * printed first.
 *
 *   node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/gpu-load-probe.mjs
 */
import { execFileSync } from 'node:child_process';
import { launchApp, probeHome } from './harness.mjs';

const SECONDS = Number(process.env.SECONDS_EACH ?? 12);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gpu = () => {
  try {
    const out = execFileSync('ioreg', ['-r', '-d', '1', '-c', 'IOAccelerator'], { encoding: 'utf8' });
    return Number(/"Device Utilization %"=(\d+)/.exec(out)?.[1] ?? Number.NaN);
  } catch {
    return Number.NaN;
  }
};
const measure = async (label) => {
  const xs = [];
  for (let i = 0; i < SECONDS * 2; i += 1) {
    xs.push(gpu());
    await sleep(500);
  }
  const ok = xs.filter((x) => Number.isFinite(x));
  const mean = Math.round(ok.reduce((a, b) => a + b, 0) / Math.max(1, ok.length));
  const max = Math.max(...ok);
  console.log(`${label.padEnd(34)} GPU mean ${mean}%  max ${max}%`);
  return { label, mean, max };
};

const before = await measure('no Bobble window');
const home = probeHome('gpu-load');
const { app, page, check, finish } = await launchApp('gpu-load', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1', PI_E2E_HEADED: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const rows = [before];
try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await sleep(3000);
  rows.push(await measure('Bobble idle'));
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
  await sleep(1500);
  rows.push(await measure('a reply working (chat only)'));
  const anims = await page.evaluate(() =>
    document.getAnimations().map((a) => {
      const t = a.effect?.target;
      const name = a.animationName ?? a.transitionProperty ?? a.constructor.name;
      const cls = t instanceof Element ? `${t.tagName.toLowerCase()}.${[...t.classList].slice(0, 3).join('.')}` : String(t);
      return `${name} @ ${cls}`;
    }),
  );
  console.log(`running animations (${anims.length}):\n  ${[...new Set(anims)].join('\n  ')}`);
  const css = async (label, rule) => {
    await page.evaluate((r) => {
      const el = document.createElement('style');
      el.id = 'gpu-probe-css';
      el.textContent = r;
      document.head.append(el);
    }, rule);
    await sleep(1500);
    rows.push(await measure(label));
    await page.evaluate(() => document.getElementById('gpu-probe-css')?.remove());
  };
  for (const only of ['pd-working-slide', 'pd-shimmer-floor-sweep', 'pd-spin', 'pd-scroll-fade']) {
    await page.evaluate((n) => {
      for (const a of document.getAnimations()) if (a.animationName !== n) a.pause();
    }, only);
    await sleep(1500);
    rows.push(await measure(`only ${only} running`));
    await page.evaluate(() => {
      for (const a of document.getAnimations()) a.play();
    });
  }
  await css(
    'working, animated parts isolated',
    '.pd-working-mark, .pd-working-mark svg, .pd-shimmer, .pd-loader-ring { will-change: transform; contain: paint; isolation: isolate; }',
  );
  const bd = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => { const cs = getComputedStyle(e); return cs.backdropFilter !== 'none' && cs.backdropFilter !== ''; }).map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0,2).join('.')} ${getComputedStyle(e).backdropFilter} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
  console.log(`backdrop-filter elements (${bd.length}):\n  ${bd.slice(0, 12).join('\n  ')}`);
  await page.evaluate(() => {
    for (const a of document.getAnimations()) a.pause();
  });
  await sleep(1500);
  rows.push(await measure('working, CSS animations paused'));
  await page.evaluate(() => {
    for (const a of document.getAnimations()) a.play();
  });
  await page.evaluate(() => window.__canvas_open?.());
  await page.keyboard.press('Meta+Backslash').catch(() => undefined);
  await sleep(1500);
  rows.push(await measure('working + canvas key pressed'));
  await page.evaluate(() => {
    const store = window.__pi_store();
    store.setState((s) => ({ agent: { ...s.agent, isStreaming: false }, runningToolCalls: [] }));
  });
  await sleep(1500);
  rows.push(await measure('Bobble idle again'));
  console.log(JSON.stringify(rows));
  check(rows.length >= 8, 'measured every state');
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
