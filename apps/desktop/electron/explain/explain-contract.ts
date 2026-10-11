/**
 * The permission explainer's IPC — composed into ../ipc-contract.ts.
 *
 *  - `explain:ask`: one question about one permission, answered by the small
 *    local model from that permission's facts (explain-topic.ts). No model
 *    running is an answer too (`no-model`): the card then says so, and the
 *    plain explanation it already shows still stands.
 */
import type { ExplainTopic } from './explain-topic';

export interface ExplainTurn {
  readonly question: string;
  readonly answer: string;
}

export type ExplainInvokeMap = {
  'explain:ask': {
    request: { topic: ExplainTopic; question: string; history?: readonly ExplainTurn[] };
    response: { ok: true; answer: string } | { ok: false; reason: 'no-model' | 'failed' | 'empty' };
  };
};

export const EXPLAIN_INVOKE_CHANNELS = [
  'explain:ask',
] as const satisfies readonly (keyof ExplainInvokeMap)[];
