/**
 * THE CORNER BUTTONS WHEN THE CANVAS CLOSES (the user, 2026-10-25: "when I
 * close the canvas I notice a snap of some top right buttons before a smooth
 * slide").
 *
 * Opens the canvas, closes it with its own close button, and records on every
 * animation frame for 700 ms where the overview toggle (the top bar's first
 * corner button) is and whether the "Open canvas" button is there. The toggle
 * rides with the chat column as the canvas slides away, so it moves — but it
 * may never turn back on its way (the snap was a 36 px step left before the
 * slide right). Then the same for opening it again. Hidden window, no model.
 *
 *   OUT=… node tests/e2e/canvas-close-corner-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ??
  path.join(REPO_ROOT, 'deliverables', 'canvas-close-corner-2026-10-25', 'probe');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { page, check, finish } = await launchApp('canvas-close-corner', {
  env: { PI_E2E_NO_SERVER: '1' },
});

/** Run `act` in the page and sample the corner every frame for `ms`. */
const sample = (act, ms) =>
  page.evaluate(
    async ({ act, dur }) => {
      const read = () => {
        const ov = document
          .querySelector('[data-testid="overview-toggle"]')
          ?.getBoundingClientRect();
        const cv = document.querySelector('[data-testid="canvas-toggle"]');
        const cvr = cv?.getBoundingClientRect();
        return {
          t: Math.round(performance.now()),
          ov: ov ? Math.round(ov.left * 10) / 10 : null,
          cv: cvr ? Math.round(cvr.left * 10) / 10 : null,
          cvW: cvr ? Math.round(cvr.width) : 0,
          cvOp: cv
            ? Number(getComputedStyle(cv.closest('[data-canvas-toggle-slot]') ?? cv).opacity)
            : 0,
        };
      };
      const frames = [read()];
      if (act === 'close') {
        document.querySelector('[aria-label="Close canvas panel"]')?.click();
      } else {
        document.querySelector('[data-testid="canvas-toggle"]')?.click();
      }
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
    },
    { act, dur: ms },
  );

const judge = (name, frames) => {
  let worst = 0;
  let worstAt = 0;
  let right = 0;
  let left = 0;
  const xs = frames.map((f) => f.ov).filter((x) => x !== null);
  for (let i = 1; i < xs.length; i++) {
    const d = xs[i] - xs[i - 1];
    if (Math.abs(d) > worst) {
      worst = Math.abs(d);
      worstAt = frames[i].t - frames[0].t;
    }
    if (d > 0) right += d;
    else left -= d;
  }
  // The travel the wrong way: what the corner moved against its own slide.
  const reversal = Math.round(Math.min(right, left) * 10) / 10;
  console.log(
    `${name}: overview toggle ${xs[0]}→${xs.at(-1)}, worst jump ${worst}px at ${worstAt}ms, back-and-forth ${reversal}px`,
  );
  /* The slide itself is fast (about 90 ms under snappy motion, so 100+ px a
     frame is ordinary); a snap is the corner stepping the OTHER way first. */
  check(reversal <= 2, `${name}: the corner went back and forth (${reversal}px)`);
  return { worst, worstAt, reversal };
};

try {
  await page.evaluate(() => window.__pi_canvas?.().openTab({ kind: 'browser', title: 'New tab' }));
  await sleep(1500);
  await page.screenshot({ path: path.join(OUT, '01-open.png') });
  const closing = await sample('close', 700);
  const c = judge('close', closing);
  await sleep(600);
  await page.screenshot({ path: path.join(OUT, '02-closed.png') });
  const opening = await sample('open', 700);
  const o = judge('open', opening);
  writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify({ closing, opening, c, o }, null, 1));
} finally {
  await finish();
}
