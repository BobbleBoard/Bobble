/**
 * "BOBBLE IS WORKING" ON DISK, FOR THE INSTALLER (the user, 2026-10-19: a local
 * install quit Bobble in the middle of their Wordle run, and the chat simply
 * stopped).
 *
 * `scripts/ship-local.sh` quits a running Bobble before replacing it. It now
 * reads this file first and waits while it says a turn, a background run or a
 * generation is under way. The file carries the pid, so one left behind by a
 * crash is recognisably stale.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export interface BusyMarkerOptions {
  /** What is running right now; empty when idle. */
  readonly working: () => readonly string[];
  readonly file?: string;
  readonly everyMs?: number;
}

export function busyMarkerPath(home: string = homedir()): string {
  return path.join(home, '.bobble', 'busy.json');
}

/** Keep the marker in step with `working()`; returns a stop function. */
export function startBusyMarker(opts: BusyMarkerOptions): () => void {
  const file = opts.file ?? busyMarkerPath();
  let wrote = false;
  const tick = (): void => {
    try {
      const working = opts.working();
      if (working.length > 0) {
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify({ pid: process.pid, working, at: Date.now() }));
        wrote = true;
      } else if (wrote) {
        rmSync(file, { force: true });
        wrote = false;
      }
    } catch {
      // A marker that cannot be written only means the installer cannot wait.
    }
  };
  tick();
  const timer = setInterval(tick, opts.everyMs ?? 2_000);
  timer.unref?.();
  return () => {
    clearInterval(timer);
    try {
      rmSync(file, { force: true });
    } catch {
      // Nothing to clean.
    }
  };
}
