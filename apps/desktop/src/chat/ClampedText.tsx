import { useLayoutEffect, useRef, useState } from 'react';

/** Lines of a user message shown before it is folded behind "Show more". */
const USER_CLAMP_LINES = 12;
/** A fold hides at least this many more lines, or the message is shown whole. */
const USER_FOLD_SLACK = 2;
/** Folded, no more than this is laid out at all: a paste can be enormous. */
const USER_FOLD_PREVIEW_LINES = 60;
const USER_FOLD_PREVIEW_CHARS = 6000;

/**
 * A long user message, folded.
 *
 * The user: "some of these messages are really really long, keep user message
 * bubbles short with a 'show more'." A pasted spec can be hundreds of lines,
 * and it pushes the reply — the thing being looked for — off the screen.
 * Short ones are untouched: a fold on three lines is worse than no fold.
 *
 * THE FOLD IS DRAWN, NOT CUT (the user, 2026-11-26, D32): "show more button on
 * long user messages must show at bottom left of user block rather than right,
 * bottom of user block should be faded out similar to chat scroll fade at top,
 * and no underline w/ or w/o hover, darken text on hover". It used to slice the
 * text at twelve source lines and put an underlined "Show more" after the last
 * word, wherever that ended. Now the text is clamped at twelve DRAWN lines and
 * fades out under its last two, the way the chat fades under its top edge, and
 * Show more / Show less is its own line at the bubble's bottom left. Whether to
 * fold is measured from the text's laid-out height, so a single long paragraph
 * folds like a long list does.
 */
export function ClampedText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [tall, setTall] = useState(false);
  const bodyRef = useRef<HTMLSpanElement>(null);
  const preview = open
    ? text
    : text.split('\n', USER_FOLD_PREVIEW_LINES).join('\n').slice(0, USER_FOLD_PREVIEW_CHARS);
  const cutShort = preview.length < text.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measured whenever the laid-out text changes.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el === null) return;
    const measure = (): void => {
      const style = getComputedStyle(el);
      const line =
        Number.parseFloat(style.lineHeight) || (Number.parseFloat(style.fontSize) || 0) * 1.4;
      if (line === 0) return;
      // scrollHeight is the text's own height whether or not it is clamped.
      setTall(el.scrollHeight > (USER_CLAMP_LINES + USER_FOLD_SLACK) * line);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [preview]);
  // Opened, it stays foldable: only a long message offers to open.
  const long = open || tall || cutShort;
  return (
    <span
      className="pd-usermsg-fold"
      data-folded={(long && !open) || undefined}
      /* Opening it keeps its top where it is and grows down (ChatThread's click
         hold, D40); shutting it keeps the button under the pointer. */
      data-expand-anchor={(long && !open) || undefined}
    >
      <span ref={bodyRef} className="pd-usermsg-body whitespace-pre-wrap">
        {preview}
      </span>
      {long ? (
        <button
          type="button"
          className="pd-usermsg-more pd-focusable"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Show less' : 'Show more'}
        </button>
      ) : null}
    </span>
  );
}
