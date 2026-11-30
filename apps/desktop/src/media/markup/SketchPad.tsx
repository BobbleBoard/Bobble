/**
 * SKETCH — a little drawing pad, from the composer's + (the user, 2026-11-29: "give a
 * little 'sketch' button that's just a little drawing pad with all the same quick
 * image annotate tools as usual, add a little brush thickness slider and a few
 * background options, eg. dot grid, grid, blank canvas").
 *
 * It IS the picture markup: the same tools, inks, notes, Copy and Attach to chat
 * (MarkupLayer), drawn over a picture of the chosen paper instead of a photo. The
 * paper is a real file (saved like a pasted picture), so Attach works as it does on
 * any picture: the marks are laid onto it and the composer gets the file. Changing
 * the paper keeps what is drawn — marks live in the picture's pixels, and every
 * paper is the same size. The slider sets the weight of the lines drawn after it;
 * the ones already down keep theirs.
 */
import { IconButton, IconClose, Tooltip } from '@bobble/ui';
import { type JSX, useEffect, useRef, useState } from 'react';
import { pdFileUrl } from '../../chat/canvas/file-preview';
import { ExpandedScrim } from '../ExpandedScrim';
import '../image-viewer.css';
import { MarkupLayer } from './MarkupLayer';

export type SketchPaper = 'blank' | 'dots' | 'grid';

/** The paper's size: a landscape page, big enough to read back, small to send. */
export const SKETCH_SIZE = { w: 1600, h: 1000 } as const;
/** Where the lines and dots fall, in the paper's pixels. */
const PITCH = 40;
/** Black first: the pad is white paper. Then the markup's usual three. */
const SKETCH_INKS = ['#1d1d1f', '#ff3b30', '#4152f5', '#ffcc00'] as const;
/** The weights the slider offers, in the paper's pixels. */
export const SKETCH_WEIGHTS = { min: 2, max: 24, start: 6 } as const;

const PAPERS: readonly { id: SketchPaper; label: string }[] = [
  { id: 'blank', label: 'Blank' },
  { id: 'dots', label: 'Dots' },
  { id: 'grid', label: 'Grid' },
];

/** The paper as a PNG data URL: white, with a dot grid or a line grid on it. */
export function paperDataUrl(paper: SketchPaper): string {
  const canvas = document.createElement('canvas');
  canvas.width = SKETCH_SIZE.w;
  canvas.height = SKETCH_SIZE.h;
  const ctx = canvas.getContext('2d');
  if (ctx === null) return '';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, SKETCH_SIZE.w, SKETCH_SIZE.h);
  if (paper === 'dots') {
    ctx.fillStyle = '#c4c4cc';
    for (let y = PITCH / 2; y < SKETCH_SIZE.h; y += PITCH) {
      for (let x = PITCH / 2; x < SKETCH_SIZE.w; x += PITCH) {
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (paper === 'grid') {
    ctx.strokeStyle = '#e1e1e7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = PITCH; x < SKETCH_SIZE.w; x += PITCH) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, SKETCH_SIZE.h);
    }
    for (let y = PITCH; y < SKETCH_SIZE.h; y += PITCH) {
      ctx.moveTo(0, y);
      ctx.lineTo(SKETCH_SIZE.w, y);
    }
    ctx.stroke();
  }
  return canvas.toDataURL('image/png');
}

export function SketchPad({ onClose }: { onClose: () => void }): JSX.Element {
  const [paper, setPaper] = useState<SketchPaper>('dots');
  const [weight, setWeight] = useState<number>(SKETCH_WEIGHTS.start);
  /** Each paper's file, saved once (content-hashed, so the same paper is one file). */
  const [files, setFiles] = useState<Partial<Record<SketchPaper, string>>>({});
  /** The paper drawn on: the chosen one once its file is ready, till then the last
   *  one. The markup stays mounted across a change, so what is drawn stays. */
  const [shown, setShown] = useState<string | undefined>(undefined);
  const pictureRef = useRef<HTMLImageElement>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const path = files[paper] ?? shown;

  // Every paper saved up front, the chosen one first, so a change is a swap.
  useEffect(() => {
    let live = true;
    const order: SketchPaper[] = ['dots', 'grid', 'blank'];
    void (async () => {
      for (const p of order) {
        const saved = await window.piDesktop
          .invoke('attachments:save-image', { dataUrl: paperDataUrl(p) })
          .catch(() => null);
        if (!live) return;
        if (saved?.ok === true && saved.path !== undefined) {
          const at = saved.path;
          setFiles((f) => ({ ...f, [p]: at }));
        }
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    const at = files[paper];
    if (at !== undefined) setShown(at);
  }, [files, paper]);

  const controls = (
    <span className="pd-sketch-controls" data-testid="sketch-controls">
      <label className="pd-sketch-weight" title="Line weight">
        <span
          className="pd-sketch-weight-dot"
          style={{ width: 4 + weight / 3, height: 4 + weight / 3 }}
        />
        <input
          type="range"
          min={SKETCH_WEIGHTS.min}
          max={SKETCH_WEIGHTS.max}
          step={1}
          value={weight}
          aria-label="Line weight"
          data-testid="sketch-weight"
          onChange={(e) => setWeight(Number(e.target.value))}
        />
      </label>
      <span className="pd-sketch-papers">
        {PAPERS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={paper === p.id}
            aria-label={`Paper: ${p.label}`}
            className="pd-sketch-paper pd-focusable"
            data-testid={`sketch-paper-${p.id}`}
            onClick={() => setPaper(p.id)}
          >
            {p.label}
          </button>
        ))}
      </span>
    </span>
  );

  return (
    <ExpandedScrim
      label="Sketch"
      /* A click beside the paper is a slip of the pen, not "close" (the viewer's rule
         while marking up). Close and Esc still leave. */
      onClose={() => undefined}
      testid="sketch-pad"
      layout="room"
    >
      <div ref={roomRef} className="pd-viewer pd-sketch" data-notes="true" data-ready="true">
        <div className="pd-viewer-stage" data-testid="sketch-stage">
          {path !== undefined ? (
            <img
              ref={pictureRef}
              className="pd-viewer-picture pd-sketch-paper-img"
              data-testid="sketch-paper"
              src={pdFileUrl(path)}
              alt=""
              draggable={false}
            />
          ) : null}
        </div>
        {path !== undefined ? (
          <MarkupLayer
            picture={pictureRef}
            room={roomRef}
            source={{ path, name: 'sketch.png' }}
            onExit={onClose}
            onAttached={onClose}
            inks={SKETCH_INKS}
            weight={weight}
            extra={controls}
            attachName="sketch.png"
          />
        ) : null}
        <Tooltip label="Close" kbd="Esc" side="left">
          <IconButton
            aria-label="Close"
            size="sm"
            variant="ghostMuted"
            className="pd-viewer-close"
            data-testid="sketch-close"
            onClick={onClose}
          >
            <IconClose size={16} />
          </IconButton>
        </Tooltip>
      </div>
    </ExpandedScrim>
  );
}
