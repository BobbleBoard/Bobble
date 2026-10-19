/**
 * THE TAKE — one large waveform on a raised card, the Audio editor's picture.
 *
 * A ruler over it, the playhead through it, and under it what the take was
 * made from: for speech each sentence's words under the stretch of the wave
 * they came from; for music the tags, and a faint line at each bar; for an
 * effect, the description, quoted. Then play, the time, and a quiet line about
 * the take (voice and pace, or model and seed, and which take it is).
 *
 * On it, by tool: a pinned sentence (tinted, numbered, its words in the
 * composer), Trim's handles with the cut ends hatched and the fades drawn, and
 * Split's cut line following the pointer. Everything is drawn from props; the
 * room (AudioEditor.tsx) owns what they mean.
 */
import { IconPauseSolid, IconPlaySolid } from '@bobble/ui';
import { clsx } from 'clsx';
import {
  type CSSProperties,
  type JSX,
  type PointerEvent as ReactPointerEvent,
  useRef,
  useState,
} from 'react';
import { BobbleLoader } from '../../../chat/BobbleLoader';
import { LOADER_MAX_BOARD } from '../editor-model';
import { type Clip, clock, rulerTicks, type SoundKind } from './audio-model';
import type { Line } from './sentences';
import { Wave } from './Wave';

/** The card's own rows, around the wave: padding, ruler, the words, the footer. */
export const CARD_PAD_X = 24;
export const CARD_TOP = 14;
export const RULER_H = 30;
export const UNDER_H = 46;
export const FOOT_H = 58;
export const CARD_CHROME = CARD_TOP + RULER_H + UNDER_H + FOOT_H + 4;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface TrimState {
  readonly start: number;
  readonly end: number;
  readonly fadeIn: number;
  readonly fadeOut: number;
}

