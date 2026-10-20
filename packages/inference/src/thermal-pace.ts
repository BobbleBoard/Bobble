/**
 * LOW POWER KEEPS THE FANS OFF (the user, 2026-10-20: "fans shouldn't be
 * spinning it's low power mode").
 *
 * Low power used to change only what a server was LAUNCHED with — background
 * scheduling tiers, one slot — and nothing about how hard a running model
 * works. MEASURED on the 24 GB M5 Pro: Spark-X2.6 4B writing a Wordle clone
 * held the GPU busy and the fans came on (0 → 2,320 rpm) about 90 s in, with
 * the OS's thermal state still "nominal". Apple Silicon has no clock knob, so
 * the one lever is time: the server is paused in short slices (pacer in the
 * inference supervisor), and this decides how large a share of each slice it
 * may run.
 *
 * Steered by the fans themselves, because they are the thing the person hears
 * and the earliest signal there is: a fan coming on lowers the share hard and
 * remembers the share that did it as a ceiling; calm readings creep it back up
 * to just under that ceiling. So it converges on the most speed this Mac, in
 * this room, gives without its fans — rather than a fixed guess that is either
 * loud or slower than it needs to be.
 */

/** One reading of the machine. */
export interface ThermalReading {
  /** The fastest fan's speed; 0 when the fans are off. */
  readonly fanRpm: number;
  /** ProcessInfo.thermalState: 0 nominal, 1 fair, 2 serious, 3 critical. */
  readonly thermalState: number;
}

export interface PaceState {
  /** Share of each slice the server runs, MIN_DUTY..1. 1 = never paused. */
  readonly duty: number;
  /** The highest share known to stay quiet; learned from the fans. */
  readonly ceiling: number;
  /** Quiet readings in a row. */
  readonly calm: number;
  /** Readings left before another back-off may happen (fans spin down slowly). */
  readonly cooldown: number;
}

/** Never slower than this: a paced model still has to finish. */
export const MIN_DUTY = 0.3;
/** Quiet readings before the share rises a step. */
const RAISE_AFTER = 4;
/** Quiet readings at the ceiling before the ceiling itself is tried higher. */
const CEILING_RETRY_AFTER = 40;
/** Readings to wait after a back-off: a fan takes a while to spin down. */
const COOLDOWN = 8;

export const INITIAL_PACE: PaceState = { duty: 0.7, ceiling: 1, calm: 0, cooldown: 0 };

const clamp = (x: number): number => Math.min(1, Math.max(MIN_DUTY, Math.round(x * 100) / 100));

/** The next state after one reading. Pure; the caller owns the clock. */
export function nextPace(state: PaceState, reading: ThermalReading): PaceState {
  const hot = reading.fanRpm > 0 || reading.thermalState >= 1;
  if (hot) {
    // Serious is not a fan question any more: the floor, at once.
    if (reading.thermalState >= 2) {
      return {
        duty: MIN_DUTY,
        ceiling: clamp(Math.min(state.ceiling, state.duty) - 0.1),
        calm: 0,
        cooldown: COOLDOWN,
      };
    }
    if (state.cooldown > 0) return { ...state, calm: 0, cooldown: state.cooldown - 1 };
    const ceiling = clamp(Math.min(state.ceiling, state.duty) - 0.05);
    return {
      duty: clamp(Math.min(state.duty, ceiling) - 0.2),
      ceiling,
      calm: 0,
      cooldown: COOLDOWN,
    };
  }
  const calm = state.calm + 1;
  const cooldown = Math.max(0, state.cooldown - 1);
  if (state.duty < state.ceiling && calm >= RAISE_AFTER) {
    return {
      duty: clamp(Math.min(state.ceiling, state.duty + 0.05)),
      ceiling: state.ceiling,
      calm: 0,
      cooldown,
    };
  }
  if (state.duty >= state.ceiling && state.ceiling < 1 && calm >= CEILING_RETRY_AFTER) {
    const ceiling = clamp(state.ceiling + 0.05);
    return { duty: ceiling, ceiling, calm: 0, cooldown };
  }
  return { ...state, calm, cooldown };
}

/** How long the server runs and rests in one slice of `periodMs`. */
export function sliceFor(duty: number, periodMs = 250): { runMs: number; restMs: number } {
  const d = Math.min(1, Math.max(0, duty));
  const runMs = Math.round(periodMs * d);
  return { runMs, restMs: periodMs - runMs };
}
