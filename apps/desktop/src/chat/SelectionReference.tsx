/**
 * HIGHLIGHT TO REFERENCE (D21, the user 2026-11-26): select words in a message and a
 * small "Reference" button stands above the selection (the curvy up-and-right arrow);
 * clicking it puts the passage in the composer as a card. Only a selection inside the
 * thread's messages, never one in a field; it follows the selection as the thread
 * scrolls and goes when the selection does. The button keeps the selection (its
 * mousedown is not a click into the page).
 */
import { Glyph } from '@bobble/ui';
import { type JSX, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuoteStore } from './composer/quote-store';

interface Place {
  x: number;
  y: number;
  /** No room above the selection: stand under it instead. */
  below: boolean;
  text: string;
}

/** Room the button needs above the selection before it goes under. */
const ABOVE = 48;

/** The selection, when it is a passage of a message in the thread. */
function readSelection(): Place | null {
  const sel = window.getSelection();
  if (sel === null || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  const el = (n: Node): Element | null => (n instanceof Element ? n : n.parentElement);
  const a = el(range.startContainer);
  const b = el(range.endContainer);
  if (a === null || b === null) return null;
  const thread = a.closest('[data-testid="chat-scroll"]');
  if (thread === null || !thread.contains(b)) return null;
  if (a.closest('.pd-msg') === null && b.closest('.pd-msg') === null) return null;
  if (a.closest('input, textarea, [contenteditable="true"]') !== null) return null;
  const text = sel.toString().trim();
  if (text.length < 2) return null;
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  const box = range.getBoundingClientRect();
  const top = rects[0]?.top ?? box.top;
  const bounds = thread.getBoundingClientRect();
  // Scrolled out of the thread's view: nothing to stand over.
  if (box.bottom < bounds.top || box.top > bounds.bottom) return null;
  const below = top - bounds.top < ABOVE;
  const x = Math.min(Math.max(box.left + box.width / 2, bounds.left + 60), bounds.right - 60);
  return { x, y: below ? box.bottom + 8 : top - 8, below, text };
}

export function SelectionReference(): JSX.Element | null {
  const [place, setPlace] = useState<Place | null>(null);

  useEffect(() => {
    let frame = 0;
    const read = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setPlace(readSelection()));
    };
    /* Shown when a selection is MADE (the pointer or the keys let go), gone the
       moment it is gone, and kept over the words while the thread scrolls. */
    const onChange = (): void => {
      const sel = window.getSelection();
      if (sel === null || sel.isCollapsed) setPlace(null);
    };
    document.addEventListener('mouseup', read);
    document.addEventListener('keyup', read);
    document.addEventListener('selectionchange', onChange);
    document.addEventListener('scroll', read, true);
    window.addEventListener('resize', read);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('mouseup', read);
      document.removeEventListener('keyup', read);
      document.removeEventListener('selectionchange', onChange);
      document.removeEventListener('scroll', read, true);
      window.removeEventListener('resize', read);
    };
  }, []);

  if (place === null) return null;
  return createPortal(
    <div
      className="pd-selref"
      data-below={place.below ? 'true' : undefined}
      style={{ left: place.x, top: place.y }}
    >
      <button
        type="button"
        className="pd-selref-btn pd-focusable"
        data-testid="selection-reference"
        // The selection must outlive the press.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          useQuoteStore.getState().push(place.text);
          window.getSelection()?.removeAllRanges();
          setPlace(null);
        }}
      >
        <Glyph name="reference" size={18} />
        Reference
      </button>
    </div>,
    document.body,
  );
}
