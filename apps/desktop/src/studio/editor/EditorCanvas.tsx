/**
 * What the Image editor draws ON its canvas and around it: the waiting line
 * (shared with the Video editor), a cutout's new background, a pin, its region
 * and its chip in the composer, the crop frame, text being set, and the colour
 * swatches the strips use. (The empty room is the shared EditorStart.)
 *
 * Split from ImageEditor.tsx, which keeps the room's state and what the send
 * runs; everything here is drawn from props.
 */
import { Button, IconClose } from '@bobble/ui';
import { type CSSProperties, type JSX, useEffect, useRef } from 'react';
import { centredCrop, ratioOf, waitingLine } from './editor-model';
import type { PinOnPicture } from './editor-store';
import { srcOf } from './picture-ops';

export type Fill = 'transparent' | 'white' | 'colour' | 'blur' | 'scene';

export interface Background {
  readonly for: string;
  readonly status: 'working' | 'ready' | 'failed';
  readonly cutout?: string;
  readonly reason?: string;
  readonly fill: Fill;
  readonly colour: string;
}

export interface TextDraft {
  readonly for: string;
  readonly text: string;
  readonly fx: number;
  readonly fy: number;
  readonly size: 'S' | 'M' | 'L';
  readonly colour: string;
}

export const TEXT_SIZES = { S: 0.06, M: 0.1, L: 0.15 } as const;
/* Out of the no-purple band; white and ink first because most text is one. */
export const SWATCHES = ['#ffffff', '#1d1d1f', '#e8590c', '#f2c94c', '#2b8a3e'] as const;
export const BACKDROP_SWATCHES = ['#f2efe9', '#1d1d1f', '#d9ecef', '#f6dcc8', '#dbe8d4'] as const;

export function rectStyle(r: { x: number; y: number; w: number; h: number }): CSSProperties {
  return { left: r.x, top: r.y, width: r.w, height: r.h };
}

export function Swatches({
  colours,
  value,
  onChange,
}: {
  colours: readonly string[];
  value: string;
  onChange: (c: string) => void;
}): JSX.Element {
  return (
    <span className="ed-swatches">
      {colours.map((c) => (
        <button
          key={c}
          type="button"
          className="ed-swatch pd-focusable"
          style={{ background: c }}
          aria-label={`Colour ${c}`}
          data-on={c === value ? 'true' : undefined}
          onClick={() => onChange(c)}
        />
      ))}
    </span>
  );
}

export function WaitingLine({
  box,
  job,
  takes,
  extra,
  onStop,
}: {
  box: { x: number; y: number; w: number; h: number };
  job: { step?: number; total?: number; note?: string; startedAt: number };
  takes: number;
  /** What is being made, at the line's end ("4 s at 768 × 432"). */
  extra?: string;
  onStop: (() => void) | undefined;
}): JSX.Element {
  return (
    <div
      className="ed-pending-meta"
      data-testid="editor-waiting"
      style={{ left: box.x, width: box.w, top: box.y + box.h + 16 }}
    >
      <span>{waitingLine(job, Date.now() - job.startedAt, takes, extra)}</span>
      {onStop !== undefined ? (
        <Button variant="ghost" size="sm" data-testid="editor-stop" onClick={onStop}>
          Stop
        </Button>
      ) : null}
    </div>
  );
}

export function BackdropPreview({
  bg,
  original,
}: {
  bg: Background;
  original: string;
}): JSX.Element {
  const cut = srcOf(bg.cutout ?? '');
  return (
    <div className="ed-backdrop" data-fill={bg.fill}>
      {bg.fill === 'transparent' || bg.fill === 'scene' ? <span className="ed-checker" /> : null}
      {bg.fill === 'white' ? (
        <span className="ed-backdrop-fill" style={{ background: '#fff' }} />
      ) : null}
      {bg.fill === 'colour' ? (
        <span className="ed-backdrop-fill" style={{ background: bg.colour }} />
      ) : null}
      {bg.fill === 'blur' ? (
        // biome-ignore lint/a11y/useAltText: decoration behind the subject
        <img className="ed-backdrop-blur" src={original} draggable={false} />
      ) : null}
      {/* biome-ignore lint/a11y/useAltText: the subject, cut out */}
      <img className="ed-doc-img" src={cut} draggable={false} />
    </div>
  );
}

