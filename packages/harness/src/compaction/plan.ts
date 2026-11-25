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
 *   TAIL    the last `keepRecentSteps` steps stay word for word, and a user message
 *           just before them stays with the step that answers it.
 *   MASK    stage 1: tool OUTPUTS between the two, oldest first, become placeholders
 *           (mask.ts) until the estimate reaches the low-water mark. The calls stay.
 *           Pinned tools (the user's answers, the live plan) are skipped.
 *   FOLD    stage 2, only when masking cannot reach the mark: everything between the
 *           head and the tail, the old checkpoint included, is folded into one new
 *           checkpoint (summary.ts, merge.ts). If even that misses the mark, the tail
 *           shrinks a step at a time down to the step in hand.
 *
 * A plan that frees less than `minFreeFraction` of the window is not run: it would
 * break the cache for nothing. The provider's overflow trim (context-trim.ts) stays
 * underneath as the backstop for a prompt nothing here could shrink.
 */

import type { Message } from '@mariozechner/pi-ai';
import { messageTokens, sum } from './estimate.js';
import { callsById, isMaskedResult, MIN_MASK_SAVING, maskedTokens } from './mask.js';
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
  const tailStart = tailStartFor(messages, bodyStart, policy.keepRecentSteps);
  const pinned = Array.from({ length: headEnd }, (_, i) => i);

  const plan = (
    rest: Pick<CompactionPlan, 'stage' | 'why' | 'after' | 'mask' | 'fold' | 'reachesTarget'> &
      Partial<Pick<CompactionPlan, 'tailStart'>>,
  ): CompactionPlan => ({ before, trigger, target, pinned, checkpointIndex, tailStart, ...rest });
  const none = (why: string): CompactionPlan =>
    plan({
      stage: 'none',
      why,
      after: before,
      mask: [],
      fold: null,
      reachesTarget: before <= target,
    });

  if (before < trigger) {
    return none(`${before} of ${policy.window} tokens; compaction fires at ${trigger}`);
  }
  const need = before - target;

  // Stage 1: mask tool outputs between the head and the tail, oldest first.
  const masked = input.maskedCallIds ?? new Set<string>();
  const calls = callsById(messages);
  const mask: string[] = [];
  let freed = 0;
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
      why: `${before} of ${policy.window} tokens: masks ${mask.length} old tool outputs, frees ~${freed}`,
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
  const checkpointCost = policy.summaryTokens + policy.userWordsTokens;
  const headTokens = sum(tokens, 0, headEnd);
  let keep = policy.keepRecentSteps;
  let tail = tailStart;
  const afterFold = (t: number): number => fixed + headTokens + checkpointCost + sum(tokens, t);
  let after = afterFold(tail);
  while (after > target && keep > 1) {
    keep -= 1;
    tail = tailStartFor(messages, bodyStart, keep);
    after = afterFold(tail);
  }
  const frees = estimated - after;
  if (tail <= bodyStart || frees < minFree) {
    return freed >= minFree
      ? masking(false)
      : none(`nothing worth folding: a fold would free ~${Math.max(0, frees)}, under ${minFree}`);
  }
  return plan({
    stage: 'summarise',
    why: `${before} of ${policy.window} tokens: folds messages ${foldStart}..${tail - 1} into checkpoint, frees ~${frees}`,
    after,
    mask: [],
    fold: { start: foldStart, end: tail },
    tailStart: tail,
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
