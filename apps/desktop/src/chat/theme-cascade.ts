/**
 * LIGHT ⇄ DARK, ON THE GENERATION'S OWN EXIT.
 *
 * The user (2026-10-17): "the final diagonal cascade animation that goes across
 * the screen on generations, let's have that be the same animation that
 * transitions light to dark mode."
 *
 * A finished generation is uncovered by one last pass of the loader's diagonal
 * (bobble-anim.ts, `exitSceneAt`): a cell blooms into a rounded block as the
 * line reaches it, then shrinks and is gone, and what is behind it is the
 * picture. Here the old screen plays the loader and the new theme is the
 * picture. A still of the window as it was is cut into the same grid, and the
 * same line sweeps it from the top-left corner. Cells ahead of the line are the
 * old screen, whole and seamless. On the line they round into blocks with gaps
 * between, through which the new theme shows. Behind it they shrink away.
 *
 * `cellAt` is pure (tested); `runThemeCascade` paints it on a canvas over the
 * window while the new theme is already applied underneath.
 */
import { EXIT_MS, ICON_ROUND, smooth } from './bobble-anim';

/** The sweep's length: the generation's exit, so the two read as one motion. */
export const THEME_CASCADE_MS = EXIT_MS;
/** A cell's side in CSS px: small enough to read as a grid of blocks over a
 *  whole window, large enough that the blocks are seen as blocks. */
export const CELL_PX = 34;
/** The band the line lights, as a fraction of the window's diagonal: where the
 *  cells round ahead of the line, and dissolve behind it. */
const BAND = 0.16;

/** One cell's look at progress p: scale of its side, corner radius (fraction of
 *  its drawn side), and opacity. A whole cell is {1, 0, 1}; a gone one alpha 0. */
export interface CellLook {
  scale: number;
  radius: number;
  alpha: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * The look of the cell whose centre sits at `u` along the window's diagonal
 * (0 at the top-left corner, 1 at the bottom-right), at progress `p` (0..1).
 */
export function cellAt(u: number, p: number): CellLook {
  // The line enters past the top-left corner and leaves past the bottom-right,
  // so the first and last frames are a whole old screen and a clear new one.
  const s = -BAND + (1 + 2 * BAND) * smooth(clamp01(p));
  const ahead = u - s;
  if (ahead >= BAND) return { scale: 1, radius: 0, alpha: 1 };
  // Approaching: the cell rounds into a block, a gap opening around it.
  const bloom = ahead > 0 ? smooth(1 - ahead / BAND) : 1;
  // Passed: the block shrinks and fades, as the loader's blocks are let go.
  const past = ahead < 0 ? smooth(clamp01(-ahead / BAND)) : 0;
  return {
    scale: (1 - 0.16 * bloom) * (1 - 0.45 * past),
    radius: ICON_ROUND * bloom,
    alpha: 1 - past,
  };
}

type Run = { cancel: () => void };
let current: Run | null = null;

/**
 * Sweep `still` (the window before the flip) away over the live page. Call it
 * AFTER the new theme is applied; resolves when the window is clear. A second
 * flip mid-sweep cancels the first.
 */
export function runThemeCascade(
  still: CanvasImageSource,
  width: number,
  height: number,
): Promise<void> {
  current?.cancel();
  const dpr = window.devicePixelRatio || 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.testid = 'theme-cascade';
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: `${width}px`,
    height: `${height}px`,
    zIndex: '2147483647',
    pointerEvents: 'none',
  });
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const srcW = (still as { width?: number }).width ?? canvas.width;
  const srcH = (still as { height?: number }).height ?? canvas.height;
  const kx = srcW / width;
  const ky = srcH / height;
  const cols = Math.ceil(width / CELL_PX);
  const rows = Math.ceil(height / CELL_PX);

  return new Promise<void>((resolve) => {
    let raf = 0;
    const start = performance.now();
    const done = () => {
      cancelAnimationFrame(raf);
      canvas.remove();
      if (current === run) current = null;
      resolve();
    };
    const run: Run = { cancel: done };
    current = run;
    if (ctx === null) {
      done();
      return;
    }
    const frame = (now: number) => {
      const p = (now - start) / THEME_CASCADE_MS;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      /* The cells the line has not reached are one region, drawn in ONE pass:
         drawn cell by cell, each edge resampled on its own and the old screen
         showed a hairline grid (theme-cascade-look, frame 2). */
      const whole = new Path2D();
      const blocks: Array<{ x: number; y: number; w: number; h: number; look: CellLook }> = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * CELL_PX;
          const y = r * CELL_PX;
          const w = Math.min(CELL_PX, width - x);
          const h = Math.min(CELL_PX, height - y);
          const u = ((x + w / 2) / width + (y + h / 2) / height) / 2;
          const look = cellAt(u, p);
          if (look.alpha <= 0.01) continue;
          if (look.scale >= 1 && look.radius === 0) whole.rect(x, y, w, h);
          else blocks.push({ x, y, w, h, look });
        }
      }
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.clip(whole);
      ctx.drawImage(still, 0, 0, srcW, srcH, 0, 0, width, height);
      ctx.restore();
      for (const { x, y, w, h, look } of blocks) {
        const sw = w * look.scale;
        const sh = h * look.scale;
        const dx = x + (w - sw) / 2;
        const dy = y + (h - sh) / 2;
        ctx.save();
        ctx.globalAlpha = look.alpha;
        ctx.beginPath();
        ctx.roundRect(dx, dy, sw, sh, Math.min(sw, sh) * look.radius);
        ctx.clip();
        // The old screen stays where it was: the block is a window onto it.
        ctx.drawImage(still, x * kx, y * ky, w * kx, h * ky, x, y, w, h);
        ctx.restore();
      }
      if (p >= 1) done();
      else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}
