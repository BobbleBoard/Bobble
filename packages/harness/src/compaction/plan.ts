/**
 * THE PLANNER: when to compact, and what.
 *
 * WHEN. Only at the high-water mark, and then all the way down to the low-water
 * mark (policy.ts). Between the two nothing fires, so a compacted prompt is
 * append-only for as many steps as it takes to grow back across the gap — the
 * prompt cache holds for all of them. That hysteresis is the difference between
 * one re-read per compaction and one per step.
 *
 * WHAT, in order of cost and loss:
 *
 *   PINNED  the leading run of user messages — the task and the notes the app puts
 *           beside it — is never touched (the system prompt and tool definitions are
 *           not in the message list at all). Those are the prompt's first tokens;
 *           kept byte-identical, every compaction still re-uses them from the cache.
 *   TAIL    as much of the end as fits under the low-water mark, up to `tailTokens`,
 *           stays word for word, cut at the nearest turn end (`verbatimTail`); never
 *           less than the last `keepRecentSteps` steps. Only its newest `tailPictures`
 *           pictures stay; older ones in it become a one-line note.
 *   MASK    stage 1: tool OUTPUTS between the two, oldest first, become placeholders
 *           (mask.ts) until the estimate reaches the low-water mark. The calls stay.
 *           Pinned tools (the user's answers, the live plan) are skipped.
 *   FOLD    stage 2, only when masking cannot reach the mark: everything between the
 *           head and the tail, the old checkpoint included, is folded into one new
 *           checkpoint (summary.ts, merge.ts). The tail was sized to fit with the
 *           checkpoint, so only a floor bigger than the room can miss the mark.
 *
 * A plan that frees less than `minFreeFraction` of the window is not run: it would
 * break the cache for nothing. The provider's overflow trim (context-trim.ts) stays
 * underneath as the backstop for a prompt nothing here could shrink.
 */

import type { Message } from '@mariozechner/pi-ai';
import { messageTokens, sum } from './estimate.js';
import { callsById, isMaskedResult, MIN_MASK_SAVING, maskedTokens, pictureSaving } from './mask.js';
import { isCheckpointMessage } from './render.js';
import type { CompactionPlan, CompactionPolicy, PlanInput } from './types.js';

/**
 * Where the pinned head ends, and where the existing checkpoint is (or -1). The head
 * is the leading run of user messages; a checkpoint right after it is not head. Pure.
 */
export function headOf(messages: readonly Message[]): { headEnd: number; checkpointIndex: number } {
  let i = 0;
  while (i < messages.length && messages[i]?.role === 'user' && !isCheckpointMessage(messages[i])) {
    i += 1;
  }
  return { headEnd: i, checkpointIndex: isCheckpointMessage(messages[i]) ? i : -1 };
}

/**
 * The first index of the verbatim tail: the start of the `keepSteps`-th last step at
 * or after `from`, moved back over any user messages right before it (a user's
 * message and the step that answers it stay together). Pure.
 */
export function tailStartFor(
  messages: readonly Message[],
  from: number,
  keepSteps: number,
): number {
  const starts: number[] = [];
  for (let i = from; i < messages.length; i++)
    if (messages[i]?.role === 'assistant') starts.push(i);
  if (starts.length === 0) return messages.length;
  let start = starts[Math.max(0, starts.length - Math.max(1, keepSteps))] ?? messages.length;
  while (start > from && messages[start - 1]?.role === 'user') start -= 1;
  return start;
}

/** Whether a message starts a turn: the person's own words, not a checkpoint or the harness's (`<harness>`). */
export function startsTurn(m: Message | undefined): boolean {
  if (m === undefined || m.role !== 'user' || isCheckpointMessage(m)) return false;
  const text =
    typeof m.content === 'string'
      ? m.content
      : m.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
  return !text.trimStart().startsWith('<harness>');
}

/** The verbatim tail a compaction keeps. */
export interface VerbatimTail {
  /** Its first message. */
  readonly start: number;
  /** Results in it whose pictures become a note (older than the newest `tailPictures`). */
  readonly dropPictures: readonly string[];
  /** About what it costs with those pictures as notes. */
  readonly tokens: number;
}

