/**
 * LOW POWER, STEERED BY THE FANS — main's half (the user, 2026-10-20: "fans
 * shouldn't be spinning it's low power mode").
 *
 * While low power is on and something is working (a chat turn, a background
 * run, a generation), read the fans every few seconds through `pi-mac
 * --thermal`, let thermal-pace.ts decide the share, and hand it to the
 * inference supervisor's pacer. Idle, or any other mode: the share is 1 and the
 * server is never touched. What was learned (the quiet ceiling) is kept for
 * the next turn, so only the first one of a session finds it.
 */
import { execFile } from 'node:child_process';
import {
  INITIAL_PACE,
  nextPace,
  type PaceState,
  speedFloor,
  type ThermalReading,
} from '@bobble/inference';

export interface ThermalGovernorDeps {
  /** Low power is on. */
  readonly enabled: () => boolean;
  /** Something is working right now. */
  readonly busy: () => boolean;
  readonly read: () => Promise<ThermalReading | null>;
  readonly apply: (duty: number) => void;
  readonly log?: (line: string) => void;
  readonly everyMs?: number;
  /**
   * The running model's last measured decode speed, tok/s (the server's own
   * timings), or null. A paused server's clock runs on while it rests, so this
   * is its unpaced speed times the share it ran at — which is how the
   * governor learns the speed floor (thermal-pace.ts speedFloor).
   */
  readonly tps?: () => number | null;
}

/** `pi-mac --thermal` → the fastest fan and the OS thermal state, or null. */
export function thermalReader(helperPath: string): () => Promise<ThermalReading | null> {
  return () =>
    new Promise((resolve) => {
      execFile(helperPath, ['--thermal'], { timeout: 2_000 }, (err, stdout) => {
        if (err !== null) return resolve(null);
        try {
          const j = JSON.parse(String(stdout)) as {
            fans?: number[];
            fanMin?: number;
            thermalState?: number;
          };
          resolve({
            fanRpm: Math.max(0, ...(j.fans ?? [])),
            thermalState: typeof j.thermalState === 'number' ? j.thermalState : 0,
            ...(typeof j.fanMin === 'number' ? { fanMin: j.fanMin } : {}),
          });
        } catch {
          resolve(null);
        }
      });
    });
}

export function startThermalGovernor(deps: ThermalGovernorDeps): () => void {
  let state: PaceState = INITIAL_PACE;
  let applied = 1;
  /* The unpaced speed, learned from each new reading of the last reply's
     tok/s over the share it ran at; null until a reply has been measured. */
  let lastTps: number | null = null;
  let unpaced: number | null = null;
  let inFlight = false;
  const log = deps.log ?? (() => {});

  const tick = async (): Promise<void> => {
    if (inFlight) return;
    inFlight = true;
    try {
      if (!deps.enabled() || !deps.busy()) {
        if (applied !== 1) {
          deps.apply(1);
          applied = 1;
          log('pace released (idle or not low power)');
        }
        return;
      }
      const tps = deps.tps?.() ?? null;
      if (tps !== null && tps > 0 && tps !== lastTps) {
        lastTps = tps;
        unpaced = tps / Math.max(0.05, applied);
      }
      const reading = await deps.read();
      if (reading === null) return;
      state = nextPace({ ...state, floor: speedFloor(unpaced) }, reading);
      if (state.duty !== applied) {
        log(
          `pace ${state.duty.toFixed(2)} (fans ${Math.round(reading.fanRpm)} rpm, ceiling ${state.ceiling.toFixed(2)})`,
        );
      }
      // Every tick while working: a relaunched server starts unpaced, and the
      // supervisor ignores a share it already has.
      deps.apply(state.duty);
      applied = state.duty;
    } finally {
      inFlight = false;
    }
  };

  const timer = setInterval(() => void tick(), deps.everyMs ?? 3_000);
  timer.unref?.();
  void tick();
  return () => {
    clearInterval(timer);
    if (applied !== 1) deps.apply(1);
  };
}
