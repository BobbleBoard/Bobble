/**
 * THE 3D ENGINE'S JOBS AT THE MEMORY GUARD'S DOOR — WITH THE CHAT MODEL COUNTED.
 *
 * The engine's stages run outside gen-manager's queue, so they wait at the door
 * here: ask the guardian whether the job's footprint fits, look again each
 * second, and give up after a while with the guardian's own reason.
 *
 * MEASURED 2026-11-28 (24 GB M5 Pro, the app as it starts): the boot preload
 * brings the 27B up (~16.7 GB) while the studio is opened, the 3D chain at 512
 * (8.4 GB measured peak) went in at 50% free beside the load, and the two took
 * the Mac to 11% — the freeze guard killed the chat server, the 3D worker and
 * the probe. Two things change here, both the picture queue's rules already
 * (gen/make-room.ts):
 *
 *   WAITED   nothing heavy starts while a chat model is loading or settling
 *            (guardian-main's `chatLoading`); the job waits it out rather than
 *            being refused after the usual twenty seconds, then is admitted on
 *            a reading that holds the model.
 *   ROOM     when the job does not fit beside the chat model, the chat model —
 *            idle while the person is in the studio — is parked for it (never
 *            mid-request) and brought back when the last 3D job ends. On this
 *            Mac the 27B and the 512 chain never fit together; without this the
 *            job could only be refused.
 *
 * Pure: every side effect is a dependency, so the choreography is tested
 * without a guardian, a sidecar or a model.
 */
import { createRoomKeeper, type RoomDeps, type RoomKeeper } from '../gen/make-room';

export type AdmitVerdict = { ok: boolean; reason?: string; never?: boolean };
export type AdmitFn = (
  footprintGB?: number,
  opts?: { readonly measuredPeak?: boolean },
) => AdmitVerdict;

export interface Gen3dRoomDeps {
  readonly park: RoomDeps['park'];
  readonly resume: RoomDeps['resume'];
  /** Other heavy work that the chat must not come back under (the picture queue). */
  readonly busyElsewhere?: () => boolean;
}

export interface Gen3dAdmissionDeps {
  readonly admit: AdmitFn;
  /** A fresh pressure reading (the guardian's idle cadence is 15 s). */
  readonly refresh?: () => Promise<unknown>;
  /**
   * What idles beside the job and would come back on its own — the decision
   * model (gen/decision-model.ts) — let go once, before the first look, and
   * kept away until the job ends.
   */
  readonly letGo?: () => Promise<unknown>;
  /** Make room by parking the chat model; absent, jobs only wait. */
  readonly room?: Gen3dRoomDeps;
  /** A chat model loading or about to (llm-main `chatLoadPending`). */
  readonly chatComingUp?: () => boolean;
  /** The reason a job is waiting, or null once it is not — for the studio. */
  readonly onWait?: (reason: string | null) => void;
  readonly log?: (message: string, extra?: Record<string, unknown>) => void;
  /** How long a job waits for memory once nothing is loading. */
  readonly waitMs?: number;
  /** The most a job waits while a chat model is still loading. */
  readonly loadWaitMs?: number;
  readonly pollMs?: number;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  /** For the room keeper's timers (tests). */
  readonly setTimeout?: typeof globalThis.setTimeout;
  readonly clearTimeout?: typeof globalThis.clearTimeout;
}

export type Admission =
  | { readonly ok: true; readonly release: () => void }
  | { readonly ok: false; readonly reason?: string; readonly never?: boolean };

export interface Gen3dAdmission {
  admit(footprintGB: number, how?: { readonly measuredPeak?: boolean }): Promise<Admission>;
  /** A 3D job is running or waiting at the door — the chat must not come back. */
  busy(): boolean;
  dispose(): void;
}

/** How long a stage waits at the door for memory to come back before it is
 * refused. The seconds after a big stage ends are the common case: its worker
 * is gone but the kernel is still reclaiming (MEASURED, motion right after a
 * part split: "needs about 12.5 GB and only 13.9 GB is available" — twenty
 * seconds later there was plenty). A job that could never fit is refused at
 * once. */
