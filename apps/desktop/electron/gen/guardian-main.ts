/**
 * THE GUARDIAN, IN THE PROCESS THAT CAN ACT.
 *
 * packages/inference/src/guardian.ts decides; this file gives it eyes and hands:
 *
 *   EYES   a one-second reading of the OS's own memory numbers while heavy work
 *          runs (fifteen seconds when idle), each OS asked in its own language
 *          (guardian-probes.ts), and a quarter-second heartbeat on main's event
 *          loop — the app's own starvation, which is the pointer freezing
 *          measured from the inside.
 *   HANDS  `shed` cancels the running heavy generation with the reason the user
 *          will read; `hold` closes admission; `calm` reopens it and pumps the
 *          queue. Admission itself asks `fits` about the SPECIFIC job.
 *
 * It lives in main rather than the inference worker because the generation
 * queue lives here, and a verdict that has to cross a process boundary before
 * it can cancel anything is a verdict that arrives after the freeze.
 *
 * The user: "needs monitoring for cpu and mem pressure to ensure extremes like this
 * absolutely never happen". The two jetsam reports from the same day are in
 * /Library/Logs/DiagnosticReports; both name a 6 GB python worker.
 */
import { readFileSync } from 'node:fs';
import { totalmem } from 'node:os';
import {
  createGuardian,
  defaultReserveGB,
  fits,
  type Guardian,
  type GuardianLimits,
  type GuardianVerdict,
  HEARTBEAT_MS,
  limitsFor,
  type PowerMode,
  samplePressure,
} from '@bobble/inference';
import type { GenQueueControl } from './gen-manager';
import { guardianProbes, nodeGuardianHost } from './guardian-probes';
import { createPausables, type Pausable, type PausablesRegistry } from './pausables';

/**
 * THE MEMORY GUARD'S HANDS, shared by every heavy run in the app.
 *
 * The user (2026-09-16): "runs should be paused and even totally terminated if
 * pausing fails for some reason quickly … kernel level hangs are 100%
 * unacceptable." A uv generation worker, the ComfyUI server while a job is
 * in it, the 3D sidecar while a stage runs, a pi child mid-turn: each
 * registers here for the length of its run (see pausables.ts), and the
 * guardian's `pause` / `shed` reach them all — not only the queue's own jobs,
 * which was the gap the restart went through (a 3D stage ran outside the
 * queue, so the guardian sampled it at the idle cadence and could not shed).
 */
export const pausables: PausablesRegistry = createPausables();

/** Register a heavy run with the guard for as long as it runs. */
export function guardRun(entry: Pausable): () => void {
  return pausables.register(entry);
}

