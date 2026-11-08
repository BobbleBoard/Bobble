/**
 * THE DECISION MODEL'S SERVER: d1-2B on its own llama-server.
 *
 * One forward pass per question and no tokens generated, so it is asked things a
 * chat model is too slow or too disruptive for: the reviewer's question about a
 * command (harness permissions/d1-gate.ts). Generic: the question is the caller's.
 * The chat's server never hears of it, so its saved prefix stays warm, which is the
 * point: the model call this replaced evicted it.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { D1_2B, ensureEngineFor, getCatalogModel, modelDir } from '@bobble/inference';
import { chatEngineHoldsGpu, onChatEngineHoldsGpu } from '../inference/llm-main';
import { IdleServer } from './idle-server';

export const DECISION_MODEL_ID = 'd1-2b';

function decisionGguf(): string | null {
  const name = getCatalogModel(DECISION_MODEL_ID)?.files[0]?.name;
  if (name === undefined) return null;
  const file = path.join(modelDir(DECISION_MODEL_ID), name);
  return existsSync(file) ? file : null;
}

const server = new IdleServer({
  name: 'the decision model',
  idleMs: 10 * 60_000,
  upTimeoutMs: 30_000,
  command: async () => ({
    serverPath: (await ensureEngineFor(D1_2B, { execFileImpl: promisify(execFile) })).serverPath,
    args: [
      '-m',
      decisionGguf() ?? '',
      '-c',
      '4096',
      '-b',
      '4096',
      '-ub',
      '4096',
      '-ngl',
      '99',
      '--parallel',
      '1',
    ],
  }),
});

export const stopDecisionServer = (): Promise<void> => server.stop();

/* NOT BESIDE A CHAT ENGINE THAT HOLDS THE GPU. Kapitsa sizes itself to the whole budget;
   the decision model beside it ran the GPU out of memory. The gate then asks the chat
   model itself (d1-gate `fallback`). */
const HELD = 'the chat model runs on an engine that holds the GPU';
onChatEngineHoldsGpu(() => void server.stop());

export interface DecisionAnswer {
  readonly ready: boolean;
  readonly why?: string;
  readonly answers?: Record<string, unknown>;
}

export async function askDecisionModel(state: string, questions: unknown): Promise<DecisionAnswer> {
  if (decisionGguf() === null)
    return { ready: false, why: 'the decision model is not on this Mac' };
  if (chatEngineHoldsGpu()) return { ready: false, why: HELD };
  try {
    const root = await server.root();
    const r = await fetch(`${root}/v1/systemone`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state, questions }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) return { ready: false, why: `the decision model answered ${r.status}` };
    const j = (await r.json()) as { answers?: Record<string, unknown> };
    return { ready: true, answers: j.answers ?? {} };
  } catch (err) {
    return { ready: false, why: err instanceof Error ? err.message : String(err) };
  }
}

/** Up ahead of the first question, so a person does not wait through its load. */
export async function warmDecisionModel(): Promise<void> {
  if (decisionGguf() !== null && !chatEngineHoldsGpu())
    await server.root().catch(() => undefined);
}
