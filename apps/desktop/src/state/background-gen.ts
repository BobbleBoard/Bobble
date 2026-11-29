/**
 * EVERY GENERATION AN AGENT STARTED, WITH WHAT IT HAS MADE — for the Background
 * tasks panel.
 *
 * The user (2026-11-29): "background tasks can't show first party tools we have
 * like 3d gen for example as generic terminal tools … showing the latest and a %
 * on progress if possible, show models in 3d viewer … all in sequence as they're
 * made". A background job running `3d generate` knows only its command and its
 * terminal output; the engine knows the rest — the stage, the percentage, each
 * file the moment it exists. Main already announces every job an AGENT starts
 * (`gen:agent-job`, `gen3d:agent-job`; never a studio's), so this keeps those
 * runs, in order, with their progress and files, and the panel joins them to
 * the job they ran inside (subagent-routing.ts).
 *
 * Unlike gen-live (one live job, the thread's card), this keeps HISTORY: a job
 * that makes six models in a row shows all six. Bounded; the oldest go first.
 */
import { create } from 'zustand';
import type { GenLiveJob } from './gen-live';

export type BgGenWhat = '3d' | 'image' | 'video' | 'audio';

export interface BgGenArtifact {
  /** Absolute path on disk. */
  readonly path: string;
  readonly kind: 'model' | 'image' | 'video' | 'audio';
  /** The engine's label ("Untextured geometry", "Textured model"). */
  readonly label?: string;
  /** A viewer-sized copy of a heavy mesh, to DISPLAY in its place. */
  readonly previewPath?: string;
}

export interface BgGenRun {
  readonly jobId: string;
  readonly engine: 'gen' | 'gen3d';
  /** Unknown for a picture/clip/sound until its first event says. */
  readonly what?: BgGenWhat;
  /** The chat's session file it works for (chat-jobs ownerOfJob), or null. */
  readonly owner: string | null;
  /** When it was first heard of, epoch ms. */
  readonly at: number;
  readonly prompt?: string;
  /** 0–100, the engine's own count. */
  readonly percent?: number;
  /** The engine's own line for what it is doing. */
  readonly stage?: string;
  /** Everything it produced, in order (a mesh's textured copy follows its geometry). */
  readonly artifacts: readonly BgGenArtifact[];
  readonly status: 'running' | 'done' | 'error';
  readonly error?: string;
  readonly endedAt?: number;
}

/** The 3D engine's job update, as far as this store reads it. */
export interface Gen3dUpdateLike {
  readonly jobId: string;
  readonly message: string;
  readonly overallPercent: number;
  readonly artifact?: {
    readonly kind: 'image' | 'model-glb' | 'model-obj';
    readonly path: string;
    readonly label: string;
    readonly previewPath?: string;
  };
  readonly done: boolean;
  readonly error?: string;
}

/** How many runs are kept. */
const MAX_RUNS = 48;

export type BgGenRuns = Readonly<Record<string, BgGenRun>>;

function bounded(runs: Record<string, BgGenRun>): Record<string, BgGenRun> {
  const ids = Object.keys(runs);
  if (ids.length <= MAX_RUNS) return runs;
  const oldest = ids.sort((a, b) => (runs[a]?.at ?? 0) - (runs[b]?.at ?? 0));
  const next = { ...runs };
  for (const id of oldest.slice(0, ids.length - MAX_RUNS)) delete next[id];
  return next;
}

/** A run announced (or first seen). Keeps what an earlier event already said. Pure. */
export function noteRun(
  runs: BgGenRuns,
  run: Pick<BgGenRun, 'jobId' | 'engine' | 'owner' | 'at'> & { what?: BgGenWhat },
): BgGenRuns {
  const had = runs[run.jobId];
  if (had !== undefined) {
    return {
      ...runs,
      [run.jobId]: {
        ...had,
        owner: had.owner ?? run.owner,
        ...(had.what === undefined && run.what !== undefined ? { what: run.what } : {}),
      },
    };
  }
  return bounded({
    ...runs,
    [run.jobId]: { ...run, artifacts: [], status: 'running' },
  });
}

/** A 3D job's update folded into its run (unknown jobs are not ours: a studio's). Pure. */
export function applyGen3dUpdate(runs: BgGenRuns, u: Gen3dUpdateLike, now: number): BgGenRuns {
  const run = runs[u.jobId];
  if (run === undefined) return runs;
  const a = u.artifact;
  const artifacts =
    a !== undefined && a.kind !== 'model-obj' && !run.artifacts.some((x) => x.path === a.path)
      ? [
          ...run.artifacts,
          {
            path: a.path,
            kind: a.kind === 'model-glb' ? ('model' as const) : ('image' as const),
            label: a.label,
            ...(a.previewPath !== undefined ? { previewPath: a.previewPath } : {}),
          },
        ]
      : run.artifacts;
  const failed = u.error !== undefined && u.error !== '';
  return {
    ...runs,
    [u.jobId]: {
      ...run,
      what: '3d',
      percent: u.overallPercent,
      ...(u.message !== '' ? { stage: u.message } : {}),
      artifacts,
      ...(u.done
        ? {
            status: failed ? ('error' as const) : ('done' as const),
            endedAt: now,
            ...(failed ? { error: u.error } : {}),
          }
        : {}),
    },
  };
}

