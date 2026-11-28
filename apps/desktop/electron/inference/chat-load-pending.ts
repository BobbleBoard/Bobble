/**
 * IS A CHAT MODEL ABOUT TO TAKE MEMORY THE READING CANNOT SHOW YET?
 *
 * The memory guard admits a heavy job on what is free right now. A chat model
 * that is loading has not taken its memory yet, so a job admitted in those
 * seconds is admitted on a number that is about to be wrong. MEASURED
 * 2026-11-28 (24 GB M5 Pro): the 3D chain at 512 (8.4 GB) went in at 50% free
 * while the app's boot preload was bringing up the 27B (~16.7 GB); the Mac hit
 * 11% free and the freeze guard killed the chat server, the 3D worker and the
 * probe that started them.
 *
 * A load is pending when the supervisor says `starting` (its status carries
 * the launch's estimate), or when main has asked for a start or a resume that
 * has not been answered: a start the supervisor has not reported yet is of
 * unknown size, and a resume brings back the parked model, whose size its own
 * last launch said. A download is not memory, so `downloading` is not pending.
 *
 * `null`: nothing is coming. `{ gb }`: this much more is coming. `{}`: something
 * is coming and its size is not known — the admission waits for it to land.
 */
import type { LlmStatus } from '../ipc-contract';

export interface PendingChatLoad {
  readonly gb?: number;
  /** The model coming up, when known — for the log line. */
  readonly modelId?: string;
}

export function pendingChatLoad(
  status: LlmStatus | null,
  /** Start/resume requests main has sent the supervisor and not heard back on. */
  loadsInFlight: number,
  /** The last launch estimate per model id (from `loading.estimatedGB`). */
  estimates: ReadonlyMap<string, number>,
): PendingChatLoad | null {
  if (status?.phase === 'starting') {
    const l = status.loading;
    const gb = l?.estimatedGB ?? (l !== undefined ? estimates.get(l.modelId) : undefined);
    return {
      ...(gb !== undefined ? { gb } : {}),
      ...(l !== undefined ? { modelId: l.modelId } : {}),
    };
  }
  if (loadsInFlight <= 0 || status?.phase === 'downloading') return null;
  const id = status?.model?.id;
  // A resume brings back the parked model. Anything else asked for while a
  // model is up is a switch or a relaunch (a no-op is answered at once), so
  // its size is not known until the supervisor reports the launch.
  const gb = status?.parked !== undefined && id !== undefined ? estimates.get(id) : undefined;
  return { ...(gb !== undefined ? { gb } : {}), ...(id !== undefined ? { modelId: id } : {}) };
}