/**
 * THE VERBATIM TAIL: as much of the end of the conversation as fits `budget`, word
 * for word. The user (2026-11-25): "the last <as much as possible up to some
 * reasonable cap, case dependent, maybe excluding images after some cap and going to
 * the nearest turn end from somewhere> is kept verbatim, that helps keep things clean
 * a lot".
 *
 *   1. Pictures: walking back from the end, the newest `tailPictures` are kept; an
 *      older result's pictures are costed as their note, and listed to drop.
 *   2. The furthest-back STEP boundary whose tail fits the budget (a user message
 *      right before a step goes with it), never later than the `keepRecentSteps`
 *      floor, which is kept whatever it costs.
 *   3. Then the nearest TURN end at or after it: the start of the person's next
 *      message, so the tail is whole turns. Not when that would give up more than
 *      half of what fits: one long agent turn (the usual shape here, one message
 *      and a hundred steps) has its turn start far back, and the step cut stands.
 *
 * Pure.
 */
export function verbatimTail(
  messages: readonly Message[],
  from: number,
  tokens: readonly number[],
  budget: number,
  policy: Pick<CompactionPolicy, 'keepRecentSteps' | 'tailPictures'>,
): VerbatimTail {
  const n = messages.length;
  const calls = callsById(messages);
  const suffix = new Array<number>(n + 1).fill(0);
  const drop = new Array<string | null>(n).fill(null);
  let pictures = 0;
  for (let i = n - 1; i >= from; i--) {
    const m = messages[i];
    let cost = tokens[i] ?? 0;
    if (m?.role === 'toolResult') {
      const k = m.content.filter((c) => c.type === 'image').length;
      if (k > 0) {
        if (pictures >= policy.tailPictures) {
          cost -= pictureSaving(m, calls.get(m.toolCallId));
          drop[i] = m.toolCallId;
        }
        pictures += k;
      }
    }
    suffix[i] = (suffix[i + 1] ?? 0) + cost;
  }
  const cutBefore = (i: number): number => {
    let s = i;
    while (s > from && messages[s - 1]?.role === 'user') s -= 1;
    return s;
  };
  const stepCuts: number[] = [];
  for (let i = from; i < n; i++) {
    if (messages[i]?.role !== 'assistant') continue;
    const c = cutBefore(i);
    if (stepCuts.at(-1) !== c) stepCuts.push(c);
  }
  if (stepCuts.length === 0) return { start: n, dropPictures: [], tokens: 0 };
  const floor = stepCuts[Math.max(0, stepCuts.length - Math.max(1, policy.keepRecentSteps))] ?? n;
  let atStep = floor;
  for (const c of stepCuts) {
    if (c > floor) break;
    if ((suffix[c] ?? 0) <= budget) {
      atStep = c;
      break;
    }
  }
  let start = atStep;
  for (let c = atStep; c <= floor; c++) {
    if (!startsTurn(messages[c])) continue;
    const t = cutBefore(c);
    if ((suffix[t] ?? 0) * 2 >= (suffix[atStep] ?? 0)) start = t;
    break;
  }
  const dropPictures = drop.slice(start).filter((id): id is string => id !== null);
  return { start, dropPictures, tokens: suffix[start] ?? 0 };
}

