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

/*
 * PARKED FOR A HEAVY JOB, AND BACK ONCE AFTER IT. MEASURED 2026-11-29 (the
 * Inkling run): a picture stopped it at its door, and the reviewer's question
 * on the model's next command brought it back seconds later — up eight times
 * in an hour, twice while a picture was being held for memory, and never let
 * go for a 3D job at all (~1.9 GB of GPU beside an 8.4 GB chain). Now a job's
 * door parks it, every question meanwhile is answered "held" without starting
 * it, and it comes back once, after the last job has been gone for a while and the
 * machine is calm — only if it was up, or asked for, in between.
 */
export const DECISION_HELD = 'parked while a picture or a 3D job runs';
/** How long the heavy work must stay gone before it comes back: a 3D chain is
 * a picture, then the 3D stage, a second or two apart. */
export const DECISION_BACK_AFTER_MS = 10_000;
/**
 * …and back into a calm machine, not one still on hold. SEEN 2026-11-29 (the
 * headed re-run): ten seconds after the 3D job the chat model was back, the
 * engine's idle warm worker still held 1.9 GB, and the level sat at 23–28% —
 * the guardian on hold, the freeze guard pausing. It waits for calm, but no
 * longer than this after the last job (a big chat model can keep a Mac on
 * hold for good, and then it comes back as it did before).
 */
export const DECISION_BACK_LATEST_MS = 5 * 60_000;
const WATCH_MS = 1_000;

const heavyWork: Array<() => boolean> = [];
let calm: () => boolean = () => true;
let watch: ReturnType<typeof setInterval> | null = null;
let clearSince: number | null = null;
/** It was up when parked, or was asked for while parked. */
let wanted = false;

/** Heavy work that keeps it parked while it runs or waits (the picture queue, the 3D door). */
export function parkDecisionModelWhile(busy: () => boolean): void {
  heavyWork.push(busy);
}

/** The machine has room again (the guardian calm): when it may come back. */
export function decisionModelBackWhen(room: () => boolean): void {
  calm = room;
}

/** Parked now — by a job's door. */
export function decisionModelParked(): boolean {
  return watch !== null;
}

/** A heavy job's door: down now, and down until the heavy work is gone. */
export async function parkDecisionModel(): Promise<void> {
  if (server.running()) wanted = true;
  if (watch === null) {
    clearSince = null;
    watch = setInterval(() => {
      if (heavyWork.some((busy) => busy())) {
        clearSince = null;
        return;
      }
      clearSince ??= Date.now();
      const clear = Date.now() - clearSince;
      if (clear < DECISION_BACK_AFTER_MS) return;
      if (!calm() && clear < DECISION_BACK_LATEST_MS) return;
      if (watch !== null) clearInterval(watch);
      watch = null;
      if (!wanted) return;
      wanted = false;
      void warmDecisionModel();
    }, WATCH_MS);
    watch.unref?.();
  }
  await server.stop();
}

/* NOT BESIDE A CHAT ENGINE THAT HOLDS THE GPU. Kapitsa sizes itself to the whole budget;
   the decision model beside it ran the GPU out of memory. The gate then asks the chat
   model itself (d1-gate `fallback`). */
const HELD = 'the chat model runs on an engine that holds the GPU';
onChatEngineHoldsGpu(() => void server.stop());

export interface DecisionAnswer {
  readonly ready: boolean;
  /** Parked for a heavy job: no answer now, and no one else should be asked
   * (the chat model may be parked for the same job). */
  readonly held?: boolean;
  readonly why?: string;
  readonly answers?: Record<string, unknown>;
}

export async function askDecisionModel(state: string, questions: unknown): Promise<DecisionAnswer> {
  if (decisionGguf() === null)
    return { ready: false, why: 'the decision model is not on this Mac' };
  if (chatEngineHoldsGpu()) return { ready: false, why: HELD };
  if (decisionModelParked()) {
    wanted = true;
    return { ready: false, held: true, why: DECISION_HELD };
  }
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
  if (decisionModelParked()) {
    wanted = true;
    return;
  }
  if (decisionGguf() !== null && !chatEngineHoldsGpu()) await server.root().catch(() => undefined);
}
