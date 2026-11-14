/**
 * Effort slider → reliability knobs.
 *
 * The Claude-style effort slider (low / medium / high / max) maps to concrete
 * reliability settings the rest of the harness reads. This is exposed as a
 * typed config so other workstreams (provider repair ladder, gen-refine loops,
 * review passes) consume the same shape. The observable v0.1 knob is the repair
 * ladder's `repairAttempts` / `abortThreshold` (wired into rung 5).
 */

export type EffortLevel = 'low' | 'medium' | 'high' | 'max';

export const EFFORT_LEVELS: readonly EffortLevel[] = ['low', 'medium', 'high', 'max'];

export function isEffortLevel(v: string): v is EffortLevel {
  return (EFFORT_LEVELS as readonly string[]).includes(v);
}

export interface EffortKnobs {
  readonly level: EffortLevel;
  /**
   * Extra repair/fixer attempts before giving up on a malformed tool call.
   * Feeds the repair ladder; higher effort tolerates more retries.
   */
  readonly repairAttempts: number;
  /**
   * Unrepairable-failure count at which rung 5 aborts. Higher effort persists
   * longer before terminating. (Observable knob wired into the repair rungs.)
   */
  readonly abortThreshold: number;
  /**
   * Extra self-review passes after producing an answer/edit.
   *
   * ZERO AT EVERY LEVEL (the user): "we don't by default want any reviews/adversarial
   * or anything, especially if the user is just saying hi or asking for some file
   * operation." A forced critique after every turn is a whole extra model call on
   * the one slot for a turn that may have nothing reviewable in it, and at the
   * default effort it fired on literally every message — including "hi".
   *
   * Help is now something the model ASKS FOR: it escalates when it judges it
   * needs to (the corp channel, a specialist), rather than having a reviewer
   * imposed on work that did not need one. The knob and the machinery stay, so a
   * caller can still ask for passes deliberately.
   */
  readonly reviewPasses: number;
  /** Whether to run adversarial checks (e.g. try to break the produced output).
   * Off everywhere, for the same reason as {@link reviewPasses}. */
  readonly adversarialChecks: boolean;
  /*
   * There is NO `maxTurnSteps` here any more. The user: "remove the tool call cap."
   * It was the one knob that ended a turn purely for being long, and a long turn
   * is not a broken one — the loop detector's repeat guard and its wall clock
   * are what tell a stuck turn from a big one.
   */
  /**
   * Unproductive-wandering STEER threshold: consecutive read-only/exploration
   * tool calls (read/ls/grep/tool_search/update_plan …) with NO concrete action
   * in between, after which the loop detector injects ONE "you've explored
   * enough — take the action now" nudge. Scales with effort so a "max" run may
   * gather more context before being nudged than a "low" one. See loop-detector.
   */
  readonly wanderSteerAfter: number;
  /**
   * Unproductive-wandering ABORT threshold: consecutive exploration calls with
   * no concrete action after which the detector aborts the turn (the model kept
   * reading/searching past the nudge without ever acting). Must be > the steer
   * threshold and, like it, scales with effort.
   */
  readonly wanderAbortAfter: number;
  /**
   * Whether the effort-gated REAL verify runs: after the model signals it is done
   * on a coding/file-ops turn, run the project's own checks (test/typecheck/lint)
   * in the working dir and feed failures back as a fix steer. On at high/max.
   */
  readonly realVerify: boolean;
  /**
   * Bound on how many times the REAL verify may feed a failing check back to the
   * model for a fix within one user turn (so it can't loop forever). 0 disables.
   */
  readonly verifyFixAttempts: number;
  /**
   * VLM image-refine iterations for high-quality gen mode. RESERVED: defined and
   * covered by the monotonic effort test, but not yet consumed anywhere — the gen
   * pillars (image/video/3D) land on the `modalities` branch and will read this
   * knob to bound their refine loop. Left in the table so the effort contract is
   * stable for that wave; remove the "reserved" note once a gen path consumes it.
   */
  readonly imageRefinePasses: number;
}

