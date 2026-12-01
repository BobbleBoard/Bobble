/**
 * A TEST APP QUITS WHEN ITS DRIVER DIES.
 *
 * MEASURED 2026-12-01 01:27:59Z: the freeze guard SIGKILLed a probe script at 2% free.
 * Its app (Playwright had launched it) lived on with nobody driving it, and the
 * inference supervisor started the model again: three more kills in 13 s, the same at
 * 01:31:59, and the near-freezes of 11-30. The guard now takes the whole tree
 * (scripts/freeze-guard-procs.mjs), but a driver also dies in ways the guard never sees:
 * a crash, a `kill -9` by hand, a session that ends. So the app checks for itself.
 *
 * Driven means `PI_E2E=1` (what the probes set, and what background-mode.ts and
 * app-identity.ts already read) or `--remote-debugging-port=0`: Playwright's own
 * launch flag, a port it reads back from the app's output, which no person debugging
 * by hand would pick. A driven app remembers its parent; once the parent is gone (the
 * app is handed to launchd), it quits the ordinary way, so the quit-hold stops the
 * model server and every other child (main.ts `reapChildProcesses`), and exits outright
 * if that quit has not finished in `graceMs`.
 *
 * Electron-free: the rules are unit-tested with injected clocks and pids.
 */

export interface DriverWatchDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The value of `--remote-debugging-port`, or null when the switch is absent. */
  readonly debugPort: string | null;
  /** The parent's pid NOW (Node's `process.ppid` is read live). */
  readonly ppid: () => number;
  readonly quit: () => void;
  readonly exit: (code: number) => void;
  readonly log: (message: string) => void;
  readonly every?: (fn: () => void, ms: number) => () => void;
  readonly after?: (fn: () => void, ms: number) => void;
  readonly intervalMs?: number;
  readonly graceMs?: number;
}

/** How often the parent is checked. */
export const DRIVER_CHECK_MS = 2000;
/** How long the ordinary quit gets before the app exits outright. */
export const DRIVER_QUIT_GRACE_MS = 20_000;

export function isDriven(
  env: Readonly<Record<string, string | undefined>>,
  debugPort: string | null,
): boolean {
  return env.PI_E2E === '1' || debugPort === '0';
}

/** Start watching; the returned function stops it. A no-op when nothing drives the app. */
export function watchDriver(deps: DriverWatchDeps): () => void {
  if (!isDriven(deps.env, deps.debugPort)) return () => {};
  const driver = deps.ppid();
  // Started by launchd (Finder, `open`): there is no driver to outlive.
  if (driver <= 1) return () => {};
  const every =
    deps.every ??
    ((fn: () => void, ms: number) => {
      const t = setInterval(fn, ms);
      t.unref?.();
      return () => clearInterval(t);
    });
  const after = deps.after ?? ((fn: () => void, ms: number) => void setTimeout(fn, ms));
  let done = false;
  const stop = every(() => {
    if (done) return;
    const now = deps.ppid();
    if (now === driver) return;
    done = true;
    stop();
    deps.log(`driver ${driver} is gone (parent now ${now}): quitting`);
    deps.quit();
    after(() => {
      deps.log(`quit did not finish in ${deps.graceMs ?? DRIVER_QUIT_GRACE_MS} ms: exiting`);
      deps.exit(0);
    }, deps.graceMs ?? DRIVER_QUIT_GRACE_MS);
  }, deps.intervalMs ?? DRIVER_CHECK_MS);
  return () => {
    done = true;
    stop();
  };
}
