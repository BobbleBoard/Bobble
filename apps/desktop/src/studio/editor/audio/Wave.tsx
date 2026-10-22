/**
 * A WAVEFORM, DRAWN FROM THE SOUND ITSELF — the take card's, a take's in the
 * strip, a clip's in the list.
 *
 * Bars with round caps, one per few pixels, each the loudest moment of its
 * share; silence is a dot, so a pause reads as a dotted line, not a gap. One
 * canvas: a 20-second take is hundreds of bars and the DOM has no business
 * holding each one.
 *
 * Colours are the theme's (`--ae-wave-*`, set from `--pd-*` tokens in
 * audio-editor.css) and are re-read when the theme changes, so a canvas drawn
 * in light is not left light in dark.
 */
import { type JSX, useEffect, useRef, useState } from 'react';
import { poolPeaks } from './pcm';

export interface WaveProps {
  /** The take's measured shape (audio-ops PEAK_BUCKETS), or null while decoding. */
  readonly peaks: readonly number[] | null;
  /** CSS px. */
  readonly width: number;
  readonly height: number;
  /** Distance from one bar to the next, and a bar's width, in CSS px. */
  readonly pitch?: number;
  readonly bar?: number;
  /** 0..1: bars before it are drawn in the accent (what has played). */
  readonly played?: number;
  /** 0..1 spans drawn in the accent whatever has played (a pinned sentence, a chosen take). */
  readonly accent?: readonly (readonly [number, number])[];
  /** Draw every bar in the accent. */
  readonly allAccent?: boolean;
  /** 0..1 spans drawn faint (trimmed off). */
  readonly faint?: readonly (readonly [number, number])[];
  /** 0..1 positions of faint vertical lines behind the bars (a music take's bars). */
  readonly grid?: readonly number[];
  readonly className?: string;
  readonly testid?: string;
}

interface Inks {
  readonly ink: string;
  readonly accent: string;
  readonly faint: string;
  readonly grid: string;
}

function readInks(el: Element): Inks {
  const cs = getComputedStyle(el);
  const v = (name: string, fallback: string): string =>
    cs.getPropertyValue(name).trim() || fallback;
  return {
    ink: v('--ae-wave-ink', '#8e8e93'),
    accent: v('--ae-wave-accent', '#4152f5'),
    faint: v('--ae-wave-faint', '#c7c7cc'),
    grid: v('--ae-wave-grid', 'rgba(0,0,0,0.06)'),
  };
}

const inside = (x: number, spans: readonly (readonly [number, number])[] | undefined): boolean =>
  spans?.some(([a, b]) => x >= a && x <= b) === true;

/** Re-read the inks when the theme flips. */
function useThemeTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const mo = new MutationObserver(() => setTick((n) => n + 1));
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-mode', 'data-flavor', 'data-theme'],
    });
    return () => mo.disconnect();
  }, []);
  return tick;
}

export function Wave({
  peaks,
  width,
  height,
  pitch = 5,
  bar = 2.5,
  played,
  accent,
  allAccent = false,
  faint,
  grid,
  className,
  testid,
}: WaveProps): JSX.Element {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const theme = useThemeTick();

  // biome-ignore lint/correctness/useExhaustiveDependencies: `theme` is the trigger to re-read the inks
  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null || width < 2 || height < 2) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (ctx === null) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const inks = readInks(canvas);

    if (grid !== undefined && grid.length > 0) {
      ctx.fillStyle = inks.grid;
      for (const g of grid) ctx.fillRect(Math.round(g * width) - 0.5, 0, 1, height);
    }
    if (peaks === null || peaks.length === 0) {
      // Still decoding: a quiet centre line, never a fake shape.
      ctx.fillStyle = inks.faint;
      ctx.fillRect(0, height / 2 - 0.5, width, 1);
      return;
    }
    const n = Math.max(1, Math.floor(width / pitch));
    const bars = poolPeaks(peaks, n);
    const mid = height / 2;
    const room = height / 2 - bar / 2 - 1;
    ctx.lineCap = 'round';
    ctx.lineWidth = bar;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * (width / n);
      const at = (i + 0.5) / n;
      const p = bars[i] ?? 0;
      const lit =
        allAccent ||
        inside(at, accent) ||
        (played !== undefined && at <= played && accent === undefined);
      const colour = inside(at, faint) ? inks.faint : lit ? inks.accent : inks.ink;
      ctx.strokeStyle = colour;
      ctx.fillStyle = colour;
      if (p < 0.035) {
        // Silence: a dot on the centre line.
        ctx.beginPath();
        ctx.arc(x, mid, Math.min(1.1, bar / 2), 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      const h = Math.max(1, room * p ** 0.85);
      ctx.beginPath();
      ctx.moveTo(x, mid - h);
      ctx.lineTo(x, mid + h);
      ctx.stroke();
    }
  }, [peaks, width, height, pitch, bar, played, accent, allAccent, faint, grid, theme]);

  return (
    <canvas
      ref={ref}
      className={className}
      data-testid={testid}
      style={{ width, height, display: 'block' }}
    />
  );
}
