/**
 * THE WATER MARKS, DERIVED FROM THE WINDOW WE RUN.
 *
 * Three lines already exist in a request's life, and compaction has to sit under
 * the lowest of them or something else acts first:
 *
 *   - the provider's headroom trim (context-trim.ts `replyReserveTokens`): a prompt
 *     estimated past `window - reserve` is trimmed oldest-first before it is sent.
 *     The reserve is a quarter of the window, 2K to 8K, so on a 32,768 window that
 *     line is 24,576. Its trims are sticky with a low-water slack, but every one is
 *     still a break near the start of the prompt;
 *   - the chat's compaction gate (compaction-gate.ts): pi's own summary, held until
 *     the context is within an eighth of the window (28,672 on 32,768);
 *   - the window itself (the server refuses).
 *
 * So the high-water mark is the provider's line less one step's growth: a step that
 * crosses it is compacted here, in one planned move, before the provider would have
 * to trim. The low-water mark sits half way between what nothing can free (system
 * prompt and tools) and the trigger, so each compaction frees about half the room
 * history has, and the next one is that many tokens of new work away.
 *
 * On a 32,768 window with a 6K fixed prompt: fires at 22,528 (0.69), compacts to
 * ~14.3K (0.44). On 65,536: fires at 55,296 (0.84), compacts to ~30.6K (0.47).
 */
import type { CompactionPolicy } from './types.js';

/** The provider's reply reserve (context-trim.ts `replyReserveTokens`), mirrored. */
export function providerReplyReserve(window: number): number {
  return Math.min(8192, Math.max(2048, Math.round(window * 0.25)));
}

/** About how much one step adds (a call and a mid-sized result); the trigger sits this far under the provider's line. */
export const STEP_GROWTH_TOKENS = 2048;
/** About what the appended summarise instruction costs (summary.ts `summariserInstruction`). */
export const INSTRUCTION_TOKENS = 700;

/** The tools whose results are never masked: they hold the user's answers and the live plan. */
export const DEFAULT_PINNED_TOOLS: readonly string[] = ['ask_user', 'update_plan'];

/** A policy for a live window. `fixedTokens` is the system prompt plus the tool definitions. */
export function policyFor(
  contextWindow: number,
  fixedTokens = 0,
  overrides: Partial<CompactionPolicy> = {},
): CompactionPolicy {
  const window = Number.isFinite(contextWindow) && contextWindow > 0 ? contextWindow : 8192;
  const fixed = Number.isFinite(fixedTokens) && fixedTokens > 0 ? fixedTokens : 0;
  const line = window - providerReplyReserve(window);
  const trigger = Math.max(fixed + 2048, line - STEP_GROWTH_TOKENS);
  const minFreeFraction = overrides.minFreeFraction ?? 0.1;
  /* Half the room history has, but never so close to the trigger that a compaction
     frees less than it is worth (a small window under a big fixed prompt). */
  const target = Math.max(
    fixed,
    Math.min(
      fixed + Math.round((trigger - fixed) * 0.5),
      trigger - Math.ceil(window * minFreeFraction),
    ),
  );
  return {
    window,
    highWater: Math.min(0.95, trigger / window),
    lowWater: Math.max(0.05, target / window),
    keepRecentSteps: 1,
    /* As much as fits under the low-water mark, up to three tenths of the window and
       never over 48K: on 32K that is ~9.8K (the room under the mark usually binds
       first), on 184K it is 48K. */
    tailTokens: Math.min(48_000, Math.round(window * 0.3)),
    tailPictures: 4,
    minFreeFraction,
    pinnedTools: DEFAULT_PINNED_TOOLS,
    allowSummary: true,
    summaryTokens: Math.min(2048, Math.max(768, Math.round(window * 0.04))),
    userWordsTokens: Math.min(2048, Math.max(512, Math.round(window * 0.03))),
    ...overrides,
  };
}

/** What is wrong with a policy, in words; empty when it is sound. Pure. */
export function checkPolicy(p: CompactionPolicy): string[] {
  const problems: string[] = [];
  if (!(p.window > 0)) problems.push('the window is not a positive number');
  if (!(p.lowWater > 0 && p.lowWater < p.highWater && p.highWater < 1)) {
    problems.push(`the marks must satisfy 0 < low (${p.lowWater}) < high (${p.highWater}) < 1`);
  }
  if (p.highWater - p.lowWater < p.minFreeFraction) {
    problems.push(
      'the gap between the marks is under minFreeFraction, so a compaction could fire and be refused as not worth it',
    );
  }
  const summariserPrompt = Math.floor(p.window * p.highWater) + INSTRUCTION_TOKENS;
  if (p.allowSummary && summariserPrompt + p.summaryTokens > p.window) {
    problems.push(
      `the summariser call (${summariserPrompt} prompt + ${p.summaryTokens} reply) does not fit the window`,
    );
  }
  if (p.keepRecentSteps < 1) problems.push('keepRecentSteps must keep at least the step in hand');
  if (p.tailTokens < 0 || p.tailPictures < 0) problems.push('the tail budget cannot be negative');
  return problems;
}
