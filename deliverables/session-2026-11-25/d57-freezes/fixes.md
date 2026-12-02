# d57 freezes: the fixes (items 4–7 and instrumentation item 1)

Branch `claude/eager-chebyshev-9adb4f`, built on `fix/chat-area-polish` at `56325314`.
One commit per fix. Nothing is pushed or shipped. The investigation is `report.md` beside
this file.

Already on the active line before this (19c573c4, 11-29): every IPC handler is timed
and named in the stall log; the provider's per-request copy leaves out pictures (78.5 MB
a request, the focus-stall cause found then); a return re-primes only after 60 s away;
past rows are memoised (`FrozenRow`) and the Activity tab is cached per tool call.

## Results

| Item | Commit | Before | After | How measured |
|---|---|---|---|---|
| 1. Stall log | `a33eea1b` | a stall line named only work that crossed its floor inside the stall | adds `slowestHandler2s`, `sinceFocusGainedMs`, `lastPrime` (messages, pictures, MB, sent, build block, age) | unit tests; the session-list probe's stall lines show the new fields |
| 4. Launch: chat listing | `b8426237`, `e8bcf684` | **776–777 ms main stall** (`fs:list-sessions` 1.35–1.46 s) | **no stall ≥50 ms** | `session-list-stall-probe` (real app, headless, this Mac's 419 chats, 181 MB, largest 55 MB) |
| 6. Re-list after a turn | same | two listings 1.30–1.32 s, stalls of 148–256 ms | 23–33 ms, no stall | same probe |
| 6. Open the 55 MB chat | `b8426237` | 73 ms stall (59 ms synchronous read) | no stall (63–64 ms, async) | same probe |
| 6. Open the 86.7 MB picture chat (real pi child) | `6f280d4b` | 258–294 ms main stall: one 298 ms main-thread task starting the Mac's speech engine (`blink.mojom.SpeechSynthesis`) | no SpeechSynthesis message; longest main-thread task 31–32 ms | Chromium trace (`contentTracing`) over the open |
| 4. Focus, real model (headed, LFM3-Omni 2B, the 630-message chat) | `7546b926` and before | 18 of 40 logged stalls began 0.8–1.2 s after focus (report) | four quick looks away and one 65 s absence: **0 main stalls ≥150 ms**; the 65 s return re-primed and the prime succeeded through the new delta path; a turn, 0 stalls | `focus-stall-probe` |
| 4. Focus prime: typed prime or return to the window | `7546b926` | 87 MB sent, worst main block 66–79 ms | 0 MB sent, 3–5 ms | `prefill-prime-bench.test.ts` (630 messages, 59 screenshots) |
| 4. Focus prime: first prime after a turn | same | worst block 152–158 ms | 82 ms | same bench |
| 5. Follow effect (per-commit `scrollHeight` read) | `294b5e1e` | 69–76 ms own time per stream | 6–12 ms | `stream-render-probe`, 630-message chat, 400 deltas |
| 5. Streaming at 200 deltas/s | same | 253 store updates, renderer 71–77% busy | 171–181 updates, 62–63% busy | same probe, `STEP_MS=5` |
| 5. Streaming at 100 deltas/s | same | 44.5–45.1% busy | 44.4–44.6% (no change) | same probe |
| 7. Pause (`ps`) | `a30d9ea3` | ~9.5 ms of main per entry, up to 2 s when swapping | under 1 ms (root stopped at once, tree read async) | scratch timing of the old and new calls |
| 7. Team-task capability probes | `3a7d9a69` | 160 ms of main (six probes in a row) | worst timer lateness 4.5 ms (77 ms wall, in parallel) | same |
| 7. Export save dialog | `fc272e06` | main held for as long as the dialog was open | async dialog | by construction; not timed |

The real-app "before" rows ran the pre-d57 `fs-handlers.ts` against this branch. Both
stream-render sets ran under the same load: another session's model run kept the GPU near
50%. Frames in the long chat were already smooth after the 11-29 fix: p95 9.1–9.3 ms
(120 Hz) before and after, none over 50 ms after.

Tests: apps/desktop 4,615 passed (10 skipped); provider-llamacpp 287 passed (2 skipped);
both apps/desktop typechecks and the provider's are clean; biome is clean on every
changed file.

## What changed, briefly

- **Chat listing** (`session-scan.ts`): a scan keeps where it stopped and reads only the
  bytes a chat appended (4 MB chunks, a yield every 8 ms of parsing); a rewrite or a
  shorter file is read again from the start. `fs:read-session` is async. The cache held
  400 chats, and a listing walks them in the same order, so with 419 every listing
  missed on every file and re-read the whole history. That was the launch stall in the
  user's own stall log. Now every chat stays cached (all 419 chats' search text is
  2.5 MB), the bound is 64 MB of text, and chats whose files are gone are dropped.