const KNOBS: Record<EffortLevel, EffortKnobs> = {
  low: {
    level: 'low',
    repairAttempts: 1,
    abortThreshold: 2,
    reviewPasses: 0,
    adversarialChecks: false,
    wanderSteerAfter: 5,
    wanderAbortAfter: 8,
    realVerify: false,
    verifyFixAttempts: 0,
    imageRefinePasses: 1,
  },
  medium: {
    level: 'medium',
    repairAttempts: 2,
    abortThreshold: 3,
    reviewPasses: 0,
    adversarialChecks: false,
    wanderSteerAfter: 6,
    wanderAbortAfter: 10,
    realVerify: false,
    verifyFixAttempts: 0,
    imageRefinePasses: 2,
  },
  high: {
    level: 'high',
    repairAttempts: 3,
    abortThreshold: 4,
    reviewPasses: 0,
    adversarialChecks: false,
    wanderSteerAfter: 8,
    wanderAbortAfter: 14,
    realVerify: true,
    verifyFixAttempts: 1,
    imageRefinePasses: 3,
  },
  max: {
    level: 'max',
    repairAttempts: 5,
    abortThreshold: 6,
    reviewPasses: 0,
    adversarialChecks: false,
    wanderSteerAfter: 10,
    wanderAbortAfter: 18,
    realVerify: true,
    verifyFixAttempts: 2,
    imageRefinePasses: 4,
  },
};

/** The full knob table (readonly). */
export const EFFORT_KNOBS: Readonly<Record<EffortLevel, EffortKnobs>> = KNOBS;

/** Resolve the reliability knobs for an effort level. */
export function effortKnobs(level: EffortLevel): EffortKnobs {
  return KNOBS[level];
}

/**
 * THE MODEL'S OWN EFFORT, SET BY THE SLIDER. The user (2026-11-07): "if models have native
 * effort level settings they can be reflected by the effort slider rather than anything
 * custom", and on Qwen3.8 27B's `reasoning_effort`: "ensure this reasoning effort (because
 * it's native in this case) is mapped to our slider as well so the user can set it". The
 * app tells the harness the running model's setting (`/harness native-effort`, from the
 * catalog); every request then carries the value for the current level in its template
 * kwargs, which llama.cpp and Kapitsa both read per request.
 */
export interface NativeEffort {
  /** The chat-template variable, e.g. `reasoning_effort`. */
  readonly param: string;
  /** The model's own value at each slider level. */
  readonly levels: Readonly<Record<EffortLevel, string>>;
}

/** A `/harness native-effort` argument: JSON, or `off`. Null when it is neither. */
export function parseNativeEffort(raw: string): NativeEffort | 'off' | null {
  const t = raw.trim();
  if (t === 'off' || t === '') return 'off';
  try {
    const v = JSON.parse(t) as { param?: unknown; levels?: Record<string, unknown> };
    if (typeof v.param !== 'string' || v.param === '' || typeof v.levels !== 'object') return null;
    const levels = {} as Record<EffortLevel, string>;
    for (const l of EFFORT_LEVELS) {
      const x = v.levels?.[l];
      if (typeof x !== 'string' || x === '') return null;
      levels[l] = x;
    }
    return { param: v.param, levels };
  } catch {
    return null;
  }
}

/** The request body with the model's own effort for `level` in its template kwargs. */
export function withNativeEffort(
  body: Record<string, unknown>,
  native: NativeEffort | null,
  level: EffortLevel,
): Record<string, unknown> {
  if (native === null) return body;
  const kwargs =
    body.chat_template_kwargs !== null && typeof body.chat_template_kwargs === 'object'
      ? (body.chat_template_kwargs as Record<string, unknown>)
      : {};
  // A caller that set it itself (a titler, the bench) is left alone.
  if (kwargs[native.param] !== undefined) return body;
  return { ...body, chat_template_kwargs: { ...kwargs, [native.param]: native.levels[level] } };
}
