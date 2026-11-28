/**
 * THE PLANET, DRAWN — the app's mark (`still`) and its loader.
 *
 * The geometry, the optical sizes and the clock are planet-model.ts (pure,
 * tested); this is the canvas around them. It draws in the element's own
 * `color`, so it is white on the dark theme and black on the light one, and it
 * re-reads that colour when the theme changes.
 *
 * It keeps turning (the user, 2026-11-28: "don't have it completely stop, just
 * change speed but always having the rotary motion") — the speed swells and
 * ebbs, it never rests. What does stop it is nobody looking: off screen or
 * hidden, the frame loop is cancelled. Under `prefers-reduced-motion` it is the
 * still mark.
 *
 * Thirty frames a second: the marks are a few pixels, a step of the light
 * between frames is a few degrees, and the working row it sits in is already
 * the busiest layer on screen while a reply streams (gpu-load-probe.mjs).
 */
import { useEffect, useRef } from 'react';
import {
  orbitLight,
  PLANET_HOME,
  paintPlanet,
  planetCellsFor,
  planetLattice,
  planetMarks,
  planetSpecFor,
} from './planet-model.ts';

const FRAME_MS = 1000 / 30;

export interface PlanetLoaderProps {
  /** Rendered size in CSS px. */
  size?: number;
  /** The mark at rest: draw once, never animate. */
  still?: boolean;
  className?: string;
  /** Announced to screen readers; without it the canvas is decorative. */
  label?: string;
  testId?: string;
}

export function PlanetLoader({
  size = 12,
  still = false,
  className,
  label,
  testId,
}: PlanetLoaderProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return; // jsdom: no canvas, nothing to draw

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const px = Math.max(1, Math.round(size * dpr));
    if (canvas.width !== px) canvas.width = px;
    if (canvas.height !== px) canvas.height = px;
    const spec = planetSpecFor(size);
    const n = planetCellsFor(size, dpr);
    const lattice = planetLattice(n, spec);
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animate = !still && !reduced;

    const readInk = (): string => getComputedStyle(canvas).color || '#ffffff';
    let ink = readInk();
    const started = performance.now();
    let lastDrawn = -Infinity;
    let raf = 0;
    let running = false;

    const paint = (now: number): void => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, px, px);
      const light = animate ? orbitLight(now - started) : PLANET_HOME;
      paintPlanet(ctx, px, n, planetMarks(lattice, light, spec), ink);
    };
    const frame = (now: number): void => {
      if (!running) return;
      if (now - lastDrawn >= FRAME_MS - 1) {
        lastDrawn = now;
        paint(now);
      }
      raf = requestAnimationFrame(frame);
    };
    const start = (): void => {
      if (running || !animate) return;
      running = true;
      raf = requestAnimationFrame(frame);
    };
    const stop = (): void => {
      running = false;
      cancelAnimationFrame(raf);
    };

    paint(started);
    start();

    // Nobody looking: stop. A loader in a collapsed row should not hold a loop.
    let io: IntersectionObserver | undefined;
    if (animate && typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) start();
        else stop();
      });
      io.observe(canvas);
    }
    // The theme changed the ink under a still (or stopped) mark: draw it again.
    const themeWatch = new MutationObserver(() => {
      ink = readInk();
      if (!running) paint(performance.now());
    });
    themeWatch.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-mode', 'data-flavor', 'class'],
    });

    return () => {
      stop();
      io?.disconnect();
      themeWatch.disconnect();
    };
  }, [size, still]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: size, height: size, display: 'block' }}
      data-testid={testId}
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
    />
  );
}