export const ADMISSION_WAIT_MS = 20_000;
/** A chat model's load, waited out: the renderer gives one five minutes too. */
export const CHAT_LOAD_WAIT_MS = 300_000;
const POLL_MS = 1_000;

export function createGen3dAdmission(deps: Gen3dAdmissionDeps): Gen3dAdmission {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const waitMs = deps.waitMs ?? ADMISSION_WAIT_MS;
  const loadWaitMs = deps.loadWaitMs ?? CHAT_LOAD_WAIT_MS;
  const pollMs = deps.pollMs ?? POLL_MS;
  const log = deps.log ?? (() => {});
  /** Jobs admitted and not yet ended, and jobs waiting at the door. */
  const running = new Set<string>();
  const waiting = new Set<string>();
  let seq = 0;
  const busy = (): boolean =>
    running.size > 0 || waiting.size > 0 || deps.room?.busyElsewhere?.() === true;

  const keeper: RoomKeeper | null =
    deps.room === undefined
      ? null
      : createRoomKeeper({
          park: deps.room.park,
          resume: deps.room.resume,
          // The door looks again every second; one fresh reading is enough here.
          reconsider: async () => {
            await deps.refresh?.().catch(() => undefined);
          },
          busy,
          // The memory leaves with the server's process over a second or two,
          // and the door's own look is once a second: six seconds, as for pictures.
          graceMs: 6_000,
          log: (message, extra) => log(`make room: ${message}`, extra),
          ...(deps.setTimeout !== undefined ? { setTimeout: deps.setTimeout } : {}),
          ...(deps.clearTimeout !== undefined ? { clearTimeout: deps.clearTimeout } : {}),
        });

  const admitted = (id: string): Admission => {
    waiting.delete(id);
    running.add(id);
    keeper?.started(id);
    let released = false;
    return {
      ok: true,
      release: () => {
        if (released) return;
        released = true;
        running.delete(id);
        keeper?.finished(id);
      },
    };
  };

  return {
    async admit(footprintGB, how) {
      const id = `gen3d-admit:${++seq}`;
      // Counted as waiting from the start, so what is let go stays away.
      waiting.add(id);
      await deps.letGo?.().catch(() => undefined);
      // A current reading, not the guardian's idle cadence (15 s): SEEN
      // 2026-11-28, a first look on a stale reading is how a job got in
      // beside a chat model that had started loading since.
      await deps.refresh?.().catch(() => undefined);
      let verdict = deps.admit(footprintGB, how);
      if (verdict.ok) {
        // The numbers it went in on, for the stop that may follow.
        log('admitted', { footprintGB, on: verdict.reason });
        return admitted(id);
      }
      if (verdict.never === true) {
        waiting.delete(id);
        return { ok: false, reason: verdict.reason, never: true };
      }
      // The keeper hears of the hold only once it is about ROOM: while a chat
      // model is loading or settling it cannot be parked, and parking one that
      // has just landed — for a job that may fit beside it — costs a reload.
      let told = false;
      const tell = (): void => {
        if (told || deps.chatComingUp?.() === true) return;
        told = true;
        keeper?.held(id);
      };
      tell();
      const start = now();
      let deadline = start + waitMs;
      try {
        for (;;) {
          deps.onWait?.(verdict.reason ?? 'waiting for memory');
          if (now() >= deadline) {
            // A chat model still loading is waited out, not held against the job.
            if (deps.chatComingUp?.() === true && now() < start + loadWaitMs) {
              deadline = now() + waitMs;
            } else {
              break;
            }
          }
          await sleep(pollMs);
          await deps.refresh?.().catch(() => undefined);
          verdict = deps.admit(footprintGB, how);
          if (verdict.ok) {
            log('admitted after a wait', {
              seconds: Math.round((now() - start) / 1000),
              footprintGB,
              on: verdict.reason,
            });
            return admitted(id);
          }
          if (verdict.never === true) break;
          tell();
        }
        waiting.delete(id);
        keeper?.finished(id);
        return {
          ok: false,
          ...(verdict.reason !== undefined ? { reason: verdict.reason } : {}),
          ...(verdict.never === true ? { never: true } : {}),
        };
      } finally {
        if (waiting.size === 0) deps.onWait?.(null);
      }
    },
    busy,
    dispose() {
      keeper?.dispose();
    },
  };
}
