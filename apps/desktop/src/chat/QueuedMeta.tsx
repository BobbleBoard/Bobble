/**
 * THE LINE UNDER A QUEUED MESSAGE: "Queued · 12s", Interrupt, and ✕.
 *
 * The user (2026-11-29): the working ring "appears in tandem with a reply
 * instead of showing below queued messages Queued, for the time and a Interrupt
 * and X button to retract it." A message sent while a reply is coming waits
 * below the reply (running-chats.ts queueReasonForSend); this is how it says so
 * and the two things to do about it:
 *
 *   Interrupt — stop the reply that is coming and send this now;
 *   ✕ — take it back: off the queue, its words back in the composer.
 *
 * The time is how long it has waited, so a long wait reads as one.
 */
import { Button, IconButton, IconClose } from '@bobble/ui';
import { useEffect, useState } from 'react';
import { interruptWithQueued, retractQueued } from '../state/pi-connect';
import { useQueueExplainer } from '../state/running-chats';
import type { QueueReason } from '../state/send-feasibility';

/**
 * WHY IT WAITS, when that is not plain to see. A reply coming in this chat is
 * on the screen above it, so that case says nothing more; a model still loading,
 * a switch after this reply, or a model that will not fit is not, and is said
 * here — on the message — instead of a "Why isn't my message sending?" line under
 * the composer (the user, 2026-11-29: it "makes no sense when there's just one
 * thing … a very confusing screen for any user"). Pure.
 */
export function queuedReasonWords(reason: QueueReason | undefined): string | null {
  if (reason === undefined) return null;
  if (reason.kind === 'model-loading') return 'the model is loading';
  if (reason.kind === 'busy-switch-model') {
    return reason.targetModelName !== undefined
      ? `switches to ${reason.targetModelName} after this reply`
      : 'the model switches after this reply';
  }
  if (reason.kind === 'insufficient-ram') return 'the model does not fit in memory now';
  return null;
}

function waited(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = `${String(s % 60).padStart(2, '0')}s`;
  // Past an hour, hours (the user, 2026-11-29: "hours please").
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m ${ss}` : `${m}m ${ss}`;
}

export function QueuedMeta({
  index,
  queuedAt,
  reason,
}: {
  index: number;
  queuedAt?: number;
  reason?: QueueReason;
}) {
  const why = queuedReasonWords(reason);
  const openExplainer = useQueueExplainer((st) => st.setOpen);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="pd-queued-meta" data-testid="queued-meta">
      <span className="pd-queued-label">
        Queued{why === null ? '' : ` · ${why}`}
        {queuedAt === undefined ? '' : ` · ${waited(now - queuedAt)}`}
      </span>
      {reason?.kind === 'insufficient-ram' || reason?.kind === 'busy-switch-model' ? (
        /* The cases with more to them than a few words: which model replaces which,
           or what fits and what to do (WhyQueuedModal). */
        <Button
          size="sm"
          variant="ghost"
          className="pd-queued-interrupt"
          onClick={() => openExplainer(true)}
          data-testid="queued-why"
        >
          Why?
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        className="pd-queued-interrupt"
        onClick={() => void interruptWithQueued(index)}
        data-testid="queued-interrupt"
      >
        Interrupt
      </Button>
      <IconButton
        aria-label="Take back this message"
        title="Take back this message"
        className="pd-queued-retract"
        onClick={() => retractQueued(index)}
        data-testid="queued-retract"
      >
        <IconClose size={13} />
      </IconButton>
    </div>
  );
}
