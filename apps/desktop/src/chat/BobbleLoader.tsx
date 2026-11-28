/**
 * THE GENERATION LOADER — on a canvas, in white.
 *
 * Two things play here. An image, video or 3D card fills its frame with the dot
 * field (dot-field.ts, D46-D48). Everything else — an audio take, the 3D hero,
 * a stamp — plays the app's mark: the planet (L1, 2026-11-28) with its light
 * going round, never resting, only slowing as it passes the mark's own pose
 * (@bobble/ui planet-model.ts, which holds the geometry, the clock and the
 * tests). The planet replaced the old icon's tile puzzle (the user: "replacing
 * current icon and loading animation anywhere they appear … don't have it
 * completely stop, just change speed but always having the rotary motion").
 *
 * This file does one job: given a clock, draw the frame, and stop when nobody
 * is looking.
 *
 * ## Why a canvas and not SVG/CSS
 * The mark's first loader was three `<rect>`s driven by CSS keyframes, which is
 * exactly right for three rects. This scene is 64 blocks that change size,
 * roundness and height every frame, and for the 3D act each one becomes three
 * painted faces sorted by depth — ~200 elements mutating at 60fps. In the DOM
 * that is a style recalculation per element per frame, inside a card that is
 * already decoding preview images (see ThreadImagePlaceholder's note on why
 * frames are kept out of React). One canvas is one composited layer, and the
 * whole scene is a few hundred fills.
 *
 * ## White, because the user asked for white
 * "change the app icon's squares to be totally white". The mark's teal/yellow/
 * pink belong to the icon at rest; a loader is not the icon at rest, and three
 * brand colours tumbling around a card compete with the picture arriving beside
 * them. The ink is a token (`--pd-bobble-ink`) so a light surface can override
 * it, but the default and the intent are white.
 *
 * ## It stops
 * `prefers-reduced-motion` freezes it on the mark's resting frame (the CSS
 * loader did the same). Off-screen or hidden, the rAF loop is cancelled: a
 * permanent 60fps loop behind a collapsed panel is a real cost and buys nothing.
 */

import {
  orbitLight,
  PLANET_HOME,
  paintPlanet,
  planetCellsFor,
  planetLattice,
  planetMarks,
  planetSpecFor,
} from '@bobble/ui';
import { type CSSProperties, useEffect, useRef } from 'react';
import { boardFor, EXIT_MS, exitReveal, type LoaderVariant } from './bobble-anim';
import {
  type DotGrid,
  dotAlpha,
  dotExitAt,
  dotFieldAt,
  dotGrid,
  dotShape,
  type FieldTheme,
  frameFor,
} from './dot-field';

/**
 * The board a filled card would have given the old tile act, in CSS px — the
 * box's short side × this, capped by `maxBoard`. The dot field does not use it;
 * the planet takes a share of it, and probes read it as `data-board`.
 */
const BOARD_FILL_WIDE = 1.04;

export interface BobbleLoaderProps {
  /** Rendered size in CSS px. */
  size?: number;
  /** Which closing act to play — the modality being generated. */
  variant?: LoaderVariant;
  /** 0..1 when the engine reports real progress. Undefined → indeterminate,
   * and the bar says so by sweeping instead of filling. */
  progress?: number;
  /** Shown under the bar. The engine's own words beat any guess. */
  note?: string;
  /** Announced to screen readers. */
  label?: string;
  /** Hide the bar entirely (small inline placements). */
  bare?: boolean;
  /**
   * Take the whole box instead of a fixed square.
   *
   * The user: "just that part that does all the animations … but scaled to a rounded
   * corner large square/rect". The card the result will occupy is the frame, and
   * the mark plays at card scale inside it rather than as a stamp in the middle
   * of an empty plate. The MARK stays square whatever shape the box is — the
   * mark is the app's icon and a stretched icon is a broken icon — but the grid
   * it splits into is a field generated for the box (`fieldFor`), so on a 16:9
   * frame the dots, the wave and the film run edge to edge (the user, 2026-09-23:
   * "not locked to a square aspect ratio or anything").
   */
  fill?: boolean;
  /**
   * In `fill` mode, the largest the board may grow, in CSS px (`boardFor`).
   *
   * A chat card leaves it unset and the board follows the card. A workspace
   * editor's canvas is several times larger, and there the same rule turned the
   * mark into a handful of giant blocks; capped, the board stays the size the
   * loader was designed at and the dot field and cascade fill the frame around it.
   */
  maxBoard?: number;
  /**
   * The result exists: play the closing sweep and then stop.
   *
   * Flipping this is what ends the loader. It does not unmount and get replaced
   * by the picture; it uncovers the picture (see `exitSceneAt`) and tells the
   * card when it has finished doing so.
   */
  exit?: boolean;
  /** Called once, when the sweep has cleared the board. */
  onExitDone?: () => void;
  /**
   * The sweep's position, 0..1, every frame of the exit.
   *
   * The thing being uncovered is a SIBLING, not a descendant, so a custom
   * property set on this host would never reach it. Handing the number up means
   * the card can put it on the box they share — and it is the same number the
   * blocks are fading on, so the two edges cannot drift apart.
   */
  onSweep?: (reveal: number) => void;
}

