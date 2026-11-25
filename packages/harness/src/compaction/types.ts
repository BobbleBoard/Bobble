/**
 * THE SHAPES COMPACTION WORKS IN — the policy, the plan a compaction produces, the
 * checkpoint it leaves behind, and the state a conversation carries between them.
 *
 * Everything here is data: no pi runtime, no model, no I/O. The planner reads a
 * message list and returns a plan; the apply step turns a plan into a new message
 * list; the summariser call is injected by whoever wires this in. That is what lets
 * every rule below be tested without a server (see README.md for the design).
 */
import type { Message } from '@mariozechner/pi-ai';

/**
 * When compaction fires, how far down it goes, and what it may never touch.
 *
 * The two water marks are the whole point. A sliding window (trim a little at the
 * limit, every turn) rewrites the prompt near its start on every request, and a
 * local engine then re-reads everything after the change — MEASURED on this
 * project: 548 of a run's 722 s of prefill were such re-reads. With a high-water
 * trigger and a low-water target the prompt changes once, in one step, and is
 * append-only again until the next crossing of the high-water mark.
 */
export interface CompactionPolicy {
  /** The model's context window, in tokens. */
  readonly window: number;
  /** Fraction of the window at which compaction fires (the high-water mark). */
  readonly highWater: number;
  /** Fraction of the window a compaction brings the prompt down to (the low-water mark). */
  readonly lowWater: number;
  /**
   * The fewest recent steps (an assistant message and the results that answer it) kept
   * word for word, whatever they cost: the floor under the verbatim tail. At least 1,
   * the step in hand.
   */
  readonly keepRecentSteps: number;
  /**
   * THE VERBATIM TAIL'S CAP, in tokens. A compaction keeps word for word as much of the
   * end of the conversation as fits under the low-water mark, up to this cap, cut at the
   * nearest turn end (plan.ts `verbatimTail`). The user (2026-11-25): "the last <as much
   * as possible up to some reasonable cap> is kept verbatim, that helps keep things clean
   * a lot". 0 keeps only the `keepRecentSteps` floor.
   */
  readonly tailTokens: number;
  /** Pictures the verbatim tail keeps, newest first; an older one in it becomes a one-line note. */
  readonly tailPictures: number;
  /**
   * A compaction that frees less than this fraction of the window is not worth breaking
   * the cache for (the same rule as Anthropic's `clear_at_least`, and the chat's
   * compaction gate, which holds a plan that frees under a tenth of the window).
   */
  readonly minFreeFraction: number;
  /** Tools whose results are never masked: what they hold cannot be fetched again. */
  readonly pinnedTools: readonly string[];
  /** Whether stage 2 (the model's summary) may run; false means masking only. */
  readonly allowSummary: boolean;
  /** Output budget for the summariser call, and about what its checkpoint costs back in the prompt. */
  readonly summaryTokens: number;
  /** Budget for the user's own words carried verbatim in the checkpoint. */
  readonly userWordsTokens: number;
}

/** What one compaction does: nothing, mask old tool outputs, or fold old steps into a checkpoint. */
export type CompactionStage = 'none' | 'mask' | 'summarise';

/** A half-open range of message indices, `[start, end)`. */
export interface MessageRange {
  readonly start: number;
  readonly end: number;
}

/** What the planner decided, with the numbers it decided on. */
export interface CompactionPlan {
  readonly stage: CompactionStage;
  /** One line, for the log: why this stage, in numbers. */
  readonly why: string;
  /** Prompt tokens now (the server's count when known, else the estimate). */
  readonly before: number;
  /** Estimated prompt tokens once the plan is applied. */
  readonly after: number;
  /** The high-water mark in tokens. */
  readonly trigger: number;
  /** The low-water mark in tokens. */
  readonly target: number;
  /** Indices this plan never changes: the leading run of user messages (the task, and the app's notes beside it). */
  readonly pinned: readonly number[];
  /** Index of the existing checkpoint message, or -1 when the conversation has none yet. */
  readonly checkpointIndex: number;
  /** First index of the verbatim tail (the last steps, and any user message just before them). */
  readonly tailStart: number;
  /**
   * Tool-call ids in the tail whose pictures this plan replaces with a note (older than
   * the newest `tailPictures`); their text stays. Sticky like masks.
   */
  readonly dropPictures: readonly string[];
  /** Tool-call ids whose outputs this plan masks. Earlier masks live in the state and stay. */
  readonly mask: readonly string[];
  /** The range handed to the summariser and replaced by one checkpoint; null unless the stage is 'summarise'. */
  readonly fold: MessageRange | null;
  /** Whether the estimate reaches the low-water mark. When false the provider's overflow trim stays the backstop. */
  readonly reachesTarget: boolean;
}

/** What the planner reads. `messages` are the messages as the model last saw them: masks and checkpoint applied. */
export interface PlanInput {
  readonly messages: readonly Message[];
  /** What no compaction can free: the system prompt and the tool definitions. */
  readonly fixedTokens: number;
  /** Per-message token estimates, parallel to `messages`; estimated here when absent. */
  readonly tokens?: readonly number[];
  /** The server's own count of the last prompt, when known. It decides the trigger. */
  readonly measuredTokens?: number;
  /** Outputs masked by earlier compactions (sticky: they are never unmasked). */
  readonly maskedCallIds?: ReadonlySet<string>;
}

/** The sections a checkpoint holds, in the order they are written. */
export type SectionKey =
  | 'goal'
  | 'constraints'
  | 'done'
  | 'decisions'
  | 'files'
  | 'errors'
  | 'open'
  | 'next';

/** A checkpoint's sections: short lines, without bullets. An empty list means "(none)". */
export type SummarySections = Readonly<Record<SectionKey, readonly string[]>>;

/** A file the conversation's own tool calls touched — read from the calls, not from the model's memory. */
export interface FileTouch {
  readonly path: string;
  readonly ops: readonly ('read' | 'wrote' | 'edited')[];
}

/**
 * THE CHECKPOINT: what stands where folded steps were.
 *
 * Two halves. `sections` is what the model wrote (the lossy half). `userWords` and
 * `files` are taken mechanically from the transcript (the lossless half): a small
 * model's summary drops file paths and the user's exact constraints first, and
 * Factory's probe evaluation found the artifact trail the weakest dimension of every
 * summariser it tested, so those two are never left to the model alone.
 */
export interface SummaryRecord {
  readonly version: 1;
  /** How many compactions have folded into this record (1 for the first). */
  readonly checkpoint: number;
  readonly sections: SummarySections;
  /** The user's messages from folded steps, verbatim, oldest first (budgeted). */
  readonly userWords: readonly string[];
  readonly files: readonly FileTouch[];
}

/** What a conversation carries from one compaction to the next. */
export interface CompactionState {
  readonly maskedCallIds: ReadonlySet<string>;
  /** Results whose pictures earlier compactions turned into a note (sticky, like masks). */
  readonly droppedPictureIds: ReadonlySet<string>;
  readonly checkpoint: SummaryRecord | null;
  readonly compactions: number;
}

export function newCompactionState(): CompactionState {
  return { maskedCallIds: new Set(), droppedPictureIds: new Set(), checkpoint: null, compactions: 0 };
}
