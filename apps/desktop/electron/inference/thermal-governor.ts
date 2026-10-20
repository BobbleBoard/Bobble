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
import { INITIAL_PACE, nextPace, type PaceState, type ThermalReading } from '@bobble/inference';

export interface ThermalGovernorDeps {
  /** Low power is on. */
  readonly enabled: () => boolean;
  /** Something is working right now. */
  readonly busy: () => boolean;
  readonly read: () => Promise<ThermalReading | null>;
  readonly apply: (duty: number) => void;
  readonly log?: (line: string) => void;
  readonly everyMs?: number;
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
      const reading = await deps.read();
      if (reading === null) return;
      state = nextPace(state, reading);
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
