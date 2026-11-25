/**
 * APPLYING A PLAN: the new context, with everything that must not move left alone.
 *
 * The system prompt and the tool definitions are carried over by reference, the
 * pinned head message by message, so a test (and a wiring) can check with `toBe`
 * that the prompt's first tokens did not change. After a fold the context is
 *
 *   system · tools · the task (and its notes) · checkpoint · the last steps
 *
 * and every request after it appends to that until the next compaction.
 */
import type { Context, Message } from '@mariozechner/pi-ai';
import { applyMasks, applyPictureDrops } from './mask.js';
import { checkpointMessage } from './render.js';
import type { CompactionPlan, SummaryRecord } from './types.js';

/** Replace `plan.fold` with one checkpoint message. Head and tail keep their identity. Pure. */
export function applyFold(
  messages: readonly Message[],
  plan: CompactionPlan,
  record: SummaryRecord,
  timestamp = 0,
): Message[] {
  if (plan.fold === null) return messages.slice();
  return [
    ...messages.slice(0, plan.fold.start),
    checkpointMessage(record, timestamp),
    ...messages.slice(plan.fold.end),
  ];
}

/**
 * The context after a compaction: every sticky mask (earlier ones and this plan's)
 * applied, then the fold when the plan has one and a record is given. Pure.
 */
export function compactContext(
  context: Context,
  plan: CompactionPlan,
  state: {
    readonly maskedCallIds: ReadonlySet<string>;
    readonly droppedPictureIds?: ReadonlySet<string>;
    readonly record?: SummaryRecord | null;
  },
): Context {
  const ids = new Set([...state.maskedCallIds, ...plan.mask]);
  const pictures = new Set([...(state.droppedPictureIds ?? []), ...plan.dropPictures]);
  const folded =
    plan.stage === 'summarise' && plan.fold !== null && state.record
      ? applyFold(context.messages, plan, state.record)
      : context.messages;
  return { ...context, messages: applyPictureDrops(applyMasks(folded, ids), pictures) };
}