export function TakeCard({
  rect,
  waveH,
  duration,
  peaks,
  kind,
  lines,
  tags,
  caption,
  grid,
  clips,
  at,
  playing,
  onPlay,
  onSeek,
  tool,
  pinned,
  onPin,
  rereading,
  trim,
  onTrim,
  onCut,
  footer,
  problem,
}: {
  rect: Rect;
  waveH: number;
  duration: number;
  peaks: readonly number[] | null;
  kind: SoundKind;
  lines: readonly Line[];
  tags: readonly string[];
  caption: string;
  /** Bar lines, in seconds. */
  grid: readonly number[];
  clips: readonly Clip[];
  /** The playhead, in seconds. */
  at: number;
  playing: boolean;
  onPlay: () => void;
  onSeek: (t: number) => void;
  tool: string;
  pinned: number | null;
  onPin: (t: number) => void;
  /** The sentence being read again, swept while it runs. */
  rereading: number | null;
  trim: TrimState | null;
  onTrim: (edge: 'start' | 'end', t: number) => void;
  onCut: (t: number) => void;
  footer: string;
  /** Why the take could not be drawn, in words. */
  problem: string | null;
}): JSX.Element {
  const waveW = Math.max(1, rect.w - CARD_PAD_X * 2);
  const d = duration > 0 ? duration : 1;
  const xOf = (t: number): number => (Math.max(0, Math.min(d, t)) / d) * waveW;
  const tOf = (clientX: number, el: HTMLElement): number => {
    const r = el.getBoundingClientRect();
    return (Math.max(0, Math.min(r.width, clientX - r.left)) / Math.max(1, r.width)) * d;
  };
  const ticks = rulerTicks(duration, waveW);
  const [hoverX, setHoverX] = useState<number | null>(null);

  const pinnedLine = pinned !== null ? lines[pinned] : undefined;
  const sweepLine = rereading !== null ? lines[rereading] : undefined;
  const nowLine = lines.findIndex((l) => at >= l.start - 0.05 && at <= l.end + 0.3);

  const accent: (readonly [number, number])[] | undefined =
    pinnedLine !== undefined
      ? [[pinnedLine.start / d, pinnedLine.end / d]]
      : sweepLine !== undefined
        ? [[sweepLine.start / d, sweepLine.end / d]]
        : trim !== null
          ? []
          : undefined;
  const faint: (readonly [number, number])[] | undefined =
    trim !== null
      ? [
          [0, trim.start / d],
          [trim.end / d, 1],
        ]
      : undefined;

  const onWaveDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (problem !== null) return;
    const t = tOf(e.clientX, e.currentTarget);
    if (tool === 'pin') onPin(t);
    else if (tool === 'split') onCut(t);
    else if (tool !== 'trim') onSeek(t);
  };

  const showHead = trim === null && pinnedLine === undefined;

  /* What sits under the wave for speech: each sentence under its stretch, and
     a clip joined on with no words of its own named under its stretch. */
  const labels: { key: string; left: number; rule: number; text: string; line?: number }[] = [
    ...lines.map((l, i) => ({
      key: `${l.start.toFixed(3)}:${l.text}`,
      left: xOf(l.start),
      rule: Math.max(16, xOf(l.end) - xOf(l.start)),
      text: l.text,
      line: i,
    })),
    ...(clips.length > 1
      ? clips
          .filter((c) => !lines.some((l) => l.start >= c.start - 0.05 && l.start < c.end))
          .map((c) => ({
            key: `clip:${c.start.toFixed(3)}`,
            left: xOf(c.start) + 6,
            rule: Math.max(16, xOf(c.end) - xOf(c.start) - 12),
            text: c.name,
          }))
      : []),
  ].sort((a, b) => a.left - b.left);

  return (
    <div
      className="ae-card"
      data-testid="audio-take"
      data-kind={kind}
      data-tool={tool}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
    >
      <div className="ae-ruler" style={{ left: CARD_PAD_X, width: waveW, top: CARD_TOP }}>
        {ticks.map((tk) => (
          <span
            key={tk.t}
            className="ae-tick"
            style={{ left: xOf(tk.t) }}
            data-last={xOf(tk.t) > waveW - 30 ? 'true' : undefined}
          >
            {tk.label}
          </span>
        ))}
      </div>

      <div
        className="ae-wave"
        data-testid="audio-wave"
        style={{ left: CARD_PAD_X, top: CARD_TOP + RULER_H, width: waveW, height: waveH }}
        onPointerDown={onWaveDown}
        onPointerMove={(e) => {
          if (tool !== 'split') return;
          const r = e.currentTarget.getBoundingClientRect();
          setHoverX(Math.max(0, Math.min(r.width, e.clientX - r.left)));
        }}
        onPointerLeave={() => setHoverX(null)}
      >
        {problem !== null ? (
          <p className="ae-wave-problem" role="status">
            {problem}
          </p>
        ) : (
          <Wave
            peaks={peaks}
            width={waveW}
            height={waveH}
            played={showHead ? at / d : undefined}
            accent={accent}
            faint={faint}
            grid={grid.map((g) => g / d)}
            testid="audio-wave-canvas"
          />
        )}

        {clips.length > 1
          ? clips
              .slice(1)
              .map((c) => (
                <span
                  key={`cut-${c.start}`}
                  className="ae-cutline"
                  style={{ left: xOf(c.start) }}
                  aria-hidden="true"
                />
              ))
          : null}

        {pinnedLine !== undefined || sweepLine !== undefined ? (
          <PinRect
            left={xOf((pinnedLine ?? sweepLine)?.start ?? 0)}
            right={xOf((pinnedLine ?? sweepLine)?.end ?? 0)}
            running={sweepLine !== undefined}
          />
        ) : null}

        {trim !== null ? (
          <TrimMarks trim={trim} xOf={xOf} height={waveH} onTrim={onTrim} tOf={tOf} />
        ) : null}

        {tool === 'split' && hoverX !== null ? (
          <span
            className="ae-cutline ae-cutline--hover"
            style={{ left: hoverX }}
            aria-hidden="true"
          >
            <span className="ae-cut-tag">{clock((hoverX / waveW) * d)}</span>
          </span>
        ) : null}
      </div>

      {showHead && problem === null ? (
        <span
          className="ae-playhead"
          data-testid="audio-playhead"
          style={
            {
              left: CARD_PAD_X + xOf(at),
              top: CARD_TOP + RULER_H - 9,
              height: waveH + 9,
            } as CSSProperties
          }
          aria-hidden="true"
        />
      ) : null}

      <div
        className="ae-under"
        style={{ left: CARD_PAD_X, width: waveW, top: CARD_TOP + RULER_H + waveH, height: UNDER_H }}
      >
        {kind === 'speech' ? (
          labels.map((lb, i) => {
            const next = labels[i + 1];
            /* The words may run on past their stretch into the pause, up to
               where the next label starts — so a short sentence still reads. */
            const room = (next !== undefined ? next.left - 14 : waveW) - lb.left;
            const width = Math.max(40, lb.rule, room);
            return (
              <span
                key={lb.key}
                className="ae-line"
                data-testid={lb.line !== undefined ? 'audio-line' : 'audio-clip-name'}
                data-state={
                  lb.line === undefined
                    ? undefined
                    : pinned === lb.line || rereading === lb.line
                      ? 'pinned'
                      : nowLine === lb.line
                        ? 'now'
                        : undefined
                }
                style={{ left: lb.left, width: Math.min(width, waveW - lb.left) }}
                title={lb.text}
              >
                <i className="ae-line-rule" style={{ width: Math.min(lb.rule, waveW - lb.left) }} />
                {lb.text}
              </span>
            );
          })
        ) : kind === 'music' ? (
          <span className="ae-tags" data-testid="audio-tags">
            {tags.map((t) => (
              <span key={t} className="ae-tag">
                {t}
              </span>
            ))}
          </span>
        ) : caption !== '' ? (
          <span className="ae-caption" data-testid="audio-caption">
            “{caption}”
          </span>
        ) : null}
      </div>

      <div className="ae-foot" style={{ height: FOOT_H }}>
        <button
          type="button"
          className="ae-play pd-focusable"
          aria-label={playing ? 'Pause' : 'Play'}
          data-testid="audio-play"
          disabled={problem !== null}
          onClick={onPlay}
        >
          {playing ? <IconPauseSolid size={14} /> : <IconPlaySolid size={14} />}
        </button>
        <span className="ae-time" data-testid="audio-time">
          {trim !== null ? (
            <>
              <b>{clock(trim.start)}</b>
              <span className="ae-time-sep"> to </span>
              <b>{clock(trim.end)}</b>
            </>
          ) : (
            <>
              <b>{clock(at)}</b>
              <span className="ae-time-sep"> / {clock(duration)}</span>
            </>
          )}
        </span>
        <span className="ae-foot-meta" data-testid="audio-footer">
          {footer}
        </span>
      </div>
    </div>
  );
}