/** A picture/clip/sound job's state (gen-stream's shape) folded into its run. Pure. */
export function applyGenJob(
  runs: BgGenRuns,
  job: GenLiveJob,
  owner: string | null,
  now: number,
): BgGenRuns {
  const seeded = noteRun(runs, {
    jobId: job.jobId,
    engine: 'gen',
    owner,
    at: now,
    what: job.modality,
  });
  const run = seeded[job.jobId];
  if (run === undefined) return seeded;
  const kind = job.modality === 'image' ? 'image' : job.modality === 'video' ? 'video' : 'audio';
  const fresh = job.outputs
    .filter((p) => !run.artifacts.some((x) => x.path === p))
    .map((p) => ({ path: p, kind }) as BgGenArtifact);
  const percent =
    job.step !== undefined && job.total !== undefined && job.total > 0
      ? (100 * job.step) / job.total
      : run.percent;
  const over = job.status !== 'generating';
  return {
    ...seeded,
    [job.jobId]: {
      ...run,
      what: job.modality,
      ...(job.prompt !== undefined ? { prompt: job.prompt } : {}),
      ...(percent !== undefined ? { percent } : {}),
      ...(job.note !== undefined ? { stage: job.note } : {}),
      artifacts: fresh.length > 0 ? [...run.artifacts, ...fresh] : run.artifacts,
      ...(over
        ? {
            status: job.status === 'error' ? ('error' as const) : ('done' as const),
            endedAt: run.endedAt ?? now,
            ...(job.error !== undefined ? { error: job.error } : {}),
          }
        : {}),
    },
  };
}

/**
 * The runs that belong to a background job: heard of while it ran (a second of
 * slack either side, for the announce racing the job's own start), for the
 * same chat. Oldest first — the order they were made. Pure.
 */
export function runsDuring(
  runs: BgGenRuns,
  span: { readonly startedAt: number; readonly endedAt?: number },
  owner: string | null,
): BgGenRun[] {
  const from = span.startedAt - 1000;
  const to = span.endedAt === undefined ? Number.POSITIVE_INFINITY : span.endedAt + 1000;
  return Object.values(runs)
    .filter((r) => r.at >= from && r.at <= to)
    .filter((r) => owner === null || r.owner === null || r.owner === owner)
    .sort((a, b) => a.at - b.at);
}

interface BgGenState {
  readonly runs: BgGenRuns;
}

export const useBackgroundGen = create<BgGenState>(() => ({ runs: {} }));

/** 3D updates that arrived before their job was announced, applied on announce. */
const early = new Map<string, Gen3dUpdateLike[]>();

/** The event wiring, for the life of the app (main.tsx). */
export function connectBackgroundGen(deps: {
  readonly ownerNow: (agent: string | undefined) => string | null;
  readonly jobFromPayload: (tabId: string, payload: never, now: number) => GenLiveJob;
  readonly isStudioPayload: (payload: never) => boolean;
}): () => void {
  const bridge = window.piDesktop;
  const set = (f: (runs: BgGenRuns) => BgGenRuns) =>
    useBackgroundGen.setState((s) => ({ runs: f(s.runs) }));
  const onGen = (tabId: string, payload: never) => {
    if (deps.isStudioPayload(payload)) return;
    const job = deps.jobFromPayload(tabId, payload, Date.now());
    set((runs) => applyGenJob(runs, job, deps.ownerNow(undefined), Date.now()));
  };
  const offs = [
    bridge.onEvent('gen3d:agent-job', ({ jobId, agent }) => {
      set((runs) => {
        let next = noteRun(runs, {
          jobId,
          engine: 'gen3d',
          owner: deps.ownerNow(agent),
          at: Date.now(),
          what: '3d',
        });
        for (const u of early.get(jobId) ?? []) next = applyGen3dUpdate(next, u, Date.now());
        early.delete(jobId);
        return next;
      });
    }),
    bridge.onEvent('gen:agent-job', ({ jobId, agent }) =>
      set((runs) =>
        noteRun(runs, { jobId, engine: 'gen', owner: deps.ownerNow(agent), at: Date.now() }),
      ),
    ),
    bridge.onEvent('gen3d:job', (u) => {
      if (useBackgroundGen.getState().runs[u.jobId] === undefined) {
        // Perhaps not announced yet; a studio job is never announced and ages out.
        const list = early.get(u.jobId) ?? [];
        list.push(u);
        early.set(u.jobId, list.slice(-8));
        while (early.size > 8) early.delete(early.keys().next().value as string);
        return;
      }
      set((runs) => applyGen3dUpdate(runs, u, Date.now()));
    }),
    bridge.onEvent('gen:open', ({ tabId, payload }) => onGen(tabId, payload as never)),
    bridge.onEvent('gen:update', ({ tabId, payload }) => onGen(tabId, payload as never)),
  ];
  return () => {
    for (const off of offs) off();
  };
}

/* E2E hook, on the same `?piE2E` opt-in the other stores use. */
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  (window as unknown as { __bg_gen?: () => typeof useBackgroundGen }).__bg_gen = () =>
    useBackgroundGen;
}
