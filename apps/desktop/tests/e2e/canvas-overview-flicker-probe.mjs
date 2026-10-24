/**
 * THE CANVAS AND THE OVERVIEW, OPENED TOGETHER (the user, 2026-10-23: "opening
 * the canvas and then attempting to show the overview rail at the same time
 * causes crazy flickering now").
 *
 * Opens a canvas tab and, in the same moment, the overview; then for 1.5 s
 * samples every frame (requestAnimationFrame) the overview's placement (dock /
 * overlay), the chat column's width, the panel's and the canvas rail's. A
 * placement that flips more than once is the flicker. The DevTools screencast
 * (composited frames) is kept for looking at.
 *
 *   OUT=… node tests/e2e/canvas-overview-flicker-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'canvas-overview-2026-10-23', 'after');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish } = await launchApp('canvas-overview-flicker', {
  env: { PI_E2E_NO_SERVER: '1' },
});

const report = {};
try {
  await page.setViewportSize({ width: Number(process.env.W ?? 1280), height: 800 });
  await page.waitForSelector('[data-testid="overview-toggle"]', { timeout: 30_000 });
  await page.waitForFunction(() => typeof window.__pi_canvas === 'function', { timeout: 10_000 });
  await page.evaluate(() => {
    window.__overview_store?.().getState().setOpen(false);
    const st = window.__pi_store?.().getState();
    st?.appendUser('Tell me about junipers.');
    st?.appendAssistantText('Junipers like dry soil and bright light. '.repeat(20));
  });
  await sleep(800);
  await page.evaluate(
    (g) => {
      window.__flicker_gap = g;
    },
    Number(process.env.GAP_MS ?? 0),
  );
  for (const order of ['canvas-then-overview', 'overview-then-canvas']) {
    const cdp = await page.context().newCDPSession(page);
    const frames = [];
    cdp.on('Page.screencastFrame', async (f) => {
      frames.push({ t: f.metadata.timestamp, data: f.data });
      await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 60, everyNthFrame: 1 });
    await sleep(200);
    const samples = await page.evaluate(async (which) => {
      const out = [];
      const read = () => {
        const panel = document.querySelector('[data-testid="overview-panel"]');
        const chat =
          document.querySelector('[data-testid="chat-main"]') ?? document.querySelector('main');
        const rail = document.querySelector('.pd-canvas-rail');
        const w = (el) => (el ? Math.round(el.getBoundingClientRect().width) : null);
        const cluster = document.querySelector('.pd-topbar-right-cluster');
        const inner = panel?.querySelector('.pd-overview-inner');
        out.push({
          t: Math.round(performance.now()),
          placement: panel?.getAttribute('data-placement') ?? null,
          open: panel?.getAttribute('data-open') ?? null,
          chat: w(chat),
          panel: w(panel),
          rail: w(rail),
          endFade: document.querySelector('.pd-canvas-tabfade--end') !== null,
          startFade: document.querySelector('.pd-canvas-tabfade--start') !== null,
          clusterX: cluster ? Math.round(cluster.getBoundingClientRect().x) : null,
          innerX: inner ? Math.round(inner.getBoundingClientRect().x) : null,
        });
      };
      const toggle = () => document.querySelector('[data-testid="overview-toggle"]')?.click();
      const canvas = () => {
        const c = window.__pi_canvas();
        if (c.getState().tabs.length > 0) {
          document.querySelector('[data-testid="canvas-toggle"]')?.click();
          return;
        }
        for (const t of ['Activity', 'notes.md', 'chart.svg'])
          c.openTab({ kind: 'browser', title: t });
      };
      const gap = Number(window.__flicker_gap ?? 0);
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      if (which === 'canvas-then-overview') {
        canvas();
        if (gap > 0) await wait(gap);
        toggle();
      } else {
        toggle();
        if (gap > 0) await wait(gap);
        canvas();
      }
      const end = performance.now() + 1500;
      await new Promise((resolve) => {
        const step = () => {
          read();
          if (performance.now() < end) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
      return out;
    }, order);
    await sleep(200);
    await cdp.send('Page.stopScreencast');
    await cdp.detach().catch(() => {});
    const flips = samples.filter(
      (s, i) => i > 0 && s.placement !== samples[i - 1].placement,
    ).length;
    const toggles = (k) => samples.filter((s, i) => i > 0 && s[k] !== samples[i - 1][k]).length;
    const reversals = (k) =>
      samples.filter((s, i) => {
        if (i < 2 || s[k] === null || samples[i - 1][k] === null || samples[i - 2][k] === null)
          return false;
        const a = s[k] - samples[i - 1][k];
        const b = samples[i - 1][k] - samples[i - 2][k];
        return a !== 0 && b !== 0 && Math.sign(a) !== Math.sign(b);
      }).length;
    const chatJumps = samples.filter(
      (s, i) =>
        i > 1 &&
        s.chat !== null &&
        samples[i - 1].chat !== null &&
        Math.sign(s.chat - samples[i - 1].chat) !== 0 &&
        Math.sign(samples[i - 1].chat - samples[i - 2].chat) !== 0 &&
        Math.sign(s.chat - samples[i - 1].chat) !==
          Math.sign(samples[i - 1].chat - samples[i - 2].chat),
    ).length;
    const extra = {
      endFadeToggles: toggles('endFade'),
      startFadeToggles: toggles('startFade'),
      clusterReversals: reversals('clusterX'),
      overviewReversals: reversals('innerX'),
      railReversals: reversals('rail'),
    };
    report[order] = {
      frames: samples.length,
      flips,
      chatDirectionChanges: chatJumps,
      ...extra,
      last: samples.at(-1),
    };
    console.log(`  ${order}: flips ${flips}, chat rev ${chatJumps}, ${JSON.stringify(extra)}`);
    writeFileSync(path.join(OUT, `${order}-samples.json`), JSON.stringify(samples, null, 1));
    const t0 = frames[0]?.t ?? 0;
    frames.slice(0, 60).forEach((f, i) => {
      writeFileSync(
        path.join(
          OUT,
          `${order}-${String(i).padStart(3, '0')}-${Math.round((f.t - t0) * 1000)}ms.jpg`,
        ),
        Buffer.from(f.data, 'base64'),
      );
    });
    check(flips <= 1, `${order}: the overview's placement flipped ${flips} times`);
    // Reset for the next order: overview shut, canvas closed (its tabs kept).
    await page.evaluate(() => {
      window.__overview_store?.().getState().setOpen(false);
      document.querySelector('[aria-label="Close canvas panel"]')?.click();
    });
    await sleep(1200);
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  await finish();
}