/** Decide whether to compact, and how. Pure: reads the input, returns a plan. */
export function planCompaction(input: PlanInput, policy: CompactionPolicy): CompactionPlan {
  const { messages } = input;
  const tokens = input.tokens ?? messages.map(messageTokens);
  const fixed = Math.max(0, input.fixedTokens);
  const estimated = fixed + sum(tokens);
  const before = input.measuredTokens ?? estimated;
  const trigger = Math.floor(policy.window * policy.highWater);
  const target = Math.floor(policy.window * policy.lowWater);
  const minFree = Math.ceil(policy.window * policy.minFreeFraction);
  const { headEnd, checkpointIndex } = headOf(messages);
  const bodyStart = checkpointIndex >= 0 ? checkpointIndex + 1 : headEnd;
  const pinned = Array.from({ length: headEnd }, (_, i) => i);
  const checkpointCost = policy.summaryTokens + policy.userWordsTokens;
  const headTokens = sum(tokens, 0, headEnd);
  // The verbatim tail gets the room a fold would leave under the low-water mark, up to the cap.
  const room = target - fixed - headTokens - checkpointCost;
  const tail = verbatimTail(
    messages,
    bodyStart,
    tokens,
    Math.max(0, Math.min(policy.tailTokens, room)),
    policy,
  );
  const tailStart = tail.start;
  const pictureFreed = sum(tokens, tailStart) - tail.tokens;

  const plan = (
    rest: Pick<CompactionPlan, 'stage' | 'why' | 'after' | 'mask' | 'fold' | 'reachesTarget'> &
      Partial<Pick<CompactionPlan, 'tailStart' | 'dropPictures'>>,
  ): CompactionPlan => ({
    before,
    trigger,
    target,
    pinned,
    checkpointIndex,
    tailStart,
    dropPictures: tail.dropPictures,
    ...rest,
  });
  const none = (why: string): CompactionPlan =>
    plan({
      stage: 'none',
      why,
      after: before,
      mask: [],
      fold: null,
      reachesTarget: before <= target,
      dropPictures: [],
    });

  if (before < trigger) {
    return none(`${before} of ${policy.window} tokens; compaction fires at ${trigger}`);
  }
  const need = before - target;

  // Stage 1: mask tool outputs between the head and the tail, oldest first.
  const masked = input.maskedCallIds ?? new Set<string>();
  const calls = callsById(messages);
  const mask: string[] = [];
  let freed = pictureFreed;
  for (let i = bodyStart; i < tailStart && freed < need; i++) {
    const m = messages[i];
    if (m === undefined || m.role !== 'toolResult') continue;
    if (masked.has(m.toolCallId) || isMaskedResult(m) || policy.pinnedTools.includes(m.toolName)) {
      continue;
    }
    const saving = (tokens[i] ?? 0) - maskedTokens(m, calls.get(m.toolCallId));
    if (saving < MIN_MASK_SAVING) continue;
    mask.push(m.toolCallId);
    freed += saving;
  }
  const masking = (reaches: boolean): CompactionPlan =>
    plan({
      stage: 'mask',
      why: `${before} of ${policy.window} tokens: masks ${mask.length} old tool outputs${tail.dropPictures.length > 0 ? ` and ${tail.dropPictures.length} older pictures` : ''}, frees ~${freed}`,
      after: before - freed,
      mask,
      fold: null,
      reachesTarget: reaches,
    });
  if (freed >= need) return masking(true);
  if (!policy.allowSummary) {
    return freed >= minFree ? masking(false) : none(`masking frees ~${freed}, under ${minFree}`);
  }

  // Stage 2: fold head..tail (the old checkpoint included) into one checkpoint.
  const foldStart = checkpointIndex >= 0 ? checkpointIndex : headEnd;
  const after = fixed + headTokens + checkpointCost + tail.tokens;
  const frees = estimated - after;
  if (tailStart <= bodyStart || frees < minFree) {
    return freed >= minFree
      ? masking(false)
      : none(`nothing worth folding: a fold would free ~${Math.max(0, frees)}, under ${minFree}`);
  }
  return plan({
    stage: 'summarise',
    why: `${before} of ${policy.window} tokens: folds messages ${foldStart}..${tailStart - 1} into checkpoint, keeps ${messages.length - tailStart} verbatim (~${tail.tokens}), frees ~${frees}`,
    after,
    mask: [],
    fold: { start: foldStart, end: tailStart },
    reachesTarget: after <= target,
  });
}

/**
 * Every output stage 1 could mask, whatever the target — the fallback when a summary
 * is rejected twice: the fold is abandoned and the body's outputs all go instead.
 */
export function maskEverything(input: PlanInput, policy: CompactionPolicy): string[] {
  const { messages } = input;
  const tokens = input.tokens ?? messages.map(messageTokens);
  const { headEnd, checkpointIndex } = headOf(messages);
  const bodyStart = checkpointIndex >= 0 ? checkpointIndex + 1 : headEnd;
  const tailStart = tailStartFor(messages, bodyStart, policy.keepRecentSteps);
  const masked = input.maskedCallIds ?? new Set<string>();
  const calls = callsById(messages);
  const out: string[] = [];
  for (let i = bodyStart; i < tailStart; i++) {
    const m = messages[i];
    if (m === undefined || m.role !== 'toolResult') continue;
    if (masked.has(m.toolCallId) || isMaskedResult(m) || policy.pinnedTools.includes(m.toolName)) {
      continue;
    }
    if ((tokens[i] ?? 0) - maskedTokens(m, calls.get(m.toolCallId)) >= MIN_MASK_SAVING) {
      out.push(m.toolCallId);
    }
  }
  return out;
}