- **Focus prime** (`prefill-delta.ts`): the renderer sends only the messages after those
  main holds from its last prime; main keeps them per window (dropped with the window or
  after 10 minutes) and answers `resend` when it no longer has them. The provider keeps
  each message's JSON as bytes beside it, and the bodies are Blobs of those bytes.
- **Streaming**: deltas land once a frame (`requestAnimationFrame`, or 50 ms when no
  frame comes), and any other event flushes them first. The follow runs once a frame,
  before paint. The chat's `Markdown` is a memo, so finished runs of a reply are not
  parsed again.
- **Smaller calls**: `ps`, the capability probes and the save dialog are all async.

## Not done, or not verified

- **The real-model run did not exercise the prime's biggest case.** In `focus-stall-probe`
  the harness published no resident conversation (0 MB, as on 11-29), so the picture
  history the delta saves was not re-sent in that run. The prime it made succeeded; the
  87 MB case is measured by the bench only.
- **Opening a chat: the remaining lateness in probes is the probe.** After the speech fix,
  the stall log still showed 100–258 ms during the switch in headless probes. The trace
  puts it on ~295 `blink.mojom.DevToolsSessionHost` messages (~610 ms, none over 11 ms):
  Playwright's DevTools traffic, the same before and after, and absent when no debugger is
  attached.
- **Tried and reverted: reading a chat file in parts.** Sending a big chat as 8 MB byte
  parts instead of one string did not change the open stall (261–270 ms against 294 ms;
  each part took 1–2 ms), so the cause was elsewhere (above) and the change was dropped.
- **The Markdown memo is not exercised by `stream-render-probe`.** Its reply is a single
  run of text; the memo helps replies where text and tool calls alternate.
- **`content-visibility: auto` was tried and not adopted.** Applied to 373 of 377 past
  rows, busy was 39.2% against 38.8–42.3% without it, the same as the 11-29 finding.
  It would also change how a chat's place is restored after a switch.
- **Stable callbacks were not added.** The memoised children (`FrozenRow`, `ChainRow`,
  now `Markdown`) already proxy or ignore their handlers, or take only primitive props,
  so a fresh closure does not defeat them.
- **Follow-ups, outside this task's list:**
  - After every turn, the harness still publishes the whole resident conversation as
    one JSON string (`harness-prefill-history`), screenshots included. It goes through
    main as a pi line and is copied to the renderer.
  - `/apply-template` is still sent the picture data, though it needs only the markers.
    Changing that has to be checked against a real llama-server.

## Reproduce

```
node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/session-list-stall-probe.mjs
node scripts/with-lock.mjs probe -- env CHAT=<long chat .jsonl> STEP_MS=5 node apps/desktop/tests/e2e/stream-render-probe.mjs
PRIME_BENCH_CHAT=<long chat .jsonl> ./node_modules/.bin/vitest run electron/pi/prefill-prime-bench.test.ts   # in apps/desktop
```
