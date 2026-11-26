/**
 * THE OVERVIEW WHILE THE SIDEBAR SLIDES (the user, 2026-11-25, D11/D12: "flickering
 * occurs upon the overview rail transitioning between floating and embedded … extreme
 * flickering on the session overview button", with a recording).
 *
 * The recording at 120 fps: the canvas open, the overview docked between chat and
 * canvas, the sidebar opened. For two frames the panel sat one panel-width too far
 * left (its floating inset measured from the chat while the panel was still docked),
 * then for two more the overview button was gone (ChatApp learnt the new placement a
 * frame late), then everything landed.
 *
 * This opens the sidebar and closes it again with the overview open beside a canvas,
 * and samples every frame: the panel's placement and left edge, the overview button's
 * position, the chat's width. The panel or the button jumping and coming back, or the
 * button missing for a frame, is the flicker.
 *
 *   OUT=… node tests/e2e/overview-sidebar-flicker-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'overview-flicker');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish } = await launchApp('overview-sidebar-flicker', {
  env: { PI_E2E_NO_SERVER: '1' },
});

const report = {};
try {
  await page.setViewportSize({ width: Number(process.env.W ?? 1400), height: 860 });
  await page.waitForSelector('[data-testid="overview-toggle"]', { timeout: 30_000 });
  await page.waitForFunction(() => typeof window.__pi_canvas === 'function', { timeout: 10_000 });
  await page.evaluate(() => {
    const st = window.__pi_store?.().getState();
    st?.appendUser('Tell me about junipers.');
    st?.appendAssistantText('Junipers like dry soil and bright light. '.repeat(20));
    window.__pi_canvas().openTab({ kind: 'browser', title: 'Activity' });
    window.__overview_store?.().getState().setOpen(true);
  });
  // Start from the recording's state: the sidebar collapsed.
  if ((await page.$('[data-testid="collapse-sidebar"]')) !== null) {
    await page.click('[data-testid="collapse-sidebar"]');
  }
  await sleep(1200);

  for (const move of ['expand-sidebar', 'collapse-sidebar']) {
    const samples = await page.evaluate(async (which) => {
      const out = [];
      const read = () => {
        const panel = document.querySelector('[data-testid="overview-panel"]');
        const inner = panel?.querySelector('.pd-overview-inner');
        const button = document.querySelector('[data-testid="overview-toggle"]');
        const chat =
          document.querySelector('[data-testid="chat-main"]') ?? document.querySelector('main');
        const visible = (el) => {
          if (el === null) return false;
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && Number(s.opacity) > 0.05;
        };
        out.push({
          t: Math.round(performance.now()),
          placement: panel?.getAttribute('data-placement') ?? null,
          innerX: inner ? Math.round(inner.getBoundingClientRect().x) : null,
          buttonX: button ? Math.round(button.getBoundingClientRect().x) : null,
          buttonShown: visible(button),
          chat: chat ? Math.round(chat.getBoundingClientRect().width) : null,
        });
      };
      document.querySelector(`[data-testid="${which}"]`)?.click();
      const end = performance.now() + 1200;
      await new Promise((resolve) => {
        const step = () => {
          read();
          if (performance.now() < end) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
      return out;
    }, move);
    await sleep(300);
    /* A jump that comes back: a frame more than 40 px from both its neighbours, which
       sit within 40 px of each other. */
    const spikes = (k) =>
      samples.filter((s, i) => {
        if (i < 1 || i >= samples.length - 1) return false;
        const a = samples[i - 1][k];
        const b = s[k];
        const c = samples[i + 1][k];
        if (a === null || b === null || c === null) return false;
        return Math.abs(b - a) > 40 && Math.abs(b - c) > 40 && Math.abs(a - c) <= 40;
      }).length;
    const flips = samples.filter((s, i) => i > 0 && s.placement !== samples[i - 1].placement).length;
    const placements = [...new Set(samples.map((s) => s.placement))];
    const hidden = samples.filter((s) => !s.buttonShown).length;
    const bigStepPanel = samples.filter(
      (s, i) =>
        i > 0 && s.innerX !== null && samples[i - 1].innerX !== null &&
        Math.abs(s.innerX - samples[i - 1].innerX) > 60,
    ).length;
    report[move] = {
      frames: samples.length,
      placements,
      flips,
      panelSpikes: spikes('innerX'),
      panelBigSteps: bigStepPanel,
      buttonSpikes: spikes('buttonX'),
      buttonHiddenFrames: hidden,
    };
    writeFileSync(path.join(OUT, `samples-${move}.json`), JSON.stringify(samples, null, 1));
    console.log(move, JSON.stringify(report[move]));
    check(report[move].flips <= 1, `${move}: the placement changes at most once (${flips})`);
    check(report[move].panelSpikes === 0, `${move}: the panel never jumps and comes back`);
    check(report[move].buttonSpikes === 0, `${move}: the overview button never jumps and comes back`);
    check(report[move].buttonHiddenFrames === 0, `${move}: the overview button is drawn in every frame`);
    await sleep(900);
  }
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
} finally {
  await finish();
}
