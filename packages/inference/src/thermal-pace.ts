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
  /** The fans' minimum running speed (the SMC's `F0Mn`), when known. */
  readonly fanMin?: number;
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
  /** Readings in a row spent at the floor with the fans still on. */
  readonly floorFor?: number;
  /**
   * The fans are on for reasons that are not ours (other apps, charging, a warm
   * room): only a fan speeding up past its minimum counts as our heat now.
   */
  readonly external?: boolean;
  /**
   * The share below which this model would drop under LOW_POWER_MIN_TPS
   * ({@link speedFloor}); the governor sets it each reading. Absent: MIN_DUTY.
   */
  readonly floor?: number;
}

/** Never slower than this: a paced model still has to finish. */
export const MIN_DUTY = 0.3;

/**
 * LOW POWER'S PROMISE IN TOKENS. The user (2026-10-22): "get spark / nanbeige
 * to at least 30tps low power". A share alone cannot promise that — 30% of a
 * 53 tok/s model is 16 tok/s (MEASURED, Spark-X2.6 4B Q8_0 on the M5 Pro) —
 * so the floor is the share that keeps this many tokens a second for the model
 * that is running, and the fans are steered above it.
 */
export const LOW_POWER_MIN_TPS = 30;

/**
 * The lowest share that keeps {@link LOW_POWER_MIN_TPS} for a model running
 * `unpacedTps` when never paused; MIN_DUTY when its speed is not known yet.
 */
export function speedFloor(unpacedTps: number | null | undefined): number {
  if (unpacedTps === null || unpacedTps === undefined || !(unpacedTps > 0)) return MIN_DUTY;
  return Math.min(1, Math.max(MIN_DUTY, Math.ceil((LOW_POWER_MIN_TPS / unpacedTps) * 100) / 100));
}
/** Quiet readings before the share rises a step. */
const RAISE_AFTER = 4;
/** Quiet readings at the ceiling before the ceiling itself is tried higher. */
const CEILING_RETRY_AFTER = 40;
/** Readings to wait after a back-off: a fan takes a while to spin down. */
const COOLDOWN = 8;
/** Readings at the floor with the fans on before the heat is judged not ours (~2 min). */
const EXTERNAL_AFTER = 40;
/** How far the share may climb back while the fans run for someone else. */
const EXTERNAL_CEILING = 0.6;
/** A fan this far above its minimum is speeding up: that is heat we add. */
const RAMP_FACTOR = 1.15;

export const INITIAL_PACE: PaceState = { duty: 0.7, ceiling: 1, calm: 0, cooldown: 0 };

/** The next state after one reading. Pure; the caller owns the clock. */
export function nextPace(input: PaceState, reading: ThermalReading): PaceState {
  let state = input;
  const lo = Math.min(1, Math.max(MIN_DUTY, input.floor ?? MIN_DUTY));
  const clamp = (x: number): number => Math.min(1, Math.max(lo, Math.round(x * 100) / 100));
  // A floor that rose (a faster model was measured slower) lifts the share at once.
  if (state.duty < lo) state = { ...state, duty: lo };
  /*
   * MEASURED (the same Spark run): with the share at the floor the fans stayed
   * at their minimum for eight minutes — the Mac was charging and other apps
   * were busy — so the model ran at 30% for nothing. Two minutes at the floor
   * with the fans on means the heat is someone else's: from then on only a fan
   * speeding up past its minimum counts, and the share may climb back toward
   * EXTERNAL_CEILING. Fans going off ends it.
   */
  const fansOn = reading.fanRpm > 0;
  const ramping = reading.fanRpm > (reading.fanMin ?? 0) * RAMP_FACTOR && fansOn;
  const atFloor = state.duty <= lo + 1e-9;
  const floorFor = fansOn && atFloor ? (state.floorFor ?? 0) + 1 : 0;
  const external =
    fansOn &&
    (state.external === true || (floorFor >= EXTERNAL_AFTER && reading.fanMin !== undefined));
  if (external && reading.thermalState < 1) {
    if (ramping) {
      if (state.cooldown > 0)
        return { ...state, calm: 0, cooldown: state.cooldown - 1, floorFor, external };
      return {
        ...state,
        duty: clamp(state.duty - 0.15),
        calm: 0,
        cooldown: COOLDOWN,
        floorFor,
        external,
      };
    }
    const calm = state.calm + 1;
    const cap = Math.min(EXTERNAL_CEILING, Math.max(state.ceiling, EXTERNAL_CEILING));
    if (state.duty < cap && calm >= RAISE_AFTER) {
      return {
        ...state,
        duty: clamp(Math.min(cap, state.duty + 0.05)),
        calm: 0,
        cooldown: Math.max(0, state.cooldown - 1),
        floorFor,
        external,
      };
    }
    return { ...state, calm, cooldown: Math.max(0, state.cooldown - 1), floorFor, external };
  }
  const hot = fansOn || reading.thermalState >= 1;
  if (hot) {
    // Serious is not a fan question any more: the floor, at once.
    if (reading.thermalState >= 2) {
      // Serious heat is the machine's to win, below the speed floor too.
      return {
        duty: MIN_DUTY,
        ceiling: clamp(Math.min(state.ceiling, state.duty) - 0.1),
        calm: 0,
        cooldown: COOLDOWN,
        floorFor,
        external: false,
      };
    }
    if (state.cooldown > 0) return { ...state, calm: 0, cooldown: state.cooldown - 1, floorFor };
    const ceiling = clamp(Math.min(state.ceiling, state.duty) - 0.05);
    return {
      duty: clamp(Math.min(state.duty, ceiling) - 0.2),
      ceiling,
      calm: 0,
      cooldown: COOLDOWN,
      floorFor,
    };
  }
  const calm = state.calm + 1;
  const cooldown = Math.max(0, state.cooldown - 1);
  // Fans off: whatever was external is over.
  state = { ...state, floorFor: 0, external: false };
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
