/**
 * ONE COMPACTION, END TO END — with the model call injected, so the whole sequence
 * runs under test with a fake and the wiring decides where the real call comes from.
 *
 *   plan → none:      nothing changes.
 *   plan → mask:      the plan's outputs join the sticky mask set.
 *   plan → summarise: the summariser request (the cached prompt + one instruction) →
 *                     parse → one retry on a rejected answer (also a cache hit) →
 *                     merge into the anchored checkpoint → fold.
 *                     A second rejection, a model error, or a request that would not
 *                     fit the window falls back to masking every output in the body:
 *                     a weaker compaction, never a broken one.
 *
 * NOT WIRED. Nothing imports this from the harness's index.ts; see README.md
 * ("Wiring") for where it goes.
 */
import type { Context, Message } from '@mariozechner/pi-ai';
import { messageTokens, sum } from './estimate.js';
import { extractFacts } from './facts.js';
import { compactContext } from './fold.js';
import { applyMasks, applyPictureDrops } from './mask.js';
import { recordFromSummary } from './merge.js';
import { maskEverything, planCompaction } from './plan.js';
import {
  type ParsedSummary,
  parseSummary,
  type SummariserRequest,
  summariserRequest,
  summariserRetry,
} from './summary.js';
import type { CompactionPlan, CompactionPolicy, CompactionState } from './types.js';

/** The summariser call: the request's messages to the chat's own model, the reply's text back. */
export type CompleteFn = (request: SummariserRequest) => Promise<string>;

export interface CompactionOutcome {
  readonly context: Context;
  readonly state: CompactionState;
  readonly plan: CompactionPlan;
  /** What actually happened; 'mask-fallback' is a summarise plan that fell back. */
  readonly applied: 'none' | 'mask' | 'summarise' | 'mask-fallback';
  readonly log: readonly string[];
}

export interface RunOptions {
  /** System prompt plus tool definitions, in tokens. */
  readonly fixedTokens: number;
  /** The server's count of the last prompt, when known. */
  readonly measuredTokens?: number;
  readonly complete: CompleteFn;
  /** The user's focus for a compaction they asked for (the app's Compact button). */
  readonly focus?: string;
  /** Tells the user's own messages from the harness's nudges and the app's notes. */
  readonly isUserWords?: (m: Message) => boolean;
}

async function ask(
  complete: CompleteFn,
  request: SummariserRequest,
  log: string[],
): Promise<{ text: string; parsed: ParsedSummary } | null> {
  try {
    const text = await complete(request);
    return { text, parsed: parseSummary(text) };
  } catch (err) {
    log.push(`summariser call failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** Run one compaction over `context` (as the model last saw it). */
export async function runCompaction(
  context: Context,
  state: CompactionState,
  policy: CompactionPolicy,
  opts: RunOptions,
): Promise<CompactionOutcome> {
  const log: string[] = [];
  const messages = applyPictureDrops(
    applyMasks(context.messages, state.maskedCallIds),
    state.droppedPictureIds,
  );
  const input = {
    messages,
    fixedTokens: opts.fixedTokens,
    measuredTokens: opts.measuredTokens,
    maskedCallIds: state.maskedCallIds,
  };
  const plan = planCompaction(input, policy);
  log.push(plan.why);
  const current: Context = { ...context, messages };
  if (plan.stage === 'none') {
    return { context: current, state, plan, applied: 'none', log };
  }
  const withMasks = (ids: readonly string[]): CompactionState => ({
    ...state,
    maskedCallIds: new Set([...state.maskedCallIds, ...ids]),
    droppedPictureIds: new Set([...state.droppedPictureIds, ...plan.dropPictures]),
    compactions: state.compactions + 1,
  });
  const fallback = (why: string): CompactionOutcome => {
    log.push(`${why}; masking every older output instead`);
    const ids = maskEverything(input, policy);
    const next = withMasks(ids);
    return {
      context: { ...current, messages: applyMasks(messages, next.maskedCallIds) },
      state: next,
      plan,
      applied: 'mask-fallback',
      log,
    };
  };

  if (plan.stage === 'mask') {
    const next = withMasks(plan.mask);
    return {
      context: compactContext(current, plan, {
        maskedCallIds: state.maskedCallIds,
        droppedPictureIds: state.droppedPictureIds,
      }),
      state: next,
      plan,
      applied: 'mask',
      log,
    };
  }

  const fold = plan.fold;
  if (fold === null) return fallback('a summarise plan without a range');
  const request = summariserRequest(messages, {
    previous: state.checkpoint,
    maxTokens: policy.summaryTokens,
    focus: opts.focus,
  });
  const requestTokens = opts.fixedTokens + sum(request.messages.map(messageTokens));
  if (requestTokens + request.maxTokens > policy.window) {
    return fallback(`the summariser request (~${requestTokens}) would not fit the window`);
  }
  let answer = await ask(opts.complete, request, log);
  if (answer !== null && !answer.parsed.ok) {
    log.push(`summary rejected (${answer.parsed.why}); asking once more`);
    answer = await ask(opts.complete, summariserRetry(request, answer.text, answer.parsed), log);
  }
  if (answer === null) return fallback('no summary');
  const parsed = answer.parsed;
  if (!parsed.ok) return fallback(`summary rejected (${parsed.why})`);
  for (const w of parsed.warnings) log.push(`summary: ${w}`);
  const facts = extractFacts(messages, fold.start, fold.end, opts.isUserWords);
  const record = recordFromSummary(
    parsed.sections,
    facts,
    state.checkpoint,
    policy.userWordsTokens,
  );
  return {
    context: compactContext(current, plan, {
      maskedCallIds: state.maskedCallIds,
      droppedPictureIds: state.droppedPictureIds,
      record,
    }),
    state: {
      ...state,
      droppedPictureIds: new Set([...state.droppedPictureIds, ...plan.dropPictures]),
      checkpoint: record,
      compactions: state.compactions + 1,
    },
    plan,
    applied: 'summarise',
    log,
  };
}
