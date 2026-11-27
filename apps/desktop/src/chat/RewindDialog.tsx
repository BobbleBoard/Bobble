/**
 * "REWIND TO BEFORE THIS MESSAGE?" (the user, 2026-11-26: rewind "requires a confirm
 * from a popup"). Says what goes — the message, its reply, and every later turn,
 * from the chat and from what the model remembers — that the message comes back
 * into the box, and that it cannot be undone. No "don't ask again": the user asked
 * for the question every time.
 *
 * The dialog stays up while the rewind runs (pi stops a running reply and forks),
 * so a rewind that could not happen says why here, in words, and nothing changed.
 */
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from '@bobble/ui';

export interface RewindAsk {
  /** The message the chat goes back to before. */
  readonly userId: string;
  /** What it said, for the quote in the dialog. */
  readonly preview: string;
  /** Messages the user sent after it, which go too (with their replies). */
  readonly later: number;
  /** A reply is still being written; it stops. */
  readonly busy: boolean;
}

export function rewindSentence(ask: Pick<RewindAsk, 'later' | 'busy'>): string {
  const what =
    ask.later === 0
      ? 'This message and its reply'
      : `This message, its reply and the ${ask.later === 1 ? 'message' : `${ask.later} messages`} you sent after it`;
  const stops = ask.busy ? ' The reply being written now stops.' : '';
  return `${what} are removed from the chat and from what the model remembers. The message goes back into the box so you can change it and send it again.${stops} This can’t be undone.`;
}

export function RewindDialog({
  ask,
  working,
  problem,
  onCancel,
  onConfirm,
}: {
  ask: RewindAsk | null;
  working: boolean;
  problem: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={ask !== null}
      onOpenChange={(o) => {
        if (!o && !working) onCancel();
      }}
    >
      <DialogContent data-testid="rewind-dialog" className="max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Rewind to before this message?</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {ask !== null && ask.preview.trim() !== '' ? (
            <blockquote className="pd-rewind-quote" data-testid="rewind-quote">
              {ask.preview}
            </blockquote>
          ) : null}
          <p className="text-body text-text-secondary" data-testid="rewind-sentence">
            {ask === null ? '' : rewindSentence(ask)}
          </p>
          {problem !== null ? (
            <p className="mt-2 text-body text-text-primary" data-testid="rewind-problem">
              {problem}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <button
            type="button"
            className="pd-btn-ghost pd-focusable"
            disabled={working}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="pd-btn-danger pd-focusable inline-flex items-center gap-2"
            data-testid="rewind-confirm"
            disabled={working}
            onClick={onConfirm}
          >
            {working ? <Spinner size={12} /> : null}
            {working ? 'Rewinding…' : 'Rewind'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
