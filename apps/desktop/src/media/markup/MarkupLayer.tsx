/**
 * MARKUP AND COMMENT, ONE TOOL (the user, 2026-11-23: quick markup on every picture,
 * "merge Markup and Comment into one tool in the left rail of the viewer"; the
 * reference had a pen / text / shape toolbar and numbered comment pins).
 *
 * The viewer's rail turns it on. A pill of tools stands at the top of the room (pen,
 * box, arrow, words, a numbered note), three inks, undo and clear; the marks are
 * drawn over the picture in its own pixels (markup-model.ts), and each note's
 * words sit in a list at the right, numbered like its pin. "Attach to chat" lays
 * the marks onto the picture, saves it and hands it to the composer with the notes
 * written out ("1. Make these rocks sharper"), so the model gets the picture and
 * what the pins mean; Copy puts the marked picture on the clipboard.
 */
import { Button, Glyph, IconCheck, IconClose, IconCopy, IconPencil, IconTrash } from '@bobble/ui';
import {
  type CSSProperties,
  type JSX,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { pdFileUrl } from '../../chat/canvas/file-preview';
import { usePiStore } from '../../state/pi-slice';
import { copyFile } from '../media-actions';
import { sendToChat } from '../send-to-chat';
import {
  arrowHead,
  drawMarks,
  fontFor,
  MARK_COLORS,
  type Mark,
  type MarkTool,
  nextNote,
  notesText,
  type Point,
  penPath,
  pinFor,
  strokeFor,
} from './markup-model';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The marks laid onto the picture, saved as a file of its own; its path, or null. */
export async function flattenToFile(path: string, marks: readonly Mark[]): Promise<string | null> {
  try {
    const blob = await (await fetch(pdFileUrl(path))).blob();
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return null;
    ctx.drawImage(bmp, 0, 0);
    drawMarks(ctx, marks, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    const saved = await window.piDesktop.invoke('attachments:save-image', { dataUrl });
    return saved.ok && saved.path !== undefined ? saved.path : null;
  } catch {
    return null;
  }
}

const TOOLS: readonly { id: MarkTool; label: string; icon: JSX.Element }[] = [
  { id: 'pen', label: 'Pen', icon: <IconPencil size={16} /> },
  { id: 'box', label: 'Box', icon: <Glyph name="shapeBox" size={16} /> },
  { id: 'arrow', label: 'Arrow', icon: <Glyph name="shapeArrow" size={16} /> },
  { id: 'text', label: 'Words', icon: <Glyph name="text" size={16} /> },
  { id: 'note', label: 'Numbered note', icon: <Glyph name="comment" size={16} /> },
];

const INK_NAMES: Record<string, string> = {
  '#ff3b30': 'Red',
  '#ffcc00': 'Yellow',
  '#4152f5': 'Blue',
  '#1d1d1f': 'Black',
};

export function MarkupLayer({
  picture,
  room,
  source,
  onExit,
  onAttached,
  inks = MARK_COLORS,
  weight,
  extra,
  attachName,
}: {
  picture: RefObject<HTMLImageElement | null>;
  room: RefObject<HTMLDivElement | null>;
  /** The version on screen. */
  source: { path: string; name: string };
  onExit: () => void;
  /** Handed to the composer: the viewer closes. */
  onAttached: () => void;
  /** The inks offered (the sketch pad starts with black: it draws on white). */
  inks?: readonly string[];
  /** The line weight new marks take, in the picture's pixels (the sketch pad's slider). */
  weight?: number;
  /** More controls in the bar, before Undo (the sketch pad's slider and backgrounds). */
  extra?: ReactNode;
  /** The attached file's name when there are marks (default `<name>-marked.png`). */
  attachName?: string;
}): JSX.Element {
  const [tool, setTool] = useState<MarkTool>('pen');
  const [color, setColor] = useState(0);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [draft, setDraft] = useState<Mark | null>(null);
  const [words, setWords] = useState<{ at: Point; screen: [number, number]; value: string } | null>(
    null,
  );
  const [box, setBox] = useState<Box | null>(null);
  const [busy, setBusy] = useState<'copy' | 'attach' | null>(null);
  const [copied, setCopied] = useState(false);
  const noteInputs = useRef(new Map<number, HTMLInputElement>());
  const [focusNote, setFocusNote] = useState<number | null>(null);

  const natural = (): [number, number] => {
    const img = picture.current;
    return [img?.naturalWidth || 1, img?.naturalHeight || 1];
  };

  /* The overlay is the picture's own box, kept in step with the stage. */
  useLayoutEffect(() => {
    const measure = (): void => {
      const img = picture.current;
      const host = room.current;
      if (img === null || host === null) return;
      const a = img.getBoundingClientRect();
      const b = host.getBoundingClientRect();
      setBox({ left: a.left - b.left, top: a.top - b.top, width: a.width, height: a.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (picture.current !== null) ro.observe(picture.current);
    if (room.current !== null) ro.observe(room.current);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [picture, room]);

  useEffect(() => {
    if (focusNote === null) return;
    noteInputs.current.get(focusNote)?.focus();
    setFocusNote(null);
  }, [focusNote]);

  /* Escape leaves markup first (the viewer stays); ⌘Z takes back the last mark. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const typing = (e.target as HTMLElement | null)?.closest('input, textarea') !== null;
      if (e.key === 'Escape' && !typing) {
        e.preventDefault();
        onExit();
      } else if (e.key === 'z' && (e.metaKey || e.ctrlKey) && !typing) {
        e.preventDefault();
        setMarks((m) => m.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onExit]);

  const toImage = (e: { clientX: number; clientY: number }): Point => {
    const img = picture.current;
    const [w, h] = natural();
    if (img === null) return [0, 0];
    const r = img.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h];
  };

  const ink = inks[color] ?? inks[0] ?? MARK_COLORS[0];
  const commitWords = (): void => {
    if (words !== null && words.value.trim() !== '') {
      const text = words.value.trim();
      setMarks((m) => [...m, { kind: 'text', color: ink, at: words.at, text }]);
    }
    setWords(null);
  };

  const onDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    const p = toImage(e);
    if (tool === 'text') {
      commitWords();
      const host = room.current?.getBoundingClientRect();
      setWords({
        at: p,
        screen: [e.clientX - (host?.left ?? 0), e.clientY - (host?.top ?? 0)],
        value: '',
      });
      return;
    }
    if (tool === 'note') {
      const n = nextNote(marks);
      setMarks((m) => [...m, { kind: 'note', at: p, n, text: '' }]);
      setFocusNote(n);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const w = weight !== undefined ? { w: weight } : {};
    if (tool === 'pen') setDraft({ kind: 'pen', color: ink, points: [p], ...w });
    else setDraft({ kind: tool, color: ink, a: p, b: p, ...w });
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (draft === null) return;
    const p = toImage(e);
    if (draft.kind === 'pen') setDraft({ ...draft, points: [...draft.points, p] });
    else if (draft.kind === 'box' || draft.kind === 'arrow') setDraft({ ...draft, b: p });
  };
  const onUp = (): void => {
    if (draft === null) return;
    const tiny =
      (draft.kind === 'pen' && draft.points.length < 2) ||
      ((draft.kind === 'box' || draft.kind === 'arrow') &&
        Math.hypot(draft.b[0] - draft.a[0], draft.b[1] - draft.a[1]) < 4);
    if (!tiny) setMarks((m) => [...m, draft]);
    setDraft(null);
  };

  const notes = marks.filter((m): m is Extract<Mark, { kind: 'note' }> => m.kind === 'note');

  const setNoteText = (n: number, text: string): void =>
    setMarks((m) => m.map((x) => (x.kind === 'note' && x.n === n ? { ...x, text } : x)));
  const dropNote = (n: number): void =>
    setMarks((m) => m.filter((x) => !(x.kind === 'note' && x.n === n)));

  const flatten = (): Promise<string | null> =>
    marks.length === 0 ? Promise.resolve(source.path) : flattenToFile(source.path, marks);
  const copy = async (): Promise<void> => {
    setBusy('copy');
    const path = await flatten();
    setBusy(null);
    if (path !== null && (await copyFile(path))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }
  };
  const attach = async (): Promise<void> => {
    setBusy('attach');
    const path = await flatten();
    if (path === null) {
      setBusy(null);
      return;
    }
    const stem = source.name.replace(/\.[^.]+$/, '');
    const said = notesText(marks);
    /* The words first: the composer drains both as it renders behind the viewer. */
    if (said !== '') usePiStore.setState({ composerText: said });
    await sendToChat({
      path,
      name: marks.length > 0 ? (attachName ?? `${stem}-marked.png`) : source.name,
      kind: 'image',
    });
    setBusy(null);
    onAttached();
  };

  const [w, h] = natural();
  const sw = strokeFor(w, h);
  const draw = (m: Mark, i: number | 'draft'): JSX.Element | null => {
    const key = i === 'draft' ? 'draft' : `m${i}`;
    if (m.kind === 'pen') {
      return (
        <path
          key={key}
          data-mark="pen"
          d={penPath(m.points)}
          fill="none"
          stroke={m.color}
          strokeWidth={m.w ?? sw}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }
    if (m.kind === 'box') {
      return (
        <rect
          key={key}
          data-mark="box"
          x={Math.min(m.a[0], m.b[0])}
          y={Math.min(m.a[1], m.b[1])}
          width={Math.abs(m.b[0] - m.a[0])}
          height={Math.abs(m.b[1] - m.a[1])}
          fill="none"
          stroke={m.color}
          strokeWidth={m.w ?? sw}
          strokeLinejoin="round"
        />
      );
    }
    if (m.kind === 'arrow') {
      const lw = m.w ?? sw;
      const [l, r] = arrowHead(m.a, m.b, lw * 5);
      return (
        <g key={key} data-mark="arrow" stroke={m.color} strokeWidth={lw} strokeLinecap="round">
          <line x1={m.a[0]} y1={m.a[1]} x2={m.b[0]} y2={m.b[1]} />
          <polyline
            points={`${l[0]},${l[1]} ${m.b[0]},${m.b[1]} ${r[0]},${r[1]}`}
            fill="none"
            strokeLinejoin="round"
          />
        </g>
      );
    }
    if (m.kind === 'text') {
      const size = fontFor(w, h);
      return (
        <text
          key={key}
          data-mark="text"
          x={m.at[0]}
          y={m.at[1]}
          dominantBaseline="hanging"
          fill={m.color}
          stroke="rgba(0,0,0,0.55)"
          strokeWidth={Math.max(2, size / 6)}
          paintOrder="stroke"
          fontSize={size}
          fontWeight={600}
          fontFamily="-apple-system, system-ui, sans-serif"
        >
          {m.text}
        </text>
      );
    }
    const r = pinFor(w, h);
    return (
      <g key={key} data-mark="note">
        <circle cx={m.at[0]} cy={m.at[1]} r={r} fill="#4152f5" stroke="#fff" strokeWidth={r / 5} />
        <text
          x={m.at[0]}
          y={m.at[1]}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#fff"
          fontSize={r * 1.15}
          fontWeight={700}
          fontFamily="-apple-system, system-ui, sans-serif"
        >
          {m.n}
        </text>
      </g>
    );
  };

  return (
    <>
      <div className="pd-markup-bar" role="toolbar" aria-label="Markup" data-testid="markup-bar">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            className="pd-markup-btn pd-focusable"
            aria-label={t.label}
            title={t.label}
            aria-pressed={tool === t.id}
            data-testid={`markup-tool-${t.id}`}
            onClick={() => {
              commitWords();
              setTool(t.id);
            }}
          >
            {t.icon}
          </button>
        ))}
        <span className="pd-markup-sep" aria-hidden="true" />
        {inks.map((c, i) => (
          <button
            key={c}
            type="button"
            className="pd-markup-swatch pd-focusable"
            aria-label={INK_NAMES[c] ?? c}
            aria-pressed={color === i}
            data-testid={`markup-color-${i}`}
            style={{ '--mk-swatch': c } as CSSProperties}
            onClick={() => setColor(i)}
          />
        ))}
        <span className="pd-markup-sep" aria-hidden="true" />
        {extra !== undefined ? (
          <>
            {extra}
            <span className="pd-markup-sep" aria-hidden="true" />
          </>
        ) : null}
        <button
          type="button"
          className="pd-markup-btn pd-focusable"
          aria-label="Undo"
          title="Undo (⌘Z)"
          data-testid="markup-undo"
          disabled={marks.length === 0}
          onClick={() => setMarks((m) => m.slice(0, -1))}
        >
          <Glyph name="undo" size={16} />
        </button>
        <button
          type="button"
          className="pd-markup-btn pd-focusable"
          aria-label="Clear"
          title="Clear"
          data-testid="markup-clear"
          disabled={marks.length === 0}
          onClick={() => setMarks([])}
        >
          <IconTrash size={16} />
        </button>
        <span className="pd-markup-sep" aria-hidden="true" />
        <button
          type="button"
          className="pd-markup-btn pd-focusable"
          aria-label={copied ? 'Copied' : 'Copy the marked picture'}
          title="Copy the marked picture"
          data-testid="markup-copy"
          disabled={busy !== null}
          onClick={() => void copy()}
        >
          {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
        </button>
        <Button
          variant="accent"
          size="sm"
          className="pd-markup-attach"
          data-testid="markup-attach"
          disabled={busy !== null}
          onClick={() => void attach()}
        >
          Attach to chat
        </Button>
        <button
          type="button"
          className="pd-markup-btn pd-focusable"
          aria-label="Done marking up"
          title="Done (Esc)"
          data-testid="markup-done"
          onClick={onExit}
        >
          <IconClose size={14} />
        </button>
      </div>

      {box !== null ? (
        <div
          className="pd-markup-layer"
          data-testid="markup-layer"
          data-tool={tool}
          style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
          onPointerDown={onDown}
          /* The click that places a word or a note must not take the focus back
             from the field it just opened (SEEN: the typing went nowhere). */
          onMouseDown={(e) => e.preventDefault()}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <svg
            viewBox={`0 0 ${w} ${h}`}
            preserveAspectRatio="none"
            width="100%"
            height="100%"
            aria-hidden="true"
          >
            {marks.map((m, i) => draw(m, i))}
            {draft !== null ? draw(draft, 'draft') : null}
          </svg>
        </div>
      ) : null}

      {words !== null ? (
        <input
          // biome-ignore lint/a11y/noAutofocus: the words go where the person clicked
          autoFocus
          className="pd-markup-words"
          data-testid="markup-words"
          aria-label="Words on the picture"
          style={{ left: words.screen[0], top: words.screen[1], color: ink }}
          value={words.value}
          onChange={(e) => setWords({ ...words, value: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitWords();
            if (e.key === 'Escape') {
              e.preventDefault();
              setWords(null);
            }
          }}
          onBlur={commitWords}
        />
      ) : null}

      {/* Always up while marking up: the stage keeps its column from the start, so
          the picture moves once (on entering markup), never under the pen. */}
      <div className="pd-markup-notes" data-testid="markup-notes">
        <div className="pd-markup-notes-title">Notes</div>
        {notes.length === 0 ? (
          <p className="pd-markup-notes-empty">
            Pick the numbered note, then click the picture where something should change.
          </p>
        ) : null}
        {notes
          .slice()
          .sort((a, b) => a.n - b.n)
          .map((n) => (
            <div key={n.n} className="pd-markup-note" data-testid="markup-note">
              <span className="pd-markup-note-n">{n.n}</span>
              <input
                ref={(el) => {
                  if (el === null) noteInputs.current.delete(n.n);
                  else noteInputs.current.set(n.n, el);
                }}
                className="pd-markup-note-input"
                aria-label={`Note ${n.n}`}
                placeholder="What should change here?"
                value={n.text}
                onChange={(e) => setNoteText(n.n, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
              />
              <button
                type="button"
                className="pd-markup-note-drop pd-focusable"
                aria-label={`Remove note ${n.n}`}
                onClick={() => dropNote(n.n)}
              >
                <IconClose size={11} />
              </button>
            </div>
          ))}
      </div>
    </>
  );
}
