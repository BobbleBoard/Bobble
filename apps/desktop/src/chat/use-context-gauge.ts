/**
 * How full the model's context is, for every surface that shows it — the
 * composer's ring and the overview panel's Context card read the same hook,
 * so the two can never disagree about the number.
 *
 * Prefers pi's OWN per-turn accounting (`HarnessStatus.contextPercent`, from
 * `ctx.getContextUsage()`), which updates on every provider, and falls back to
 * the launched-window token math only when the harness has not reported a
 * percent yet. During a corp run the RUN's real usage fills it instead.
 */
import { useRef } from 'react';
import { useCorpStore } from '../state/corp-store';
import { useLlmStore } from '../state/llm-store';
import { usePiStore } from '../state/pi-slice';
import {
  type ContextGaugeView,
  resolveContextGauge,
  stickyContextGauge,
} from './composer-bar-logic';
import { useHarnessStatus } from './harness-status';

export interface ContextGaugeReading {
  /** Null until anything is known about the fill. */
  readonly gauge: ContextGaugeView | null;
  /** The launched model's window in tokens, 0 when no local server is up. */
  readonly contextWindow: number;
}

export function useContextGauge(): ContextGaugeReading {
  const messages = usePiStore((s) => s.messages);
  const contextWindow = useLlmStore((s) => s.status.model?.contextWindow ?? 0);
  const harnessPercent = useHarnessStatus()?.contextPercent;
  const corpTaskId = useCorpStore((s) => s.taskId);
  const corpPercent = useCorpStore((s) => s.contextPercent);
  const contextPercent = corpTaskId !== null && corpPercent !== null ? corpPercent : harnessPercent;
  const fresh = resolveContextGauge({ contextPercent, messages, contextWindow });

  // Hold the last non-null value across a momentary null so the reading does
  // not flicker to empty — a model swap zeroes the launched window for a frame,
  // and the harness status can be briefly cleared between turns. Reset when the
  // THREAD identity changes (keyed on the first message id — empty on a brand
  // new chat) so a fresh conversation starts empty instead of inheriting the
  // previous thread's fill.
  const threadKey = messages.length === 0 ? '' : (messages[0]?.id ?? '');
  const stickyRef = useRef<{ key: string; gauge: ContextGaugeView | null }>({
    key: threadKey,
    gauge: null,
  });
  if (stickyRef.current.key !== threadKey) stickyRef.current = { key: threadKey, gauge: null };
  const gauge = stickyContextGauge(fresh, stickyRef.current.gauge);
  stickyRef.current.gauge = gauge;
  return { gauge, contextWindow };
}