export interface GuardianMainOptions {
  /** The queue's levers — from `registerGenIpc`. */
  readonly queue: () => GenQueueControl | null;
  /** The user's power mode, read live so a change applies to the next reading. */
  readonly mode: () => PowerMode;
  /** The reserve the user named, if any; otherwise derived from the machine. */
  readonly reserveGB: () => number | undefined;
  /**
   * The memory guard's switch (Settings → Experimental). Off, the guard
   * neither pauses nor terminates a run: admission and the queue's own shed
   * behave as they did before the guard existed.
   */
  readonly guardEnabled?: () => boolean;
  /**
   * Unload the chat model. At the wall with nothing else to end, the model
   * itself is what the machine needs back; a turn that dies with a clear
   * error is better than a Mac that stops answering the trackpad.
   */
  readonly parkChatModel?: (reason: string) => Promise<unknown>;
  /**
   * Bring back the chat model the guardian parked, once the machine is calm
   * and nothing heavy is running. MEASURED (Qwen 3.8 27B, 2026-10-01): parked
   * three seconds after it loaded — the load's own page-in read as a stall at
   * 11% free — and never brought back: every message after it answered "fetch
   * failed" against a stopped server, with 79% of memory free.
   */
  readonly resumeChatModel?: () => Promise<unknown>;
  /**
   * Is someone using the chat right now (input within the idle window, or a
   * turn running)? While they are, "only N% of memory is free" alone does not
   * park the chat model: on a 24 GB Mac the 27B lives at that line, and
   * parking it between turns meant every turn reloaded it cold (17-26 s to the
   * first token) — the park/resume ping-pong the user ruled out (2026-10-09:
   * unload after five idle minutes instead, inference/idle-unload.ts). A real
   * thrash (swapping hard, the app stalling) or the system's own critical
   * pressure still parks it: the machine comes first.
   */
  readonly chatInUse?: () => boolean;
  /**
   * How long the chat model has been loaded and answering (ms), or undefined
   * when none is. A model's own load pages ~13 GB in: on a 24 GB Mac beside
   * Blender that reads as "swapping hard" for its first seconds. MEASURED
   * 2026-10-13 (FLIP Fluids run 11): the 27B parked ONE second after it
   * loaded and was woken ten seconds later by the send, a reload and a cold
   * prompt for nothing. Inside {@link LOAD_GRACE_MS} a swap reading alone
   * does not park it; the system's own critical pressure still does.
   */
  readonly chatReadyForMs?: () => number | undefined;
  /**
   * A chat model on its way into memory (inference/chat-load-pending.ts):
   * loading, asked for, or landed inside its settle window; null when none is.
   * No heavy job starts meanwhile — the reading cannot show memory a load has
   * not taken yet. MEASURED 2026-11-28: the 3D chain went in beside the 27B's
   * boot preload (11% free, both killed), and beside a 9B whose MLX weights
   * paged in after "ready" (21% free, swapping, the 3D job ended).
   */
  readonly chatLoading?: () => { readonly settling?: boolean } | null;
  /** Tell the app. Every change of verdict, and every shed. */
  readonly announce: (event: {
    verdict: GuardianVerdict;
    reason: string;
    memoryFree?: number;
    shed?: readonly string[];
    /** What was stopped in place (a pause), or let run again (a resume). */
    paused?: readonly string[];
    resumed?: readonly string[];
    queued?: number;
  }) => void;
  readonly log?: (line: string) => void;
}

export interface GuardianMain {
  /** Admission: may a heavy job of this footprint start right now? */
  /** `measuredPeak`: the footprint is a job's measured peak — admitted on it
   * alone, without headroom or the reserve, but only if it leaves the level
   * above the pause line at that peak (the 3D chain; see `fits`). An admitted
   * job's `reason` carries the numbers it was admitted on. */
  readonly admit: (
    footprintGB?: number,
    opts?: { readonly measuredPeak?: boolean },
  ) => { ok: boolean; reason?: string; never?: boolean };
  readonly verdict: () => GuardianVerdict;
  readonly stop: () => void;
  /** For diagnostics and the probe: the last reading's free fraction. */
  readonly memoryFree: () => number | undefined;
  /**
   * Take a reading NOW rather than at the next tick — the idle cadence is 15 s,
   * and a chat model parked to make room (make-room.ts) gives its memory back
   * in one; the queue's next look must see it.
   */
  readonly refresh: () => Promise<GuardianVerdict>;
}

const TOTAL_GB = totalmem() / 1024 ** 3;

/** How long a freshly loaded chat model is not parked for swapping alone. */
export const LOAD_GRACE_MS = 90_000;

/**
 * THE PROBE'S LIVE SEAM. `PI_GUARDIAN_PROBE_FILE` names a JSON file read on
 * every reading — `{ "shedFree": 0.99, "thrash": true }` makes an ordinary
 * reading shed AND count as a thrash (which may park a chat model in use), and
 * an empty `{}` lets the machine calm again. The env seams below are fixed for
 * the run; this one changes mid-turn, which is what a park BETWEEN a turn's
 * steps needs (park-midturn-probe.mjs). Absent or unreadable: nothing.
 */
function probeOverrides(): { shedFree?: number; thrash?: boolean } {
  const file = process.env.PI_GUARDIAN_PROBE_FILE;
  if (file === undefined || file === '') return {};
  try {
    const o = JSON.parse(readFileSync(file, 'utf8')) as { shedFree?: unknown; thrash?: unknown };
    return {
      ...(typeof o.shedFree === 'number' && o.shedFree > 0 ? { shedFree: o.shedFree } : {}),
      ...(o.thrash === true ? { thrash: true } : {}),
    };
  } catch {
    return {};
  }
}

