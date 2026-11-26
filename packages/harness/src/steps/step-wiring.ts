/**
 * Named steps, wired onto a pi session (see step-labels.ts for what and why).
 *
 * Kept out of index.ts on purpose: the harness's main file only hands over what
 * it already owns (the wire bytes, the tools in turn order, the plan) and this
 * file owns the rest — the events, the queue, the session entries and the
 * status key the app reads.
 *
 *   message_end (an assistant message that made calls)
 *     → a plan item is in progress: the calls take its name, no model call;
 *     → at a step's likely edge (the turn's first calls, calls the model wrote
 *       words beside, every sixth quiet call) one short ask on the shared slot;
 *     → otherwise the calls join the current step, no model call.
 *   session_start → the steps are rebuilt from the session and republished.
 *   `/harness steps on|off` → the app's setting ("Every call" turns the asks off).
 */

import type { ExtensionAPI, ExtensionContext } from '@mariozechner/pi-coding-agent';
import type { CallModel, UtilityMessage } from '../model-call/call-model.js';
import {
  applyAssignment,
  createStepNamer,
  HARNESS_STEPS_ENTRY,
  MAX_PUBLISHED_STEPS,
  planStep,
  replaySteps,
  STEPS_STATUS_KEY,
  type StepAssignment,
  type StepGroup,
} from './step-labels.js';

export interface StepWiringDeps {
  /** The utility endpoint's caller; absent → only plan names, never an ask. */
  readonly callModel?: CallModel;
  /** The session's stored entries. */
  readonly entries: (ctx: ExtensionContext) => readonly {
    readonly type?: string;
    readonly customType?: string;
    readonly data?: unknown;
  }[];
  /**
   * What the slot holds once `message` was generated — the last request's wire
   * bytes plus the reply — or null before any request went out.
   */
  readonly resident: (message: unknown) => readonly Record<string, unknown>[] | null;
  /** The turn's tools, in the order the turn sends them. */
  readonly tools: () => readonly { name: string; description?: string; parameters?: unknown }[];
  /** The live plan (update_plan), or null. */
  readonly plan: () => readonly { readonly text: string; readonly status?: string }[] | null;
}

export interface StepWiring {
  /** The current groups (tests, status). */
  groups(): readonly StepGroup[];
  /** `/harness steps on|off`: the app's setting ("Every call" turns the asks off). */
  setAsking(on: boolean): void;
}

function toolCallIds(message: unknown): string[] {
  const m = message as { role?: unknown; content?: unknown };
  if (m.role !== 'assistant' || !Array.isArray(m.content)) return [];
  return (m.content as { type?: unknown; id?: unknown; name?: unknown }[])
    .filter((b) => b.type === 'toolCall' && typeof b.id === 'string' && typeof b.name === 'string')
    .map((b) => b.id as string);
}

/** Ask again after this many calls with no ask, in case a phase changed silently. */
const ASK_EVERY = 6;
/** An ask is a ~20-token answer on a warm prefix; past this it is not coming. */
const ASK_TIMEOUT_MS = 8_000;

/** The model wrote words beside its calls: it usually says what it is about to do. */
function narrates(message: unknown): boolean {
  const m = message as { content?: unknown };
  if (!Array.isArray(m.content)) return false;
  return (m.content as { type?: unknown; text?: unknown }[]).some(
    (b) => b.type === 'text' && typeof b.text === 'string' && b.text.trim().length >= 12,
  );
}

