/**
 * A REFERRED-TO PASSAGE AS A CARD (D21). In the composer's attachment row beside the
 * files, the same height as the paste card: the Reference mark, then the passage in
 * grey under a quote rule. Clicking it opens the passage above the input to reply to
 * it (QuoteReply); the corner X takes it off. In a sent message it is the same card,
 * read-only, the whole passage in its tooltip.
 */
import { Glyph, IconClose } from '@bobble/ui';
import type { JSX } from 'react';

export function QuoteCard({
  text,
  onOpen,
  onRemove,
}: {
  text: string;
  onOpen?: () => void;
  onRemove?: () => void;
}): JSX.Element {
  const body = (
    <>
      <span className="pd-qcard-head">
        <Glyph name="reference" size={13} />
        Reference
      </span>
      <span className="pd-qcard-text">{text}</span>
    </>
  );
  return (
    <div className="pd-qcard" data-testid="quote-chip" title={text}>
      {onOpen !== undefined ? (
        <button
          type="button"
          className="pd-qcard-face pd-focusable"
          aria-label="Reply to this passage"
          onClick={onOpen}
        >
          {body}
        </button>
      ) : (
        <div className="pd-qcard-face">{body}</div>
      )}
      {onRemove !== undefined ? (
        <button
          type="button"
          className="pd-acard-remove pd-focusable"
          aria-label="Remove the reference"
          onClick={onRemove}
        >
          <IconClose size={11} />
        </button>
      ) : null}
    </div>
  );
}

/**
 * THE PASSAGE OPENED TO REPLY TO IT, above the input inside the composer: the quote
 * under its rule, a line or three, and an X that folds it back to its card. The
 * input below says "Reply to this passage".
 */
export function QuoteReply({ text, onClose }: { text: string; onClose: () => void }): JSX.Element {
  return (
    <div className="pd-quote-reply" data-testid="quote-reply">
      <blockquote className="pd-quote-reply-text">{text}</blockquote>
      <button
        type="button"
        className="pd-quote-reply-close pd-focusable"
        aria-label="Fold the passage back"
        onClick={onClose}
      >
        <IconClose size={12} />
      </button>
    </div>
  );
}