function PinRect({
  left,
  right,
  running,
}: {
  left: number;
  right: number;
  running: boolean;
}): JSX.Element {
  return (
    <span
      className={clsx('ae-pinrect', running && 'ae-pinrect--running')}
      data-testid="audio-pinrect"
      style={{ left: left - 6, width: Math.max(16, right - left + 12) }}
    >
      {running ? <span className="ed-sweep ae-pinrect-sweep" /> : null}
      <span
        className="ed-pin ae-pin"
        data-state={running ? 'running' : 'draft'}
        style={{ '--c': 'var(--ed-pin-1)' } as CSSProperties}
      >
        1
      </span>
    </span>
  );
}

function TrimMarks({
  trim,
  xOf,
  height,
  onTrim,
  tOf,
}: {
  trim: TrimState;
  xOf: (t: number) => number;
  height: number;
  onTrim: (edge: 'start' | 'end', t: number) => void;
  tOf: (clientX: number, el: HTMLElement) => number;
}): JSX.Element {
  const a = xOf(trim.start);
  const b = xOf(trim.end);
  const ai = xOf(trim.start + trim.fadeIn);
  const bo = xOf(trim.end - trim.fadeOut);
  const dragging = useRef<'start' | 'end' | null>(null);
  /* The fades, drawn as the gain they apply: a raised cosine up from the
     handle's foot, and back down into the other. */
  const curve = (x0: number, x1: number, up: boolean): string => {
    const pts: string[] = [];
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const g = 0.5 - 0.5 * Math.cos(Math.PI * f);
      const y = height - 6 - (height - 12) * (up ? g : 1 - g);
      pts.push(`${(x0 + (x1 - x0) * f).toFixed(1)},${y.toFixed(1)}`);
    }
    return `M${pts.join(' L')}`;
  };
  const handle = (edge: 'start' | 'end', x: number): JSX.Element => (
    <span
      className="ae-handle"
      data-edge={edge}
      data-testid={`audio-trim-${edge}`}
      role="slider"
      aria-label={edge === 'start' ? 'Trim start' : 'Trim end'}
      aria-valuenow={Math.round((edge === 'start' ? trim.start : trim.end) * 10) / 10}
      tabIndex={0}
      style={{ left: x }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragging.current = edge;
      }}
      onPointerMove={(e) => {
        if (dragging.current !== edge) return;
        const wave = e.currentTarget.parentElement?.parentElement;
        if (wave instanceof HTMLElement) onTrim(edge, tOf(e.clientX, wave));
      }}
      onPointerUp={() => {
        dragging.current = null;
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 1 : 0.1;
        const now = edge === 'start' ? trim.start : trim.end;
        if (e.key === 'ArrowLeft') onTrim(edge, now - step);
        if (e.key === 'ArrowRight') onTrim(edge, now + step);
      }}
    >
      <i />
    </span>
  );
  return (
    <span className="ae-trim" aria-hidden="false">
      <span className="ae-hatch" style={{ left: 0, width: Math.max(0, a) }} />
      <span className="ae-hatch" style={{ left: b, right: 0 }} />
      <svg className="ae-fades" width="100%" height={height} aria-hidden="true">
        <title>Fades</title>
        {trim.fadeIn > 0 ? <path d={curve(a, ai, true)} /> : null}
        {trim.fadeOut > 0 ? <path d={curve(bo, b, false)} /> : null}
      </svg>
      {handle('start', a)}
      {handle('end', b)}
    </span>
  );
}

