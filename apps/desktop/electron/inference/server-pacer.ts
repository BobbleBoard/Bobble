/**
 * PAUSING THE CHAT SERVER IN SLICES — the compute half of low power for a model
 * that is already running (packages/inference thermal-pace.ts decides the
 * share; main steers it by the fans and sends it here).
 *
 * A slice is ~250 ms: the server runs for `duty` of it and is SIGSTOPped for
 * the rest. Metal finishes the command buffer it was given and the GPU rests;
 * the next one waits. Nothing about the request changes — the stream simply
 * arrives slower — and an HTTP call waits at most one rest (≤175 ms at the
 * floor), well inside every watchdog.
 *
 * The one rule that matters: a server is NEVER left stopped. Every exit from
 * pacing — a new share of 1, a park, a stop, a relaunch, the supervisor
 * leaving — sends SIGCONT first, because a stopped llama-server holds its
 * model in memory, answers nothing, and ignores SIGTERM until it is continued.
 */
import { sliceFor } from '@bobble/inference';

export interface ServerPacer {
  /** The share each slice runs (1 = never paused). Takes effect at once. */
  setDuty(duty: number): void;
  /** Continue the server and stop pacing — before a park, stop or relaunch. */
  release(): void;
  duty(): number;
}

export interface ServerPacerDeps {
  /** The server's pid right now, if one is up. */
  readonly pid: () => number | undefined;
  readonly kill?: (pid: number, signal: 'SIGSTOP' | 'SIGCONT') => void;
  readonly periodMs?: number;
  readonly setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  readonly clearTimer?: (t: ReturnType<typeof setTimeout>) => void;
}

export function createServerPacer(deps: ServerPacerDeps): ServerPacer {
  const kill = deps.kill ?? ((pid, sig) => process.kill(pid, sig));
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((t) => clearTimeout(t));
  const periodMs = deps.periodMs ?? 250;
  let duty = 1;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** The pid we stopped and have not yet continued. */
  let stoppedPid: number | null = null;

  const cont = (): void => {
    if (stoppedPid === null) return;
    try {
      kill(stoppedPid, 'SIGCONT');
    } catch {
      // Gone already — nothing left stopped.
    }
    stoppedPid = null;
  };

  const release = (): void => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    cont();
  };

  const tick = (): void => {
    timer = null;
    if (duty >= 1) return;
    const { runMs, restMs } = sliceFor(duty, periodMs);
    const pid = deps.pid();
    if (pid === undefined || restMs <= 0) {
      timer = setTimer(tick, periodMs);
      return;
    }
    try {
      kill(pid, 'SIGSTOP');
      stoppedPid = pid;
    } catch {
      timer = setTimer(tick, periodMs);
      return;
    }
    timer = setTimer(() => {
      cont();
      timer = setTimer(tick, runMs);
    }, restMs);
  };

  return {
    setDuty(next) {
      const d = Math.min(1, Math.max(0.05, next));
      if (d === duty && (timer !== null || d >= 1)) return;
      duty = d;
      release();
      if (duty < 1) timer = setTimer(tick, 0);
    },
    release() {
      duty = 1;
      release();
    },
    duty: () => duty,
  };
}
