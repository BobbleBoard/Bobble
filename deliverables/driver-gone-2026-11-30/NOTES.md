# A test app outlived its driver (fixed 2026-11-30, `56824185`)

## What happened

The freeze guard's log, 2026-12-01 (UTC):

```
01:27:59.955Z KILL model servers:72521 probe scripts:70355 — only 2% of memory free (swap 48379/s …)
01:28:03.374Z KILL model servers:72755 — only 6% of memory free (swap 52067/s …)
01:28:07.416Z KILL model servers:73046 — only 5% of memory free …
01:28:12.435Z KILL model servers:73253 — only 6% of memory free …
01:31:59.801Z KILL model servers:87329 … (and three more by 01:32:13)
```

The guard killed a probe script and its model server, but not the probe's app. The app
ran from a worktree (`.claude/worktrees/<name>/node_modules/.pnpm/electron@…`). The guard's
"test apps" pattern only matched the main checkout's `OSS-harness/node_modules/…`, so no
guard kill had ever taken a worktree's app. With nobody driving it, the app's inference
supervisor started the model again, and the guard had to kill it three more times in 13 s.
This caused the near-freezes of 11-30, and one of them ended gen-queue's first seam-split
run.

## The fix

- **The guard** (`scripts/freeze-guard-procs.mjs`, the pure rules, 9 tests):
  - "Test apps" now matches the main checkout, any worktree and `apps/desktop/release`.
  - A kill takes everything under each workload it ends, read from one `ps` snapshot.
    Every process on the list is stopped before any is killed, so nothing can start a model
    in between.
  - The never-touch rules apply to those processes too: the guard itself, lock wrappers,
    macOS daemons, the agent host and its sessions, and the person's installed apps.
- **The app** (`electron/driver-watch.ts`, 7 tests):
  - It counts as driven when `PI_E2E=1` is set, or when launched with Playwright's
    `--remote-debugging-port=0`.
  - A driven app remembers its parent. Once the parent is gone, the app quits the ordinary
    way: the quit-hold stops the model server and every other child.
  - If that quit hasn't finished after 20 s, the app exits outright.
  - This also covers a driver that dies without the guard: a crash, or a `kill -9` by hand.

## Reproduction (`apps/desktop/tests/e2e/driver-gone-probe.mjs`, no model)

The probe works in four steps:
1. A driver process launches the app through the shared harness, from the `ship-1130`
   worktree.
2. The runner reads the process table the way the guard does.
3. The runner SIGKILLs the driver.
4. The runner watches the app's main process for 30 s.

| Build | Guard dry run would take | App after the driver is killed |
|---|---|---|
| 11-30 ship (`d2a95092`) | driver as "probe scripts", app as "test apps" (the old pattern: not the app) | **alive for the full 30 s**, parent launchd (`result-before.json`) |
| `56824185` | the same | **gone after 0.5 s** (`result-after.json`) |
| `56824185`, life log on | the same | gone after 0.5 s. The log reads `driver 94601 is gone (parent now 1): quitting`, then `before-quit` from the watch's timer, `quit code 0`, `process exit 0` (`result-after-lifelog.json`) |

The guard's old and new patterns, checked on this worktree app's command line: old
`false`, new `true`.

## Not covered

- **No model was loaded.** The reproduction ran with the heavy slot held by another
  session's VM boot. That the quit stops a model server rests on the existing quit-hold
  (`reapChildProcesses` → `shutdownInference`) and its tests.
- **No real guard kill.** The guard's kill path is covered by the unit tests and the live
  dry run; the guard did not fire on this Mac with the new code.
- **The freeze guard was restarted on the new code** at 02:13:13Z (pid 92903).