/**
 * THE GENERATING CARD — the take's frame, filled by the app's own loader.
 *
 * The editors' rule (editor-model LOADER_MAX_BOARD): the loader's board stops
 * growing at 340 px, so on a card this wide the mark is the loader as designed
 * — never a handful of giant blocks — and its dot field and cascade fill the
 * frame around it, fading at the card's edge rather than being cut by it.
 */

export function GeneratingCard({
  rect,
  label,
  progress,
  line,
  done,
  onDone,
}: {
  rect: Rect;
  label: string;
  progress: number | undefined;
  line: string;
  done: boolean;
  onDone: () => void;
}): JSX.Element {
  return (
    <>
      <div
        className="ae-card ae-card--pending"
        data-testid="audio-pending"
        style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
      >
        <BobbleLoader
          fill
          bare
          maxBoard={LOADER_MAX_BOARD}
          variant="audio"
          label={label}
          exit={done}
          onExitDone={onDone}
        />
      </div>
      <div
        className="ae-pending-meta"
        data-testid="audio-waiting"
        style={{ left: rect.x, width: rect.w, top: rect.y + rect.h + 14 }}
      >
        <span
          className="ae-pending-bar"
          data-indeterminate={progress === undefined ? 'true' : undefined}
        >
          <i
            style={progress !== undefined ? { width: `${Math.round(progress * 100)}%` } : undefined}
          />
        </span>
        <span className="ae-pending-line">
          <span>{line}</span>
          {progress !== undefined ? (
            <span className="ae-pending-pct">{Math.round(progress * 100)}%</span>
          ) : null}
        </span>
      </div>
    </>
  );
}
