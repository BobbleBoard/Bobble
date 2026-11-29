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

function waited(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
}

export function QueuedMeta({ index, queuedAt }: { index: number; queuedAt?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="pd-queued-meta" data-testid="queued-meta">
      <span className="pd-queued-label">
        Queued{queuedAt === undefined ? '' : ` · ${waited(now - queuedAt)}`}
      </span>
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
