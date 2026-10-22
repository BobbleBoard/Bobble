# Opening the app (2026-10-22)

The user: "opening the app causes some initial unresponsiveness".

`startup-responsiveness-probe.mjs`: the user's 394 chats and settings copied
into a throwaway home, the real model library, the real pi; the first 20-25 s
of a launch. `electron/startup-profile.ts` (`PI_PROFILE_STARTUP=<file>`)
profiled main; `cpuprofile-top.mjs` read the profile.

## What held main

One unbroken 2.55 s stretch right after the window appeared, all IPC handlers
the window calls at startup, all synchronous:

| Handler | Time | What it did |
|---|---|---|
| `engines:list` | 1,733 ms | walked every engine folder's size with statSync/readdirSync (MLX venvs, ComfyUI: up to 400k entries) |
| `harness:detect` | 680 ms | `--version` of every coding agent found, with execFileSync |
| `fs:list-sessions` | 119 ms | read and parsed all 394 chats (35 MB) in one go |

Every request the window made in that stretch waited for it: a click that asks
main for anything (switching chats, opening a menu that lists models) froze.

## After

The engine sizes walk asynchronously and are kept until an install or removal;
`--version` runs asynchronously, once per binary; the chat list warms its cache
file by file with a yield between.

| | Before (2 runs) | After (4 runs) |
|---|---|---|
| Main's longest stall | 2,108 / 2,636 ms | 65-398 ms (398 once, during the model load; 95 ms or less in the other three) |
| Slowest IPC round trip | 2,109 / 2,647 ms | 135-398 ms |
| Composer on screen | 2.8 / 4.0 s | 1.1-1.5 s |
