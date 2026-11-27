/**
 * "RUN IN BACKGROUND" — the button under a command that is taking a while.
 *
 * The user (2026-11-27): "when commands hang or timeout now, make it into a
 * background command, add a dedicated button and let the model keep going".
 * The harness moves a command to the background by itself when it is certain
 * (its clock ran out, it is a server, it is waiting at a prompt); this is the
 * person's way to do it sooner. Pressing it sends `/harness job background
 * <call>`, which pi runs at once even mid-turn: the call returns with the job's
 * number, the model carries on, and the command keeps running in the Background
 * tasks panel.
 *
 * It shows after a few seconds, not at once: nearly every command finishes
 * before then, and a button that flashes under each one is noise.
 */
import { IconListBullet } from '@bobble/ui';
import { useEffect, useState } from 'react';

/** How long a command runs before the button appears. */
export const RUN_IN_BACKGROUND_AFTER_MS = 3000;

export { backgroundCallCommand, backgroundedJob } from './background-job';

export function RunInBackground({
  callId,
  onBackground,
}: {
  callId: string;
  onBackground: (callId: string) => void;
}) {
  const [shown, setShown] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShown(true), RUN_IN_BACKGROUND_AFTER_MS);
    return () => clearTimeout(t);
  }, []);
  if (!shown) return null;
  return (
    <button
      type="button"
      className="pd-run-in-bg"
      disabled={sent}
      onClick={() => {
        setSent(true);
        onBackground(callId);
      }}
      title="Keep it running in the Background tasks panel and let the model carry on"
      data-testid={`run-in-background-${callId}`}
    >
      <IconListBullet size={13} />
      {sent ? 'Moving to the background…' : 'Run in background'}
    </button>
  );
}
