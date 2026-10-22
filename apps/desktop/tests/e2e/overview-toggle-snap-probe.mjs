/**
 * THE CORNER BUTTONS WHEN THE OVERVIEW OPENS (the user, 2026-10-22: "clicking
 * show overview button seems to sometimes snap buttons in the top right around
 * before sliding them back rather than being unaffected and sliding the rail
 * out").
 *
 * Clicks the real toggle and records, on every animation frame for 700 ms, the
 * top bar's right cluster (its box and data-hold), the panel's width and
 * placement. With the panel docked the cluster should not move at all; beside
 * the canvas it slides with the chat column, but never snaps: it may not turn
 * back on its way (an overshoot), and no frame may move it more than 40 px
 * (the 220 ms slide of 296 px peaks at ~31 px a frame at 60 Hz).
 *
 * Every window width × canvas closed/open × open/close/open again.
 *
 *   OUT=… node tests/e2e/overview-toggle-snap-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'overview-snap-2026-10-22', 'probe');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish } = await launchApp('overview-toggle-snap', {
  env: { PI_E2E_NO_SERVER: '1' },
});

/** Click the toggle and sample every frame for `ms`. */
const clickAndSample = (ms) =>
  page.evaluate(async (dur) => {
    const frames = [];
    const btn = document.querySelector('[data-testid="overview-toggle"]');
    const read = () => {
      const cl = document.querySelector('.pd-topbar-right-cluster');
      const ov = document.querySelector('[data-testid="overview-panel"]');
      const r = cl?.getBoundingClientRect();
      return {
        t: Math.round(performance.now()),
        x: r ? Math.round(r.right * 10) / 10 : null,
        hold: cl?.getAttribute('data-hold') ?? null,
        tf: cl ? getComputedStyle(cl).transform : null,
        ovW: ov ? Math.round(ov.getBoundingClientRect().width) : 0,
        place: ov?.getAttribute('data-placement') ?? null,
        open: ov?.getAttribute('data-open') ?? null,
      };
    };
    frames.push({ ...read(), before: true });
    btn?.click();
    const t0 = performance.now();
    await new Promise((resolve) => {
      const tick = () => {
        frames.push(read());
        if (performance.now() - t0 < dur) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    return frames;
  }, ms);

const results = [];
try {
  await page.waitForSelector('[data-testid="overview-toggle"]', { timeout: 30_000 });
  // A chat with words in it, like the user's.
  await page.evaluate(() => {
    const st = window.__pi_store?.().getState();
    st?.appendUser('Tell me about junipers.');
    st?.appendAssistantText('Junipers like dry soil and bright light. '.repeat(20));
  });
  // The canvas only ever opens here (closed widths first, then open ones).
  for (const canvas of [false, true]) {
    for (const width of (process.env.WIDTHS ?? '1440,1180,1000,860').split(',').map(Number)) {
      await page.setViewportSize({ width, height: 860 });
      await page.evaluate(() => window.__overview_store?.().getState().setOpen(false));
      if (canvas && width === 1440) {
        await page.evaluate(() =>
          window.__pi_canvas?.().openTab({ kind: 'browser', title: 'New tab' }),
        );
      }
      await sleep(700);
      for (const step of ['open', 'close', 'open again']) {
        const frames = await clickAndSample(700);
        let worst = 0;
        let at = -1;
        for (let i = 1; i < frames.length; i++) {
          const a = frames[i - 1].x;
          const b = frames[i].x;
          if (a === null || b === null) continue;
          if (Math.abs(b - a) > worst) {
            worst = Math.abs(b - a);
            at = i;
          }
        }
        const start = frames[0].x;
        const end = frames.at(-1).x;
        const holds = [...new Set(frames.map((f) => f.hold ?? '-'))].join('/');
        const places = [...new Set(frames.map((f) => f.place ?? '-'))].join('/');
        const row = {
          width,
          canvas,
          step,
          frames: frames.length,
          start,
          end,
          worstJump: Math.round(worst * 10) / 10,
          worstAt: at >= 0 ? frames[at].t - frames[0].t : null,
          holds,
          places,
          xs: frames.map((f) => f.x),
        };
        results.push(row);
        console.log(
          `  ${width}px canvas=${canvas} ${step}: x ${start}→${end}, worst jump ${row.worstJump}px at ${row.worstAt}ms, hold ${holds}, placement ${places}`,
        );
        // A turn back on the way = the buttons went past where they end up.
        const dir = Math.sign((end ?? 0) - (start ?? 0));
        let reversal = 0;
        for (let i = 1; i < frames.length; i++) {
          const step1 = (frames[i].x ?? 0) - (frames[i - 1].x ?? 0);
          if (
            dir === 0 ? Math.abs(step1) > 0.5 : Math.sign(step1) === -dir && Math.abs(step1) > 0.5
          )
            reversal += Math.abs(step1);
        }
        row.reversal = Math.round(reversal * 10) / 10;
        check(
          row.worstJump <= 40 && row.reversal === 0,
          `${width}px canvas=${canvas} ${step}: the corner buttons snapped (jump ${row.worstJump}px, back-and-forth ${row.reversal}px)`,
        );
        await sleep(500);
      }
    }
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify(results, null, 1));
  await finish();
}
