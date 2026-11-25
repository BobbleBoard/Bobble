/**
 * Compaction, at the highest quality we can get from a local model: see README.md.
 *
 * A scaffold. Nothing here is wired into the live path: the harness's index.ts does
 * not import it, and pi's own compaction (held by compaction-gate.ts) and the
 * provider's overflow trim (context-trim.ts) still run as before.
 */
export { messageTokens } from './estimate.js';
export { type ConversationFacts, extractFacts } from './facts.js';
export { applyFold, compactContext } from './fold.js';
export {
  applyMasks,
  applyPictureDrops,
  howToGetBack,
  isMaskedResult,
  maskedOutputText,
  pictureNote,
} from './mask.js';
export { budgetUserWords, mergeSections, recordFromSummary } from './merge.js';
export {
  headOf,
  maskEverything,
  planCompaction,
  startsTurn,
  tailStartFor,
  type VerbatimTail,
  verbatimTail,
} from './plan.js';
export { checkPolicy, policyFor, providerReplyReserve } from './policy.js';
export {
  buildRetentionProbes,
  type ProbeKind,
  type ProbeTruth,
  probeMessage,
  type RetentionProbe,
  type RetentionScore,
  scoreProbe,
  scoreRetention,
} from './probes.js';
export {
  CHECKPOINT_TAG,
  checkpointMessage,
  isCheckpointMessage,
  renderCheckpoint,
} from './render.js';
export { type CompactionOutcome, type CompleteFn, runCompaction } from './run.js';
export { SUMMARY_SECTIONS } from './sections.js';
export {
  type ParsedSummary,
  parseSummary,
  type SummariserRequest,
  summariserInstruction,
  summariserRequest,
  summariserRetry,
} from './summary.js';
export * from './types.js';