export function PinMarks({
  pin,
  nat,
  box,
  overlay,
  running,
}: {
  pin: PinOnPicture;
  nat: { w: number; h: number };
  box: { w: number; h: number };
  overlay: { fill: string; edge: string } | null;
  running: boolean;
}): JSX.Element {
  const sx = box.w / nat.w;
  const sy = box.h / nat.h;
  const px = pin.x * sx;
  const py = pin.y * sy;
  const c = { '--c': 'var(--ed-pin-1)' } as CSSProperties;
  const regionStyle: CSSProperties = {
    left: pin.region.x * sx,
    top: pin.region.y * sy,
    width: pin.region.width * sx,
    height: pin.region.height * sy,
  };
  return (
    <>
      {pin.maskDataUrl !== undefined && overlay !== null ? (
        <div className="ed-region" style={{ ...c, inset: 0 }} data-testid="editor-region">
          <i
            className="ed-region-fill"
            style={{ maskImage: `url(${overlay.fill})`, WebkitMaskImage: `url(${overlay.fill})` }}
          />
          <i
            className="ed-region-edge"
            style={{ maskImage: `url(${overlay.edge})`, WebkitMaskImage: `url(${overlay.edge})` }}
          />
        </div>
      ) : pin.r !== undefined ? (
        <div
          className="ed-disc"
          data-testid="editor-region"
          style={{
            ...c,
            left: px - pin.r * sx,
            top: py - pin.r * sy,
            width: pin.r * 2 * sx,
            height: pin.r * 2 * sy,
          }}
        />
      ) : null}
      {running ? (
        <span
          className={`ed-sweep${pin.maskDataUrl === undefined ? ' ed-sweep--disc' : ''}`}
          data-testid="editor-region-sweep"
          style={
            pin.maskDataUrl === undefined && pin.r !== undefined
              ? {
                  left: px - pin.r * sx,
                  top: py - pin.r * sy,
                  width: pin.r * 2 * sx,
                  height: pin.r * 2 * sy,
                }
              : overlay !== null
                ? /* The sweep runs inside the object, not its box. */
                  {
                    inset: 0,
                    maskImage: `url(${overlay.fill})`,
                    WebkitMaskImage: `url(${overlay.fill})`,
                  }
                : regionStyle
          }
        />
      ) : null}
      <span
        className="ed-pin"
        data-state={running ? 'running' : 'draft'}
        data-testid="editor-pin"
        style={{ ...c, left: px, top: py }}
      >
        {pin.n}
      </span>
    </>
  );
}

export function CropFrame({
  nat,
  box,
  shape,
}: {
  nat: { w: number; h: number };
  box: { w: number; h: number };
  shape: string;
}): JSX.Element | null {
  const r = ratioOf(shape);
  if (r === null) return null;
  const c = centredCrop(nat.w, nat.h, r);
  const sx = box.w / nat.w;
  const sy = box.h / nat.h;
  return (
    <div className="ed-cropclip">
      <span
        className="ed-cropframe"
        data-testid="editor-crop-frame"
        style={{ left: c.x * sx, top: c.y * sy, width: c.width * sx, height: c.height * sy }}
      />
    </div>
  );
}

export function TextOnCanvas({
  draft,
  box,
  onChange,
}: {
  draft: TextDraft;
  box: { w: number; h: number };
  onChange: (t: TextDraft) => void;
}): JSX.Element {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    /* After the + menu has finished closing, so the field keeps the focus. */
    const id = window.setTimeout(() => ref.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, []);
  const px = Math.max(10, TEXT_SIZES[draft.size] * box.h);
  const drag = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  const lines = Math.max(1, draft.text.split('\n').length);
  return (
    <div
      className="ed-sel"
      data-testid="editor-text-layer"
      style={{ left: draft.fx * box.w, top: draft.fy * box.h }}
      onPointerDown={(e) => {
        if (e.target === ref.current) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, fx: draft.fx, fy: draft.fy };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d === null) return;
        const fx = Math.min(1, Math.max(0, d.fx + (e.clientX - d.x) / box.w));
        const fy = Math.min(1, Math.max(0, d.fy + (e.clientY - d.y) / box.h));
        onChange({ ...draft, fx, fy });
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
    >
      {/* The field is exactly as wide as its words: a hidden copy of them
          sizes the grid cell the field fills (the frame hugs the type). */}
      <span className="ed-textfit">
        <span
          className="ed-textlayer ed-textghost"
          aria-hidden="true"
          style={{ fontSize: px, lineHeight: 1.15 }}
        >
          {`${draft.text === '' ? 'Your text' : draft.text} `}
        </span>
        <textarea
          ref={ref}
          className="ed-textlayer"
          data-testid="editor-text-input"
          value={draft.text}
          placeholder="Your text"
          rows={lines}
          /* One column, so the hidden copy of the words — not the field's
             default 20 — decides how wide the frame is. */
          cols={1}
          style={{ fontSize: px, lineHeight: 1.15, color: draft.colour }}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => onChange({ ...draft, text: e.target.value })}
        />
      </span>
      <i style={{ left: -5, top: -5 }} />
      <i style={{ right: -5, top: -5 }} />
      <i style={{ left: -5, bottom: -5 }} />
      <i style={{ right: -5, bottom: -5 }} />
    </div>
  );
}

/**
 * A pin's place in the composer's attachment row: its number, what it is, the
 * edit it runs (`op` — a picture's region edit, a sentence's re-read).
 */
export function PinChip({
  pin,
  onRemove,
  op = 'Region edit',
}: {
  pin: Pick<PinOnPicture, 'n' | 'label'>;
  onRemove: () => void;
  op?: string;
}): JSX.Element {
  return (
    <span className="ed-pinchip" data-testid="editor-pin-chip">
      <span className="ed-hnum" style={{ ['--c' as string]: 'var(--ed-pin-1)' }}>
        {pin.n}
      </span>
      <span className="ed-pinchip-text">
        {pin.label}
        <span className="ed-pinchip-op">{op}</span>
      </span>
      <button
        type="button"
        className="ed-pinchip-x pd-focusable"
        aria-label="Remove pin"
        data-testid="editor-pin-remove"
        onClick={onRemove}
      >
        <IconClose size={12} />
      </button>
    </span>
  );
}