/** The planet's share of a filled card's board: a mark in the middle of the
 * frame, not a frame-filling field. */
const PLANET_OF_BOARD = 0.46;

export function BobbleLoader({
  size = 46,
  variant = 'image',
  progress,
  note,
  label = 'Working',
  bare = false,
  fill = false,
  maxBoard,
  exit = false,
  onExitDone,
  onSweep,
}: BobbleLoaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  /* The exit is driven from a ref, not from state: the effect that draws must
     not be torn down and rebuilt at the exact moment the sweep begins, or the
     scene jumps. `exit` flipping only has to reach the running loop. */
  const exitRef = useRef(false);
  const doneRef = useRef(onExitDone);
  doneRef.current = onExitDone;
  const sweepRef = useRef(onSweep);
  sweepRef.current = onSweep;
  exitRef.current = exit;
  /* Starts the loop again when it has stopped with work left — see below. */
  const kickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (canvas === null || host === null) return;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return;

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /*
     * AN IMAGE CARD PLAYS THE DOT FIELD (dot-field.ts, D46): a fine grid of dots
     * animated by size — the user (2026-11-27): "more simple, more dots, doing
     * things with the sizing". The other modalities keep the arc below. Each card
     * gets its own sequence of moves.
     */
    /* Video and 3D cards have their own themes of the same field (D47): film for
       a clip, solids for a model. Audio, the 3D hero and stamps play the planet. */
    const theme: FieldTheme = variant === 'video' ? 'video' : variant === '3d' ? '3d' : 'image';
    const dots = fill && (variant === 'image' || variant === 'video' || variant === '3d');
    const seed = Math.floor(Math.random() * 1_000_000);
    let grid: DotGrid | null = null;
    let buf: ReturnType<typeof frameFor> | null = null;
    let shownMove = '';

    // Device pixels, so the rounded corners are not soft on a retina panel.
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    /* The box: fixed for a stamp, measured for a card. Measured rather than read
       once, because the frame it fills is `fit-content` and settles a beat after
       mount — sized once, every card would draw at whatever width the frame had
       before its own min-width applied. */
    let boxW = size;
    let boxH = size;
    /* The board at the wide fill, in CSS px — the box's short side × the fill,
       unless `maxBoard` caps it (boardFor). The tight fill is the same ratio. */
    let wideBoard = size * BOARD_FILL_WIDE;
    /*
     * ASSIGNING A CANVAS'S SIZE CLEARS IT — to the same value, too. It ran on
     * every ResizeObserver callback, which comes after the frame's draw and
     * before its paint, so the card showed a cleared canvas for the whole 380ms
     * ease into the job's aspect, and under Reduce Motion (one frame, drawn
     * once) the observer's first notification left it blank for good. So the
     * size is only assigned when it changes, and a change repaints at once.
     */
    const resize = (): boolean => {
      canvas.style.width = `${boxW}px`;
      canvas.style.height = `${boxH}px`;
      const w = Math.max(1, Math.round(boxW * dpr));
      const h = Math.max(1, Math.round(boxH * dpr));
      if (canvas.width === w && canvas.height === h) return false;
      canvas.width = w;
      canvas.height = h;
      return true;
    };

    /* The ink follows the theme while the card waits: read once, a card that was
       mounted on the dark theme kept drawing white blocks after a switch to the
       light one — white on the light card, i.e. an empty card (SEEN 2026-09-24). */
    const readInk = (): string =>
      getComputedStyle(host).getPropertyValue('--pd-bobble-ink').trim() || '#ffffff';
    let ink = readInk();

    let raf = 0;
    let running = true;
    /* What the IntersectionObserver last said — the one reason to stay stopped
       that is not about the loader itself. */
    let visible = true;
    const started = performance.now();

    /* Set when the sweep begins, so its clock is its own and starts at zero
       wherever in the loop the result happened to land. */
    let exitStarted: number | undefined;
    let finished = false;
    /* When the frame on the canvas was drawn — so something that has to draw it
       again (a resize, a theme switch) draws that same moment. */
    let last: number | undefined;

    const exitAt = (now: number, from: number): number =>
      reduced ? 1 : Math.min(1, (now - from) / EXIT_MS);

    /*
     * THE PLANET. A stamp is the planet at its own size; a filled card gets it at
     * a share of the board, centred. On the way out it fades with the same number
     * the card reveals the result by (`exitReveal`), so the two cannot disagree.
     * The lattice depends only on the size, so it is worked out once per size.
     */
    let planet: {
      css: number;
      n: number;
      spec: ReturnType<typeof planetSpecFor>;
      lattice: ReturnType<typeof planetLattice>;
    } | null = null;
    const paintOrbit = (now: number): void => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const css = Math.round(
        fill ? Math.max(28, Math.min(220, wideBoard * PLANET_OF_BOARD)) : Math.min(boxW, boxH),
      );
      if (planet === null || planet.css !== css) {
        const spec = planetSpecFor(css);
        const n = planetCellsFor(css, dpr);
        planet = { css, n, spec, lattice: planetLattice(n, spec) };
      }
      const px = Math.round(css * dpr);
      const ox = Math.round((boxW * dpr - px) / 2);
      const oy = Math.round((boxH * dpr - px) / 2);
      const light = reduced ? PLANET_HOME : orbitLight(now - started);
      const fade = exitStarted === undefined ? 1 : 1 - exitReveal(exitAt(now, exitStarted));
      paintPlanet(
        ctx,
        px,
        planet.n,
        planetMarks(planet.lattice, light, planet.spec),
        ink,
        ox,
        oy,
        fade,
      );
    };
    /* Dots in six strengths, one path each: ~2000 rounded squares a frame in six fills. */
    const LEVELS = 6;
    const paintDots = (now: number): void => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (grid === null || buf === null) return;
      const fr = dotFieldAt(reduced ? 0 : now - started, grid, seed, buf, reduced, theme);
      if (exitStarted !== undefined) dotExitAt(exitReveal(exitAt(now, exitStarted)), grid, fr);
      if (fr.move !== shownMove) {
        shownMove = fr.move;
        host.dataset.move = fr.move; // for a probe: which move is on screen
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = ink;
      const pitch = grid.pitch;
      for (let level = 0; level < LEVELS; level++) {
        ctx.beginPath();
        let any = false;
        for (let i = 0; i < grid.count; i++) {
          const r = fr.r[i] as number;
          if (r <= 0.005) continue;
          const a = dotAlpha(r);
          if (Math.min(LEVELS - 1, Math.floor(((a - 0.42) / 0.58) * LEVELS)) !== level) continue;
          const x = (grid.xs[i] as number) + (fr.dx[i] as number) * pitch;
          const y = (grid.ys[i] as number) + (fr.dy[i] as number) * pitch;
          // A rounded square: a dot when small, the icon's corner when grown.
          const { half, corner } = dotShape(r);
          const hp = half * pitch;
          ctx.roundRect(x - hp, y - hp, hp * 2, hp * 2, corner * pitch);
          any = true;
        }
        if (!any) continue;
        ctx.globalAlpha = 0.42 + (0.58 * (level + 0.5)) / LEVELS;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    /* The frame on the canvas again, as it was: no clock moves, no sweep is
       reported. For when the canvas was cleared or its ink changed under it. */
    const repaint = (): void => {
      if (last === undefined) return;
      if (dots) paintDots(last);
      else paintOrbit(last);
    };

    const draw = (now: number) => {
      if (exitStarted === undefined && exitRef.current) exitStarted = now;
      if (exitStarted !== undefined) {
        const p = exitAt(now, exitStarted);
        // The card masks the finished media with this same number — see
        // `exitReveal`. One value, so the blocks and the picture cannot
        // disagree about where the edge of the sweep is.
        const reveal = exitReveal(p);
        host.style.setProperty('--pd-bobble-sweep', reveal.toFixed(4));
        sweepRef.current?.(reveal);
        /* A board the sweep has cleared has nothing left to draw — every time,
           not only the first: the IntersectionObserver restarts a stopped loop,
           and a finished one restarted by scrolling away and back used to
           reschedule itself forever, clearing an empty canvas at 60fps. */
        if (p >= 1) {
          running = false;
          if (!finished) {
            finished = true;
            doneRef.current?.();
          }
        }
      }
      last = now;
      if (dots) paintDots(now);
      else paintOrbit(now);
      // The sweep runs even under reduced motion — it is how the card hands over,
      // and skipping it would leave the blocks sitting on top of the result.
      if (running && (!reduced || exitStarted !== undefined)) raf = requestAnimationFrame(draw);
      // Reduced motion's resting frame is drawn once; the loop is then idle, and
      // `kick` is what starts it again for the sweep.
      else running = false;
    };

    let ro: ResizeObserver | undefined;
    if (fill) {
      const measure = (): void => {
        const r = host.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return;
        boxW = r.width;
        boxH = r.height;
        wideBoard = boardFor(boxW, boxH, BOARD_FILL_WIDE, maxBoard);
        if (dots && (grid === null || grid.width !== boxW || grid.height !== boxH)) {
          grid = dotGrid(boxW, boxH);
          buf = frameFor(grid);
        }
        // For a probe: the board it settled on, in CSS px.
        host.dataset.board = String(Math.round(wideBoard));
        /* Whether the field's columns land whole inside the frame too (a square
           frame, with a capped board): a frame that fades its sides for the
           columns the cascade runs off need not fade whole ones. */
        const pitch = wideBoard / 8;
        const offset = (boxW - wideBoard) / 2 / pitch;
        if (maxBoard !== undefined && Math.abs(offset - Math.round(offset)) < 0.12) {
          host.dataset.colsWhole = 'true';
        } else {
          delete host.dataset.colsWhole;
        }
        if (resize()) repaint();
      };
      measure();
      ro = new ResizeObserver(measure);
      ro.observe(host);
    } else {
      resize();
    }

    const themeWatch = new MutationObserver(() => {
      ink = readInk();
      // A running loop draws the next frame in the new ink anyway; a stopped
      // one (Reduce Motion's resting frame) would keep the old one for good.
      if (!running) repaint();
    });
    themeWatch.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-mode', 'data-flavor'],
    });

    /*
     * THE EXIT HAS TO REACH A LOOP THAT IS NOT RUNNING. `exit` is read inside
     * `draw`, so under Reduce Motion — one resting frame, then nothing — the
     * result arrived and nothing ever drew the sweep: `onExitDone` never fired,
     * the chat's card never handed over, and a studio never filed the run. The
     * one stop it must not undo is "nobody is looking" (the observer's call).
     */
    kickRef.current = () => {
      if (running || finished || !visible) return;
      running = true;
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);

    /* Nobody is looking → stop. A loader inside a collapsed panel or a
       scrolled-away card should not hold a 60fps loop open. */
    const io = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
      if (visible && !running && !finished) {
        running = true;
        raf = requestAnimationFrame(draw);
      } else if (!visible && running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    });
    io.observe(host);

    return () => {
      running = false;
      kickRef.current = null;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro?.disconnect();
      themeWatch.disconnect();
    };
  }, [size, variant, fill, maxBoard]);

  useEffect(() => {
    if (exit) kickRef.current?.();
  }, [exit]);

  const pct =
    progress === undefined ? undefined : Math.round(Math.max(0, Math.min(1, progress)) * 100);

  return (
    <div
      ref={hostRef}
      className="pd-bobble-loader-host"
      data-variant={variant}
      data-fill={fill ? 'true' : undefined}
      data-mode={
        fill && (variant === 'image' || variant === 'video' || variant === '3d')
          ? 'dots'
          : undefined
      }
      data-exiting={exit ? 'true' : undefined}
      data-testid="bobble-loader"
      style={{ '--pd-bobble-size': `${size}px` } as CSSProperties}
    >
      <canvas
        ref={canvasRef}
        className="pd-bobble-canvas"
        role="img"
        aria-label={label}
        /* In fill mode the effect owns the element's size, because only it has
           measured the box. */
        style={fill ? undefined : { width: size, height: size }}
      />
      {bare ? null : (
        <div className="pd-bobble-progress" data-testid="bobble-progress">
          <div
            className="pd-bobble-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            {...(pct === undefined ? {} : { 'aria-valuenow': pct })}
          >
            <div
              className="pd-bobble-fill"
              data-indeterminate={pct === undefined ? 'true' : undefined}
              style={pct === undefined ? undefined : { width: `${pct}%` }}
            />
          </div>
          {/* The number, when there is an honest one. "Loading" otherwise —
              The user: "show a progressbar at the bottom with % otherwise loading". */}
          <span className="pd-bobble-pct" data-testid="bobble-pct">
            {pct === undefined ? (note ?? 'Loading') : `${pct}%`}
          </span>
        </div>
      )}
    </div>
  );
}