export function wireStepNames(pi: ExtensionAPI, deps: StepWiringDeps): StepWiring {
  const namer = deps.callModel !== undefined ? createStepNamer(deps.callModel) : undefined;
  let groups: StepGroup[] = [];
  /* On unless the app says otherwise; BOBBLE_STEP_NAMES=0 starts it off (an A/B of its cost). */
  let asking = process.env.BOBBLE_STEP_NAMES !== '0';
  let ctxRef: ExtensionContext | null = null;
  /*
   * ASK AT A STEP'S EDGES, NOT AT EVERY CALL. The slot is the agent's: an ask
   * holds it for about a second (MEASURED, Spark 4B headed: a write's next step
   * waited 1.2 s behind one), and cancelling the ask whenever the agent wanted
   * the slot left a run of quick calls unnamed until the turn ended, as one
   * step. So the ask goes out where a new step is likely to begin: the turn's
   * first calls, calls the model also wrote words beside (it narrates a new
   * phase: "Now let me render it"), and after every {@link ASK_EVERY} calls in
   * case a phase changed silently. Every other call joins the current step at
   * once, with no model call at all.
   */
  let askedThisTurn = false;
  let callsSinceAsk = 0;
  let inFlight = false;
  /** Calls made while an ask is out, in order: joined to whatever step it settles on. */
  let waiting: {
    calls: string[];
    due: boolean;
    resident: readonly Record<string, unknown>[] | null;
  } | null = null;

  const publish = (): void => {
    const ui = ctxRef?.ui as
      | { setStatus?: (key: string, value: string | undefined) => void }
      | undefined;
    ui?.setStatus?.(
      STEPS_STATUS_KEY,
      groups.length === 0 ? undefined : JSON.stringify(groups.slice(-MAX_PUBLISHED_STEPS)),
    );
  };

  const record = (a: StepAssignment): void => {
    const next = applyAssignment(groups, a);
    if (next.length === groups.length && next.at(-1) === groups.at(-1)) return;
    groups = next;
    pi.appendEntry(HARNESS_STEPS_ENTRY, a);
    publish();
  };

  const ask = async (
    calls: string[],
    resident: readonly Record<string, unknown>[] | null,
  ): Promise<void> => {
    const last = groups.at(-1);
    if (namer === undefined || resident === null) {
      if (last !== undefined) record({ calls, same: true });
      return;
    }
    inFlight = true;
    const current = last !== undefined && last.source === 'model' ? { doing: last.doing } : null;
    const answer = await namer({
      priorMessages: resident as unknown as readonly UtilityMessage[],
      tools: deps.tools(),
      current,
      timeoutMs: ASK_TIMEOUT_MS,
    });
    inFlight = false;
    if (answer === undefined || answer.same) {
      // No usable name, or the same step: the calls stay with the step they
      // followed, so the timeline never shows a hole. A first step with no
      // name has none.
      if (groups.at(-1) !== undefined) record({ calls, same: true });
    } else {
      record({ calls, same: false, doing: answer.doing, done: answer.done, source: 'model' });
    }
    const next = waiting;
    waiting = null;
    if (next === null) return;
    if (next.due) void ask(next.calls, next.resident);
    else if (groups.at(-1) !== undefined) record({ calls: next.calls, same: true });
  };

  pi.on('session_start', (_event, ctx) => {
    ctxRef = ctx;
    inFlight = false;
    waiting = null;
    askedThisTurn = false;
    callsSinceAsk = 0;
    groups = replaySteps(deps.entries(ctx));
    publish();
  });

  // A new turn (the person's message, or the harness's own follow-up): its first
  // calls are asked about.
  pi.on('agent_start', () => {
    askedThisTurn = false;
  });

  pi.on('message_end', (event, ctx) => {
    ctxRef = ctx;
    const calls = toolCallIds(event.message);
    if (calls.length === 0) return;
    const fromPlan = planStep(deps.plan());
    if (fromPlan !== null) {
      const last = groups.at(-1);
      record(
        last !== undefined && last.source === 'plan' && last.doing === fromPlan.doing
          ? { calls, same: true }
          : { calls, same: false, ...fromPlan, source: 'plan' },
      );
      return;
    }
    if (!asking || namer === undefined) return;
    const due =
      !askedThisTurn ||
      groups.length === 0 ||
      narrates(event.message) ||
      callsSinceAsk + calls.length > ASK_EVERY;
    if (due) {
      askedThisTurn = true;
      callsSinceAsk = 0;
    } else {
      callsSinceAsk += calls.length;
    }
    if (inFlight) {
      const resident = due ? deps.resident(event.message) : (waiting?.resident ?? null);
      waiting = {
        calls: [...(waiting?.calls ?? []), ...calls],
        due: due || waiting?.due === true,
        resident,
      };
      return;
    }
    if (!due) {
      record({ calls, same: true });
      return;
    }
    void ask(calls, deps.resident(event.message));
  });

  return {
    groups: () => groups,
    setAsking: (on) => {
      asking = on;
    },
  };
}
