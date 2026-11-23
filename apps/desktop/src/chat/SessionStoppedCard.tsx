/**
 * "SESSION STOPPED" — THE RESUME CARD ABOVE THE COMPOSER.
 *
 * The user (2026-11-22): "if I leave in the middle of a session then it should pause
 * and there should be a 'resume' button prominently at the bottom, some sort of card
 * like anthropic has here for limit reset but of course it can just say 'Session
 * Stopped'. Auto resume on interruptions."
 *
 * It stands in the composer slot the ask card uses (it steps aside for an ask), says
 * why the turn stopped in words, and has one primary button. Auto-resume is its
 * switch: on, an interruption the person did not make carries on by itself after a
 * short countdown the card shows (Cancel stops it); a pause the person made always
 * waits for them.
 */
import { Button, Checkbox, IconButton, IconClose, IconPlaySolid } from '@bobble/ui';
import { type JSX, useEffect, useId, useState } from 'react';
import { cancelAutoResume, resumePausedChat } from '../state/pi-connect';
import { usePiStore } from '../state/pi-slice';
import { useSettingsStore } from '../state/settings-store';
import { useViewedAsk } from './AskCard';

/** Seconds left on a countdown, ticking while one is armed. */
function useSecondsLeft(at: number | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (at === undefined) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [at]);
  if (at === undefined) return null;
  return Math.max(0, Math.ceil((at - now) / 1000));
}

export function SessionStoppedCard(): JSX.Element | null {
  const paused = usePiStore((s) => s.pausedChat);
  const busy = usePiStore((s) => s.agent.isStreaming || s.promptInFlight || s.resuming);
  const autoResume = useSettingsStore((s) => s.settings.autoResume !== false);
  const update = useSettingsStore((s) => s.update);
  const asking = useViewedAsk() !== null;
  const secondsLeft = useSecondsLeft(paused?.autoAt);
  const titleId = useId();
  const switchId = useId();

  /* `pausedChat` is the chat on screen's own (a switch swaps it with the chat), so it is
     not matched against the session path again: pi reports that path in its own format
     after a switch, and a mismatch there hid the card. */
  if (paused === null || busy || asking) return null;

  const stopped = paused.reason === 'interrupted';
  const counting = secondsLeft !== null;
  const why = counting
    ? `${paused.why ?? 'The model was interrupted.'} Resuming in ${secondsLeft}s.`
    : (paused.why ?? 'Resume picks it up where it stopped.');
  const dismiss = (): void => {
    cancelAutoResume();
    usePiStore.setState({ pausedChat: null });
  };

  return (
    <div className="pd-ask-slot mx-auto w-full max-w-[700px]">
      <section
        className="pd-ask-card pd-stopped-card"
        aria-labelledby={titleId}
        data-testid="session-stopped"
        data-reason={paused.reason}
        data-counting={counting ? 'true' : undefined}
      >
        <div className="pd-stopped-row">
          <div className="pd-stopped-text">
            <h2 id={titleId} className="pd-ask-card-title">
              {stopped ? 'Session stopped' : 'Paused'}
            </h2>
            <p className="pd-ask-card-reason" data-testid="session-stopped-why">
              {why}
            </p>
          </div>
          <div className="pd-stopped-actions">
            {counting ? (
              <Button
                variant="ghost"
                onClick={() => cancelAutoResume()}
                data-testid="auto-resume-cancel"
              >
                Cancel
              </Button>
            ) : null}
            <Button
              variant="primary"
              onClick={() => void resumePausedChat()}
              data-testid="composer-resume"
              autoFocus={false}
            >
              <IconPlaySolid size={14} />
              Resume
            </Button>
            <IconButton
              aria-label="Dismiss — don't resume"
              className="pd-stopped-dismiss"
              onClick={dismiss}
              data-testid="composer-discard"
            >
              <IconClose size={14} />
            </IconButton>
          </div>
        </div>
        {stopped ? (
          <label className="pd-stopped-auto" htmlFor={switchId}>
            <Checkbox
              id={switchId}
              checked={autoResume}
              onCheckedChange={(v) => {
                const on = v === true;
                void update({ autoResume: on });
                if (!on) cancelAutoResume();
              }}
              data-testid="auto-resume-toggle"
            />
            <span>Resume by itself after an interruption</span>
          </label>
        ) : null}
      </section>
    </div>
  );
}
