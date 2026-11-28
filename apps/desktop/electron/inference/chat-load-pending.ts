/**
 * IS A CHAT MODEL ON ITS WAY INTO MEMORY?
 *
 * The memory guard admits a heavy job on what is free right now, and a chat
 * model that is loading has not taken its memory yet. MEASURED 2026-11-28 on
 * a 24 GB M5 Pro:
 *
 *   - the 3D chain at 512 (8.4 GB) went in at 50% free while the boot preload
 *     was bringing up the 27B; the Mac hit 11% and the freeze guard killed both;
 *   - counting the load's estimate did not save it either: beside SenseNova-Loop
 *     9B (estimated 9.2 GB, admitted with ~1.4 GB to spare) the two page-ins
 *     together hit 21% free and swapping, and the guardian ended the 3D job.
 *     And an MLX server reports READY two seconds after launch — its weights
 *     page in on the first request (the app's warm-up), AFTER "ready".
 *
 * So a heavy job does not start while a chat model is coming up, nor for a
 * short settle after it lands; then it is admitted on a reading that holds the
 * model, and a job that does not fit beside it parks it (make-room).
 *
 * Coming up: the supervisor says `starting`; or main has asked for a start, a
 * resume or a relaunch that has not been answered (a download is not memory);
 * or a load landed less than {@link CHAT_LOAD_SETTLE_MS} ago. A model served by
 * another computer (`remote:`) takes nothing here.
 */
import type { LlmStatus } from '../ipc-contract';

/** How long after a chat model lands its memory is still arriving (MLX pages in on the warm-up). */
export const CHAT_LOAD_SETTLE_MS = 30_000;

export interface PendingChatLoad {
  /** The model coming up, when known — for the reason line and the log. */
  readonly modelId?: string;
  /** Landed, but inside the settle window. */
  readonly settling?: boolean;
}

export function pendingChatLoad(
  status: LlmStatus | null,
  /** Start/resume/relaunch requests main has sent the supervisor and not heard back on. */
  loadsInFlight: number,
  /** When the last load landed (ms), if one has. */
  landedAt: number | undefined,
  now: number,
  settleMs: number = CHAT_LOAD_SETTLE_MS,
): PendingChatLoad | null {
  const remote = (id: string | undefined): boolean => id?.startsWith('remote:') === true;
  if (status?.phase === 'starting') {
    const id = status.loading?.modelId;
    if (remote(id)) return null;
    return id !== undefined ? { modelId: id } : {};
  }
  const id = status?.model?.id;
  if (remote(id)) return null;
  if (loadsInFlight > 0 && status?.phase !== 'downloading') {
    return id !== undefined ? { modelId: id } : {};
  }
  if (
    landedAt !== undefined &&
    now - landedAt < settleMs &&
    status?.phase === 'ready' &&
    status.parked === undefined
  ) {
    return { ...(id !== undefined ? { modelId: id } : {}), settling: true };
  }
  return null;
}