export function startGuardian(opts: GuardianMainOptions): GuardianMain {
  const log = opts.log ?? ((line: string) => console.log(`[pi-guardian] ${line}`));
  /*
   * THE MACHINE, AS ITS OWN OS DESCRIBES IT. This handed every OS `free: 0`
   * and a readFile that read nothing; macOS never looks at either, but off
   * macOS "0 bytes free" read as critical and every reading shed (XP-01).
   */
  const host = nodeGuardianHost();

  let lastVerdict: GuardianVerdict = 'calm';
  let lastReason = '';
  /** The chat model is parked because THIS parked it (not a generation making room). */
  let parkedChat = false;

  const currentLimits = (): GuardianLimits => {
    const limits = limitsFor(opts.mode());
    /*
     * THE PROBE'S SEAM. The shed path — reading → verdict → cancel → the
     * banner — cannot be exercised for real without doing to the machine the
     * thing it exists to prevent. Raising the free-memory lines from the
     * environment makes an ordinary reading cross them, so a probe can watch
     * a job stop with the reason attached on a machine that is perfectly fine.
     */
    const shed = Number(process.env.PI_GUARDIAN_SHED_FREE);
    const hold = Number(process.env.PI_GUARDIAN_HOLD_FREE);
    const pause = Number(process.env.PI_GUARDIAN_PAUSE_FREE);
    const live = probeOverrides();
    return {
      ...limits,
      ...(live.shedFree !== undefined ? { shedFree: live.shedFree } : {}),
      ...(Number.isFinite(shed) && shed > 0 ? { shedFree: shed } : {}),
      ...(Number.isFinite(hold) && hold > 0 ? { holdFree: hold } : {}),
      ...(Number.isFinite(pause) && pause > 0 ? { pauseFree: pause } : {}),
    };
  };

  const guardian: Guardian = createGuardian({
    sample: () => samplePressure(guardianProbes(host)),
    // Heavy work anywhere in the app, not only the queue's own jobs.
    busy: () => opts.queue()?.running() === true || pausables.active(),
    limits: currentLimits,
    onVerdict: (verdict, reason, reading) => {
      const changed = verdict !== lastVerdict || reason !== lastReason;
      const wasPaused = lastVerdict === 'pause';
      lastVerdict = verdict;
      lastReason = reason;
      const q = opts.queue();
      const guard = opts.guardEnabled?.() !== false;
      if (verdict === 'shed') {
        /*
         * THE ONE MOMENT THIS FILE EXISTS FOR. End the heavy work now, with the
         * reason attached, and say so. The queue's own jobs are cancelled
         * through the queue (their bookkeeping ends cleanly); every other
         * registered run is ended through its own cancel and then the signal.
         * Then the reading changes on its own and the guardian settles into a
         * hold that lifts when the machine has stayed calm — nothing here
         * retries the job; the person decides that.
         */
        const why = `Stopped to keep your Mac responsive — ${reason}`;
        const stopped = q?.shedRunning(why) ?? [];
        if (stopped.length > 0) log(`SHED ${stopped.join(', ')}: ${reason}`);
        if (guard) {
          void pausables.terminateAll(why).then((ended) => {
            if (ended.length > 0) log(`TERMINATED ${ended.join(', ')}: ${reason}`);
            /*
             * THE PAUSE ENDS WITH THE SHED. What was ended is gone; what was
             * only paused (the chat) runs again on the memory that came back
             * — and the registry's "paused" is cleared, or the NEXT run to
             * register would be stopped on arrival and never continued.
             * MEASURED: a CubePart stage sat in ps state T for eighteen
             * minutes after a shed, because the verdict went pause → shed →
             * calm and only pause → calm resumed anything.
             */
            const resumed = pausables.resumeAll();
            if (resumed.length > 0) log(`RESUME ${resumed.join(', ')} after the shed`);
            // Nothing heavy to end but the machine is still at the wall: the
            // chat model is the load, and it goes rather than the Mac.
            // A thrash (swapping, the app stalling) or the system's own critical
            // verdict is real; anything else is memory being full, which the
            // 27B is by itself on this Mac.
            const memoryOnly =
              !/swapping|stalled|critical/.test(reason) && probeOverrides().thrash !== true;
            const readyFor = opts.chatReadyForMs?.();
            const settling =
              readyFor !== undefined && readyFor < LOAD_GRACE_MS && !/critical/.test(reason);
            if (
              stopped.length === 0 &&
              ended.length === 0 &&
              opts.parkChatModel !== undefined &&
              settling
            ) {
              log(
                `KEEP the chat model (loaded ${Math.round(readyFor / 1000)}s ago — its own load reads as swapping): ${reason}`,
              );
            } else if (
              stopped.length === 0 &&
              ended.length === 0 &&
              opts.parkChatModel !== undefined &&
              memoryOnly &&
              opts.chatInUse?.() === true
            ) {
              log(`KEEP the chat model (in use; memory alone, no thrash): ${reason}`);
            } else if (
              stopped.length === 0 &&
              ended.length === 0 &&
              opts.parkChatModel !== undefined
            ) {
              log(`PARK the chat model: ${reason}`);
              void opts.parkChatModel(why).then((r) => {
                if ((r as { ok?: boolean } | undefined)?.ok === true) parkedChat = true;
              });
            }
          });
        }
        opts.announce({
          verdict,
          reason,
          ...(reading.memoryFree !== undefined ? { memoryFree: reading.memoryFree } : {}),
          shed: stopped,
        });
        return;
      }
      if (verdict === 'pause' && guard) {
        /*
         * A CHAT ALONE IS NOT PAUSED. With nothing heavy running, the memory
         * the machine is short of is the chat model's own, and stopping the pi
         * child frees none of it — it only freezes the turn. MEASURED (Qwen 3.8
         * 27B on this 24 GB Mac, idle-unload probe): free memory sits at 13-15%
         * with the model loaded, every turn paused, the first token took 87 s,
         * and twenty paused readings escalated to parking the model between
         * turns. The chat is paused only beside a heavy run, which is what the
         * pause is for; an idle model is unloaded on its own (idle-unload.ts).
         */
        const heavy = q?.running() === true || pausables.active();
        if (!heavy) {
          if (changed) log(`HOLD (nothing heavy to pause; the chat runs on): ${reason}`);
          return;
        }
        // Stop every heavy run in place. Idempotent: a run already stopped
        // stays stopped; one registered since is stopped now.
        const paused = pausables.pauseAll(reason);
        if (paused.length > 0) log(`PAUSE ${paused.join(', ')}: ${reason}`);
        if (changed) {
          opts.announce({
            verdict,
            reason,
            ...(reading.memoryFree !== undefined ? { memoryFree: reading.memoryFree } : {}),
            paused: pausables.list().map((e) => e.label),
            queued: q?.queued() ?? 0,
          });
        }
        return;
      }
      if ((wasPaused || pausables.paused()) && verdict !== 'pause') {
        // The machine has breathed: let the stopped runs go on. Checked
        // against the registry too, not only the last verdict — a pause
        // must never outlive the reading that caused it.
        const resumed = pausables.resumeAll();
        if (resumed.length > 0) log(`RESUME ${resumed.join(', ')}: ${reason}`);
        opts.announce({
          verdict,
          reason,
          ...(reading.memoryFree !== undefined ? { memoryFree: reading.memoryFree } : {}),
          resumed,
          queued: q?.queued() ?? 0,
        });
        if (verdict === 'calm') q?.reconsider();
        return;
      }
      if (changed) {
        log(`${verdict}: ${reason}`);
        opts.announce({
          verdict,
          reason,
          ...(reading.memoryFree !== undefined ? { memoryFree: reading.memoryFree } : {}),
          // SEEN: "Waiting to generate — 11% of memory is free" over a chat with
          // nothing queued. A hold is the machine's state; the banner is for the
          // person waiting on a job, and only makes sense when one is waiting.
          queued: q?.queued() ?? 0,
        });
      }
      // Breathing again: a job held at admission should not wait for the next
      // unrelated queue event to find out.
      if (verdict === 'calm') q?.reconsider();
      // …and the chat model this parked comes back, unless a generation runs.
      if (verdict === 'calm' && parkedChat && q?.running() !== true && !pausables.active()) {
        parkedChat = false;
        log(`RESUME the chat model: ${reason}`);
        void opts.resumeChatModel?.();
      }
    },
  });

  /*
   * THE HEARTBEAT. A timer that should fire every 250 ms and fires late is the
   * main thread not getting scheduled — the OS thrashing, felt from inside the
   * app. Lateness is what is measured, not duration: `setInterval` drift is
   * exactly "how long was the machine unable to run this process".
   */
  let expected = Date.now() + HEARTBEAT_MS;
  const beat = setInterval(() => {
    const now = Date.now();
    const late = Math.max(0, now - expected);
    expected = now + HEARTBEAT_MS;
    guardian.heartbeat(late);
  }, HEARTBEAT_MS);
  beat.unref?.();

  guardian.start();

  return {
    admit: (footprintGB, how) => {
      const verdict = guardian.verdict();
      const measuredPeak = how?.measuredPeak === true;
      const reading = guardian.last();
      /*
       * WHICH NUMBER. Every job of known size is admitted on `memoryAvailable`
       * (total less app + wired + compressed) where the platform says it, not
       * on `kern.memorystatus_level`, which counts memory the kernel could
       * compress or swap as free. MEASURED 2026-11-29 (24 GB M5 Pro,
       * SenseNova-Loop 9B on mlx-lm resident and idle): level 80%, available
       * 34%. A Qwen-Image 2.1 Turbo picture (7 GB → 9.05 GB with headroom, plus
       * the 4 GB reserve) was admitted on the level beside it; the compressor
       * grew 0.9 → 10.2 GB and the Mac wrote ~1.2 GB to swap (up to 43.6k
       * swapouts/s). On available it is held and the idle model parked
       * (make-room). The 3D chain's measured peak moved first (bebc06a9).
       *
       * The derived reserve was there because the level is optimistic, so on
       * available it is dropped — otherwise a busy Mac with no chat model to
       * park would hold a picture for good (11.8 GB available, 13 GB asked). A
       * reserve the person set in Settings stays: that is their call. Where a
       * platform cannot say what is available, the level and the reserve
       * stand as before.
       */
      const onAvailable = reading?.memoryAvailable !== undefined;
      const reserveGB = measuredPeak
        ? 0
        : onAvailable
          ? (opts.reserveGB() ?? 0)
          : (opts.reserveGB() ?? defaultReserveGB(TOTAL_GB));
      // A job that could not fit on this Mac at all is refused before any
      // reading is consulted — that answer does not depend on one.
      if (footprintGB !== undefined) {
        const ever = fits({
          footprintGB,
          totalGB: TOTAL_GB,
          freeFraction: undefined,
          reserveGB,
          measuredPeak,
        });
        if (ever.never === true) return { ok: false, reason: ever.reason, never: true };
      }
      // At the wall nothing starts, whatever its size — and nothing while
      // what is running is stopped in place.
      if (verdict === 'shed' || verdict === 'pause') return { ok: false, reason: lastReason };
      // A chat model on its way in: nothing heavy starts until it has landed
      // and settled; the next reading then holds it.
      const loading = opts.chatLoading?.() ?? null;
      if (loading !== null) {
        return {
          ok: false,
          reason:
            loading.settling === true
              ? 'the chat model has just loaded — waiting a moment for its memory to settle'
              : 'the chat model is loading — waiting for it to finish',
        };
      }
      // A job of unknown size is admitted only on a calm machine; one of known
      // size is admitted on the numbers, which is what makes a hold
      // proportionate — small things still go through.
      if (footprintGB === undefined) {
        return verdict === 'calm' ? { ok: true } : { ok: false, reason: lastReason };
      }
      const freeFraction = onAvailable ? reading?.memoryAvailable : reading?.memoryFree;
      /*
       * A MEASURED PEAK IS ADMITTED OFF THE PAUSE LINE. It comes with no
       * reserve on available, so "fits" alone meant "lands on the line the
       * guardian pauses at" — the 3D chain beside an idle Spark 4B was
       * admitted at 50% and stopped twice for the pressure its own peak made
       * (see `fits`). The level the guardian judges by, less the peak, must
       * stay above that line; otherwise the job waits and the room keeper
       * parks the chat model for it.
       */
      const level = measuredPeak ? reading?.memoryFree : undefined;
      const fit = fits({
        footprintGB,
        totalGB: TOTAL_GB,
        freeFraction,
        reserveGB,
        measuredPeak,
        ...(level !== undefined ? { level, pauseLine: currentLimits().pauseRoomFree } : {}),
      });
      if (fit.ok) return { ok: true, reason: fit.reason };
      return { ok: false, reason: fit.reason, ...(fit.never === true ? { never: true } : {}) };
    },
    verdict: () => guardian.verdict(),
    refresh: () => guardian.poke(),
    stop: () => {
      clearInterval(beat);
      guardian.stop();
    },
    memoryFree: () => guardian.last()?.memoryFree,
  };
}
