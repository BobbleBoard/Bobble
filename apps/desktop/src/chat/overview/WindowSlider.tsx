/**
 * THE WINDOW, AS LARGE AS THIS MAC ALLOWS (the user, 2026-10-20: "in the
 * context session rail, you can have a context override slider that allows
 * putting it up as high as possible").
 *
 * The rungs are the window sizing's own (packages/inference context-cap.ts
 * CONTEXT_LADDER) up to what fits this model on this machine — read from the
 * model file's real per-token cost (kv-cost.ts), so for a sliding-window model
 * like Spark-X2.6 that reaches ~256k where a dense model stops near 32k. The
 * automatic choice is marked; moving off it is the user's override, kept per
 * model. Applied on release, because a new window means a reload: the model's
 * memory of the conversation is rebuilt and the next turn reads it once more.
 */
import { Slider } from '@bobble/ui';
import { useEffect, useState } from 'react';
import { useLlmStore } from '../../state/llm-store';
import { usePiStore } from '../../state/pi-slice';
import { useSettingsStore } from '../../state/settings-store';
import { formatTokens } from './context-breakdown';

/** context-cap.ts CONTEXT_LADDER, ascending (kept here: the renderer cannot import the node package). */
const RUNGS = [
  8_192, 12_288, 16_384, 24_576, 32_768, 49_152, 65_536, 98_304, 131_072, 196_608, 262_144, 393_216,
  524_288, 786_432, 1_048_576,
];

/**
 * A window as people say it: the rungs are powers of two, so 131,072 is "128k",
 * not formatTokens' decimal "131.1k". A window off the ladder (an override
 * clamped to fit) keeps the token count's own form.
 */
export function formatWindow(n: number): string {
  if (n >= 1_048_576 && n % 1_048_576 === 0) return `${n / 1_048_576}M`;
  if (n % 1024 === 0) return `${n / 1024}k`;
  return formatTokens(n);
}

/** The rungs from the floor to `max`, with `extra` (the current window) placed in order. */
export function windowRungs(max: number, extra: number[] = []): number[] {
  const set = new Set(RUNGS.filter((r) => r <= max));
  for (const e of extra) if (e > 0 && e <= max) set.add(e);
  return [...set].sort((a, b) => a - b);
}

export function WindowSlider() {
  const model = useLlmStore((s) => s.status.model);
  const busy = usePiStore((s) => s.agent.isStreaming || s.promptInFlight);
  const update = useSettingsStore((s) => s.update);
  const max = model?.contextMax ?? 0;
  const auto = model?.contextAuto ?? 0;
  const current = model?.contextWindow ?? 0;
  const rungs = windowRungs(max, [auto, current]);
  const [index, setIndex] = useState(() => Math.max(0, rungs.indexOf(current)));
  // Follow the server: a reload lands on the window it actually got.
  const rungKey = rungs.join(',');
  useEffect(() => {
    const i = rungKey.split(',').map(Number).indexOf(current);
    if (i >= 0) setIndex(i);
  }, [current, rungKey]);

  if (model === null || max <= 0 || rungs.length < 2) return null;
  const chosen = rungs[index] ?? current;
  const overridden = model.contextOverride !== undefined;
  // The automatic rung's notch sits under the thumb's centre at that step (a
  // native range's thumb travels the track inset by its 8px radius).
  const autoIndex = rungs.indexOf(auto);
  const autoFrac = autoIndex >= 0 ? autoIndex / (rungs.length - 1) : -1;
  const apply = (value: number): void => {
    if (value === current) return;
    // Back on the automatic rung clears the override rather than pinning it.
    void update({ contextOverrides: { [model.id]: value === auto ? 0 : value } });
  };

  return (
    <div className="pd-ctx-window" data-testid="overview-context-window">
      <div className="pd-ctx-window-head">
        <span className="pd-ctx-window-label">Window</span>
        <span className="pd-ctx-window-value" data-testid="overview-context-window-value">
          {formatWindow(chosen)}
          {chosen === auto ? ' · automatic' : ''}
        </span>
      </div>
      <div className="pd-ctx-window-track">
        <Slider
          aria-label="Context window"
          aria-valuetext={formatWindow(chosen)}
          min={0}
          max={rungs.length - 1}
          step={1}
          value={index}
          disabled={busy}
          onValueChange={setIndex}
          onPointerUp={() => apply(rungs[index] ?? current)}
          onKeyUp={() => apply(rungs[index] ?? current)}
          data-testid="overview-context-window-slider"
        />
        {autoFrac >= 0 ? (
          <span
            className="pd-ctx-window-auto"
            style={{ left: `calc(8px + (100% - 16px) * ${autoFrac})` }}
            title={`Automatic: ${formatWindow(auto)}`}
            aria-hidden="true"
            data-testid="overview-context-window-auto"
          />
        ) : null}
      </div>
      <p className="pd-overview-note">
        {busy
          ? 'Changes once this reply finishes.'
          : `Fits up to ${formatWindow(max)} here. Changing it reloads the model; the conversation is read once more.`}
        {overridden && !busy ? (
          <>
            {' '}
            <button
              type="button"
              className="pd-ctx-window-reset"
              onClick={() => void update({ contextOverrides: { [model.id]: 0 } })}
            >
              Back to automatic ({formatWindow(auto)})
            </button>
          </>
        ) : null}
      </p>
    </div>
  );
}
