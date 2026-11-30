# Bobble — status

Updated: 2026-11-25 (night) · Qwen-Image 2.1 draws and edits by default and every missing media part asks to be installed; the harness's own words in `<harness>` tags; no read-streak steer; `read` takes several files; the overflow trim stays put (prefill churn gone); Inkling Fast vs base vs Flash-Next measured on a motion graphic; compaction's verbatim tail and the `memory` plan on file; the user's drop-ins D1–D8 listed, seven fixed · 2026-11-25 (later) · Codex runs in Bobble's chat too (one click; app-server protocol; a local Responses translator so it uses the chat's own model); both agents' approvals, questions and plans on Bobble's cards and checklist; a working reply no longer holds half the GPU (67% → 40%); a strict freeze guard always on; a reply that hands over a missing file is sent back · 2026-11-25 · "Session stopped" with a Resume that resumes (the agent path, any model) and auto-resume after interruptions; Claude Code runs in Bobble's chat with one click (Codex waits on an install OK); the harness's checks never post as the person; an edit stays one chat and a chat keeps its folder across pi's new files; a command's screenshot is shown; a stall log (`~/.bobble/logs/stalls.jsonl`) after measuring that returning to the window costs nothing in the app's code; reconstruction run 7 started · 2026-11-22 (later) · paths clean in every tool answer and a `<chat>/workspace` sandbox; `see` replaced by render-and-read; refused writes kept in `.held/`; edits apply what they can; near-copy rewrites named with `edit` (iterate, not one-shot); browser screenshots work with the canvas closed; the server guard no longer stops renders; the motion teach run (3 headed runs, 6 harness bugs fixed); maya-inkling-mini measured on the box (134/176 tok/s) · earlier 2026-11-22 · the minimal system is the default (a 2K prompt, guide on demand, thinking caps, turn-end fixes; 7 headed designs measured); the canvas stays closed while the model works; TRELLIS.2 → Hi3D → TRELLIS texturing measured on the box; the texture questions answered · 2026-11-21 · Inkling-2-Mini vs Qwen3.8-27B; five harness fixes from it; the UI queue (menus, an Outlined composer, the context split); Flash-Next on Strata set up; teacher takeover built · 2026-11-18 · remote models (use the Linux box from the Mac) · SenseNova the balanced default; four MLX engine faults fixed; train-the-fix rule; datasets vetted · SenseNova-Loop-9B measured (speed, tasks, vision judge); the hard eval bank (zoom sheets, pelican SVGs, early-submission checks) · 2026-10-25 · the model menu cleaned up; one Search for chats, projects, routines and commands; scrolling right after a click no longer pulled back; each reply shows its own tok/s; the chain clock and "Worked for" agree; vision reads off under a model without it · corp run 6 finished by itself (73 min) with every run-5 fix holding, and five more harness bugs fixed after it; live rows say Thinking / Working with no ellipsis and no past tense until done; role and subagent clocks count the work from the first view; the subchat tree is one piece with a subtle band · "Getting this ready" no longer sits over a corp run; a role's chat keeps a real clock and never takes its Done back; the corp chat shows Orchestrating with a role pinned (it was blank in the real app); corp run 5 reported, five more harness bugs fixed; corp runs 1–5 on Spark (Godot scenes now checked at the write); Bolt E4B's bake-off; the canvas-close snap; the corp chat never blank, the mark and clock on every live row, subchats on a tree, the Subagents panel restyled; HeyGen's HyperFrames as the sealed `motion` commands; Bolt E4B measured; vision-for-Spark and Linux-port plans · 2026-10-24 · canvas and overview no longer fight (the page follows the canvas; chat | overview | canvas); the bell in grey sections; the dark accent a true blue; Dory 1.0 4B running and compared · earlier, 2026-10-14 · an Overview panel beside the canvas (environment, context, outputs, changes, background); the FLIP Fluids night: 22 commits from 16 runs, FLIP now installs on the 27B and LFM2.5; LFM2.5-24B-A2B measured (~6× faster per step, sloppier); 60 GB of redundant image weights freed; a memory-guard park between a task's steps no longer ends the task (the FLIP Fluids blocker); LFM2.5-24B-A2B checked as a candidate; the Google guide: one ring per page, no arrows, both Continue buttons the same pill; its marks centred by geometry and its flow said in words; the quick panel at the bottom of the screen (answers grow up); "What is this?" beside every permission, answered by the local model; Google's pages annotated in Bobble; Google's setup no longer opens behind Settings

## Where we are (refreshed at the end of every task)

The living page has this in full (source `deliverables/status/where-we-are.html`, republished to the same private link each time).

**North star.** Large, high-quality work from small models running on your own Mac, and nowhere else. The harness squeezes the model to its limit through directed refinement, not random retries.

**Core ideas.**
1. Local and only local: no cloud model, fallback, key or hosted tier.
2. Prompt pressure is a finished fix. Hard rules are only for the harness's own honesty.
3. Aim the pressure at the moment of action: a tool's result moves the 4B, a guideline line doesn't.
4. Every role is an agent with tools (the mesh). Robustness checks are tools, not gates.
5. Per-step reliability is the lever: 30 steps finish 21% of the time at 95% per step, 74% at 99%.
6. The corporation shape: scope sets the depth, memory the width, effort the review.
7. CLI over MCP, code over screenshots.
8. The machine comes first (the guardian), and a model in use is the user's: the guard parks it only for a real thrash.
9. Prefill is the number people feel. An idle model is unloaded, and loaded back while the next message is typed.
10. No raw red errors.
11. Reference-quality UI in Bobble's own language.
12. The user's attention is the scarce resource.
13. **Keep it modular** (the user, 2026-10-09). Every capability is a part that can be added, swapped or removed without reaching into another: engines behind `baseUrl`, connectors as commands, generation features as installable modules, engine fixes as start-up patches, the quick panel as its own window and chunk, one shared UI core.

**Hard limits.**
| Limit | Detail |
|---|---|
| Memory | 24 GB unified, shared by every model and macOS. The 27B alone leaves 13-15% free. The app itself (measured 2026-11-08, no model): 0.42 GB idle, +0.33-0.37 GB for each open office document (its renderer plus GPU surfaces, kept while hidden), +0.05 GB a browser page; pi ~0.09 GB |
| 27B | On Kapitsa by default since 2026-11-07 (MTP head + KFlash, ~3x llama.cpp, from its pack folder, one slot, 16K, medium effort); its DFlash2 drafter does not fit on 24 GB; a picture can be refused when other apps hold memory (said in words). On llama.cpp: cold first send ~122 s |
| Context | Sized from the model file's real KV cost: 128k automatically when the memory is free (Qwen3.5 4B, Spark), up to ~192k by the Context card's slider. Past 32k the automatic window takes only memory free now. pi's compaction is tuned for 200k |
| Prompt prefix | The chat's minimal prompt (default since 2026-11-22): ~2K characters + the four tools in short words, about a third of the full prompt's ~3.9K tokens. Full is one switch away; subagents and corp roles keep it. ~0.9k with the tuned model's short prompt (`BOBBLE_PROMPT=compact`) |
| Decode slot | One decode slot. The prompt cache has a cliff below ~1.5 GiB |
| Vision | Loads on demand |
| MPS | No fp8, so GGUF only |
| Generation time | Image 97 s, 3D 225 s, video 521 s |
| Quants | Q6 floor under 12B |
| Determinism | Non-deterministic: judge by re-runs |
| Hardware | No AMD, Windows or Linux to test on |
| Hub | Repos can vanish |
| Sleep | A closed lid stalls runs; so does a sleeping display for runs against the training box (dark wake: every request fails after eight minutes). The gym holds caffeinate for its lifetime |
| Blender | Its MCP add-on serves only while Blender's "Allow Online Access" is on |

**Goals.**
| # | Roadmap | State |
|---|---|---|
| 1 | Corp harness: the full 3D-game prompt end to end, autonomously | in progress. Mesh phases 1 and 2a–c built; phase 3 and the acceptance run open. Never completed end to end |
| 2 | Lemonade (AMD) backend | not started |
| 3 | Connectors with zero instructions | partly: CLI connectors, + › Connectors, demo cards, and **Blender in one click** and **the `godot` command** (2026-10-22). Next: Unity, Photoshop, Resolve; demos that end on real work |
| 4 | Access from anywhere / hotkey UI | **built, rebuilt 2026-10-09 after the user's try**: the quick panel (⌘;), one field with window/area/screen/selection/clipboard/Finder/browser context and computer use under +, every window on screen pickable (ask about it or Use it), the answer as a card under it, command palette. Verified headless (76/76 + a frame-by-frame motion probe); click-through, dragging and ⌘; need a try on screen |
| 5 | Ubuntu + Windows, Tailscale clustering | groundwork: uv installer, Devices backend, no UI. **Sized 2026-10-25**: ~2 weeks to a Linux build doing everything but drive the desktop, 5–6 with computer use (ROADMAP §5) |
| 6 | Autonomous fine-tuning | **started 2026-11-16, pulled forward by the user.** The gym and the pipeline are built (`tools/harness-train`: tasks with rule checks, the real app hidden ×5 against the box, a cheat-sheet teacher, Unsloth LoRA, Q8_0 export). Pilot 2 on Spark with the short prompt: 98% of held-out runs against 96% untuned with the full prompt, 43% fewer calls; on 31 tasks from families it never saw, 61/62 against 53/62. Long multi-step work and the connectors not yet measured. Vision: the SparkVL encoder on the box tested, not usable yet (ROADMAP §6) |

**Product today.**
- Chat and harness: in daily use. Thinking is capped on every step and always ends in words; idle models unload after five minutes.
- Quick panel: rebuilt and installed (§ report below); the user tried the first version on screen.
- Visual quality: math, SVG, charts and office renderers done. HyperFrames and widgets partly. Websites, 3D-for-games and mixes not started.
- Studios: working; the editors are still to come (image editor A chosen, with a new input bar; deep research as a plan card above the input).
- Models: working.
- Onboarding: redone 2026-10-09 (§9): four pages, one download, and the first model one click from the empty chat. The hands-on page now also offers Apple apps and Google Workspace. Installed.
- Connectors: Apple apps (Mail, Calendar, Contacts, Reminders, Notes, Messages) and Google (Gmail, Calendar, Drive, Docs, Sheets, Tasks, Contacts) are opt-in connectors, off by default. Google is read through the Mac's Mail, Calendar and Contacts (Apple's own Google sign-in) without switching Apple apps on, and its page lists the accounts with Add account; a key of one's own is folded under Advanced. Every message sent on the user's behalf asks first, in every permission mode.
- Design language: mostly wired. The Made card and the toolbar are left. The five design prototypes are redrawn in it.
- Big-push tracks: mostly prototypes or plans.

**Latest (2026-11-26, afternoon).** Shipped in `2eb61cca` (installed 18:55 by the UI session; checked in the bundle: time stamps, the note fold, the guard, the runtime check, the contract line, the worker cap). Commits `0ea0507e`, `cd177110`, `4fc1bd1e`, `ed609a40`, `2dff5609`, `3c9a2e18`, `4d1c99f5`, `6c03a8f4` (harness, gen-tools, tools) and `df42e9bc`, `ab4f89b3` (freeze guard).
- **Time stamps** (`packages/harness/src/time/stamps.ts`): a tool result that comes back 30 s or more after the request (or the last stamp) ends with `<harness>HH:MM:SS · Xm YYs since the request</harness>`; one line in the system prompt says so (`BOBBLE_TIMESTAMPS=0` turns it off). Measured on the 9 s ad: 37 of 179 results stamped, 30–59 s apart; a step right after a stamp spent a median 2.1 s outside decoding, against 2.3 s for other steps (a full re-read is about 35 s), so the cache holds.
- **A broken page's error now reaches the model.** The 9 s ad spent about 90 of its 179 calls bisecting a page whose script threw: `motion check` was lint-only, `motion look` returned blank frames with "ok", and the server guard stopped `motion render` before HyperFrames could name the error. Now check and look run HyperFrames' `check` and lead with the error. The guard leaves a command alone while a Bobble tool runs for it, only blames ports under processes new since the command began, and remembers a stopped command without its `| tail -N`. The reviewer reads ffmpeg/ffprobe (three false cards in one run). "Nothing moves" no longer fires on a counter in one corner. A bare `--project <name>` finds `motion/<name>`.
- **Small / medium / large reconstructions** (`deliverables/session-2026-11-25/recon-pace/NOTES.md`): installed the 7 s stat (26 calls, 3.7 min) and the 9 s ad (m3: 77 calls, 8.1 min, against 179 calls and 24 min before the fixes; m1 and m2 had a question bubble the render gate cannot see). The 45 s film was stopped four times (the freeze guard on a swap spike; a window that closed with no crash on record; a teammate's build and probe beside it; its own final render swapping the Mac). The fifth try finished with the render capped at 3 workers (112 calls, 29 min). It is a coherent film in the original's style but a loose reconstruction (the gate fails), so it is installed for viewing only, not as training data.
- **"There's no task" thoughts:** the harness's hidden turn note arrived as its own user message after the person's request. It is now folded into that message in what the model reads (replayed: 3 of 6 phantom openings, then 0 of 6). Phantom thoughts that remain (only under the film's long hidden brief) are dropped by the trace cleaner.
- **Contract:** never call `tl.render/seek/time/progress` in the page (an hf-seek listener calling `tl.render()` put every tween back to its start: m3's blank frames). `motion render` starts one Chrome per 8 GB.
- **Freeze guard:** the pause limit alone kills only the newest workloads, and WARNING pauses only with a sign of strain (free under 30%, swapping, a stall).
- **QFN sharing:** no c=2 (each Strata batch slot takes VRAM from the expert cache on a full 24 GB card and decodes without drafts). The server already serves several clients first in, first out, with per-conversation checkpoints in RAM. The computer-use session needed only a screen slot, not QFN.
- **Open:** the leak cleaner drops most planning thinking (o2 72%, o3 89%, s2 82% of characters), because those thoughts describe the hidden frames; keeping them needs the teacher to restate them as its own plan, a dataset decision.

**Latest (2026-11-26, day).** Nothing shipped; commits `2a844063`, `fcfa7b64` (tools only).
- **Reconstruction pace fixed.** The user saw every reconstruction take the same rigid process whatever the piece. Measured: the times were right (the logo outro ran 20 minutes and wrote 69K tokens; the sidebar spacing is the queue of runs), but every staged run was a natural first finish plus two forced "keep going" rounds of pixel polish, 97–276 calls whatever the piece. Now **one natural turn** (`RECON_ONE_TURN=1`, `brief-reconstruct-one.md`: the piece sets the pace, present once, judge renders by eye). One-turn runs: a lower third in 28 calls (3.8 min), the logo outro in 44 (5.3 min), a 24 s four-transition showcase in 61 (10.3 min). `deliverables/session-2026-11-25/recon-pace/NOTES.md`.
- **Render gate** (`tools/harness-train/render-gate.py`): the final video against the original, frame by frame. One turn means no second chance: the 24 s showcase was presented with a black flash and a transition running backwards, and the gate fails exactly those spans.
- **Installed chats (real store), four:** the grid and scale showcases cut at the model's own first finish (files replayed from its edits, video re-rendered), and two new one-turn runs, the logo outro (44 calls, 9 messages to the person) and the lower third (28 calls, 4 messages). Last night's three staged chats are archived, reversibly, in `~/.bobble/archive/staged-2026-11-26/` (sessions, folders, the map as it was).
- **Pipeline:** the cadence pass now writes a line for a step whose thinking was dropped (one-turn runs lose a third of their thoughts); the judge flagged the logo's closing summary for naming Figma's brand colours (a false positive, original kept).
- **New target:** `lt-clean-bar` (HyperFrames registry lower third, Apache-2.0).

**Latest (2026-11-26, night).** Installed build `6bc6b35e` (ship-local, packaged probe + smoke OK, stable signing identity). The computer-use session's unfinished pi-mac changes were set aside for the ship and put back after; they are not in this build.
- **Reconstruction deliverable:** a Bobble chat rebuilt from a Qwen3.8 Flash-Next (QFN) run that remade the Figma logo outro from staged reveals (plan → core values → full source), cleaned of everything it was secretly shown, installed in the real store as "Make a 6-second cinematic logo outro…". 136 steps; 13 messages to the person (one every 10.5 calls, longest silence 31); 9 errors, each fixed in about one step; 35 looks at its own frames, 47 renders; no home-made tools; it presents the MP4 and the reopened chat ends with the playing card. Evidence: `deliverables/session-2026-11-25/recon-qfn-logo-outro/`.
- **Two more targets from the HyperFrames registry** (same pipeline, same model): **transitions-grid passed** and is installed too ("Make an 11-second 1920x1080 showcase of grid-based tile transitions."; 89 steps, 19 messages to the person, longest silence 11 calls, 6 errors each fixed in about a step, the render right to the end). **transitions-scale passed** and is installed too. transitions-3d, transitions-radial and data-chart reproduced their originals faithfully, faults included (an end card that flips back to scene two, overlapping labels), so those originals are dropped as targets; editorial-flash-overlay renders near-blank on its own. (Corrected 2026-11-26: these were first blamed on the model.)
- **The pipeline** (`tools/harness-train/recon-trace.mjs`): `scan` cuts the hidden calls, what they wrote to /tmp, the asides, the stage triggers with the "done" before them and the server's thinking-cap line, and scores the trace (`quality.json`); `edit` has QFN judge and rewrite what still leaks; `cadence` adds a progress line in silent stretches, written from the step's own notes; `build` makes the chat. Lessons: QFN ignores the aside rule (the edit pass does the work); 36 of 70 leaky thoughts could not be rewritten clean and were dropped, so some steps have no thinking; a thought can quote the cut "keep going" message (fixed by hand here, not yet in the scan).
- **QFN at 128K** on the box (a copy of Strata's config under `bobble-train-big/strata-128k`; trained context is 262K, KV ~28 KB a token): stage 1 alone reached 79K tokens. A box OOM guard runs beside it (`bobble-train-big/guard`).
- **App fixes, shipped:** `present` shows a video as six moments from the file (was "nothing can render .mp4 here", so the model hand-rolled ffmpeg); a reopened chat brings back the video it presented (`fs:chat-folder`: main's map tells the renderer where a saved chat worked); pi's batch edit shows its diff (every edit read "+0 −0, no diff"); a reopened chat opens its own files in the canvas (its Activity tab said "Not where the chat said it is").
- **HY-4:** the OpenCode terms restrict only programmatic extraction and models that compete (I first overstated them as a training ban); the user reinstated it for the box's Blender computer-use project, whose session is reachable by Remote Control. The HY-4 HyperFrames launch film rendered (`deliverables/session-2026-11-25/hy4-launch/hy4-launch.mp4`).
- **GitHub harvest** of HyperFrames compositions for the user to judge: `deliverables/session-2026-11-25/hf-harvest/REPORT.md` (~20k original compositions in 3,331 repos; top permissive picks listed).
- **CCORE Web Coder 4B** (its session): the design subagent did not hold (1 of 3 drafts a usable base); on the local branch `ccore-design-subagent` (8955dc14, unmerged); issues filed on the llama.cpp thinking-budget splice and the window closing mid-turn; the model parked outside the library.

**Latest (2026-11-25, night).** Installed build `776e6459` (ship-local, packaged smoke OK; the computer-use session's end-to-end check passed on `223154a0` before it).
- **Media tools:** Qwen-Image 2.1 draws and edits by default (mflux 0.24, its own reference editing); a missing part asks "Install image generation?" or "Repair"; the tools offer no model menu. Music and sound effects ask the same way (Stable Audio 3's files listed); ACE-Step music no longer fails on a negative prompt it has no place for; a graph refused for a missing file says so in one sentence.
- **Harness:** the harness's own words go in `<harness>` tags with one prompt line saying what they mean; the read-streak steer is gone (only the loop guard answers repeats; a loop is first rewound at a higher temperature, then collapsed with a note); `read` takes `paths`; the coaching nudges are off by default; the overflow trim is one oldest-first pass (thoughts, results and long arguments in message order), so a new step cannot move earlier trims; the missing-file check accepts a path given from inside the folder the turn worked in.
- **Inkling-2-Mini Fast vs base vs Flash-Next**, one motion graphic each, headed (`deliverables/session-2026-11-25/motion-*`). Base (maya, 180K): 7.2 min, 45 calls, 6/6. Fast: 3.8 min, 23 calls, 1 write + 2 edits, 5 renders, 9 looks, a third of base's thinking a step (0.37K vs 1.1K characters), 5/6 (it put four frames on separate lines of `path`, now read as a batch). Fast finishes in half the time and checks its work less; no premature "done". Flash-Next (Strata, 64K): the 60-minute cap, 291 calls, 20 write→look→change cycles, never presented; it re-read about half its prompt a step (the trim churn above, fixed after).
- **The probe** took the gap between two steps for a turn's end and cut base's first run at 16 min (fixed: `agent.isStreaming` and a 5 s hold). Reconstruction runs 2–6 used the same wait.
- **Plans on file:** compaction (`packages/harness/src/compaction/README.md`, now with a verbatim tail: as much as fits up to 30% of the window, cut at a turn end, newest four pictures); the `memory` command (`docs/memory-command.md`).
- **Dropped-in issues** are one typed list in the session's LIST.md (D1–D8): D1–D3 and D5–D8 fixed and shipped (code blocks keep their border, one scroll area per opened step, pictures in steps zoom, the lightbox grows in over a darkening backdrop and closes on a click under the picture; `chat-dropins-look.mjs` checks them); D4 (the model copying the trim's elision marker) open.
- **Reconstruction as a system (2026-11-27).** One command per run (`tools/harness-train/recon-run.sh`) ends in a scorecard (`recon-score.py`: presented, health note, gate, timing, local defects, motion stretches, trace scan, window closed). The teacher gets the same measurement as a hidden compare command while it works; it marks each stretch NEW, WORSE or still there. A PASS becomes a chat with `recon-finish.sh`. Batches 1–5 on Swift-1.5 IQ3_XXS + DFlash2 on the box: the stat, ad, push and outro pieces pass; b1-s and b1-m are installed, and b4-m and b5-s are still to finish and install. The 45 s film passed once (b2-l, but the trace is unusable) and failed four times. b5-l failed after its window closed at 2 h 9 min. By then its opener defect had grown from 0.5 s to 11 s, which the compare now reports as WORSE (`9055a43e`).
- **Mac storage (2026-11-27).** Cleared with the user's yes: free space 85.7 → 177.3 GB (uv cache 18.6 GB real of 96 by du — APFS clones; the pre-rewrite git backup 29.2; 13 merged worktrees 11.4; old copies, the August purge backup and duplicate HF models 32.4). Kept: worktrees with unmerged work or a live session, Bobble's own HF downloads, the staged OmniSVG 4B, codex-runtimes.
- **Model sweep (2026-11-27, branch `chore/model-sweep`, not merged).** Only the current model of each kind: image Qwen-Image 2.1 + Turbo + FLUX.2 klein; video LTX-2.5 (+ HyperFrames); speech Qwen3-TTS + MOSS-TTSD (+ Kokoro for the studio's built-in voices); music/SFX Stable Audio 3 small; 3D TRELLIS.2, Pixal3D, Idol on ComfyUI. 19 catalog rows, their graphs, the torch-tts/triposr/trellis backends and the Models page's old families went; the Models page's LTX entry now carries the kit LTX-2.5 actually reads. All suites pass (one pre-existing apple-apps failure). Still to do: the 3D studio's Image panel and text→3D onto Qwen-Image 2.1 (then Mage-Flow's 32 GB goes), Hi3D on the Mac for the default 3D pipeline, an engine bake-off for Qwen-Image 2.1 and LTX-2.5.
- **Film runs lost to a closed app (2026-11-27):** b5-l (window closed 13:25), b6-l (quit 14:19), b8-l (main process stopped at 17:35 with no quit, crash or guard event). Not the cache cleanup and not the worktree's Electron patch (separate files, checked by inode). Cause open; film runs paused until it is found. A watcher now logs the app process every 5 s (`proc.log`).
- **Reconstruction checks see thin lines and text (2026-11-27, `ad7d242c`).** b7-l (the best film: presented, gate pass, motion 0.9, 20/21 windows) was two half-seconds from a pass by the old checks while its easing curve was missing for 1.5 s; `structure_defects` (edges at 480x270, 30x30 cells) now finds that, the wrapped font field and the resized card, and passes the four short pieces that passed. Film runs wait for the cache and UI sessions' checks on the Mac.
- **Film run b9-l (2026-11-28): FAIL.** 3 h, 396 calls, never presented, corr 0.56: it polished the opener for an hour and ran the compare once at the end (b7-l ran it 20 times). The brief now ties the compare to the block-out (`80b4a983`). Also fixed: the freeze guard killed a run still queued for the lock, froze a macOS daemon, and left its pauses in place when stopped (`6729752a`). Next film run after gen-queue's measurement batch.
- **Film run b10-l (2026-11-28): the closest yet.** Presented, gate pass, corr 0.9, 40 compares, no missing lines or text; fails only on its opener, where "Inspector" stays a dim grey (3-11 s). The compare now says "darker/brighter there" (`7625d396`).
- **Film runs b11-l, b12-l, b13-l (2026-11-28): FAIL, the test driver lost its page.** At 71, 47 and 56.5 min, Playwright's page closed while the app, its main process and its window carried on; the app's own window hooks (`cf6c7573`, `59bb4202`) logged no close, navigation, render loss or hang. b13-l: 224 calls, corr 0.82, not presented. The driver now finds the live window again and keeps waiting, and logs each window's renderer pid when the page goes (`0e9045a7`; checked hidden: second window, first destroyed, rebound and evaluated). b14-l waits for the box and the heavy lock.
- **Memory waits reach the model (2026-11-29, merged).** A 3D or image job held for memory now says so in its tool call, not only on its card: the bridge streams the note ahead of the reply, the tools print "Waiting for memory ... starts by itself", bash hands a waiting foreground Bobble command back as a background job, and the refusal names the levers (the finish does not change it; low is about 8.4 GB). Headed on Spark 4B (local): the model read the wait at once, got the job back, read the refusal and retried at low; the follow-up fix (the 3D lever on a held picture, one reason repeated every 20 s) is unit-tested only. Typechecks clean; desktop 464 and harness 85 tests pass on the merge. Open: the app's guardian stopped the LOW 3D job twice ("critical memory pressure") with Spark 4B resident. Needs a desktop rebuild for the installed app.
- **Film run b14-l (2026-11-29): FAIL, on the opener only.** 133 min, 314 calls, presented, corr 0.83, 20 of 21 windows, ended on its own (no lost page, so the probe's rebind was not exercised); the middle and end match by eye, the end card sets "Prompt less. Shape more." on one line where the original wraps it larger. The opener is wrong: ours starts the lockup full size and bright where the original grows it from a tiny dim mark, then pushes it off the left edge and runs "Inspector" into it (`deliverables/recon-runs/b14-l`). All 29 compares flagged 0.5-4 s as "still there", but located it as "most of the frame (the background?)"; the model read 17 opener frames, judged its logo "very close" by its own size estimates, and made 46 background/field edits against 13 to the logo. Harness finding, fixed in `88b8ea5f`: the compare guessed the background where a large shape differed. Freeze guard: 43 pauses of up to 12 s (511 s in all, the user's game beside it), no kills. Foreign reasoning: 1 step of 236.
- **The compare names the drawn shape that differs (2026-11-29, `88b8ea5f`).** Each stretch the compare lists now carries `drawn:` lines comparing the boxes of what is drawn, ours against the original's. The boxes are in pixels of the film, taken at the stretch's peak and at its end. A line can say a shape is too big or small (with how far off), is missing, is extra, or runs into another. Run on b14-l it reads: at 0.50 s the logo is 1.3x too big; at 2.38 s it is 1.8x too wide and runs into "Inspector"; at 3.88 s the original still shows the logo where ours has dropped it; at 21 s two words run together; at 40.9 s the end card is 0.5x as tall. A wide stretch with no shape gap still reads "the background?" (b5-l's darker halftone). Boxes are accurate to one compare pixel (12 px of 1080p). Tests: `tools/harness-train/test_recon_metrics.py`, 9 pass. Film run b15-l (same task) started 15:54 PST with it.
- **`pwd` says what "." is (2026-11-29, `8d860ade`).** Tool results hide the workspace's absolute path, so `pwd` answered a bare "."; Inkling called that "bizarre". A line that is the workspace alone now reads ". (the workspace: every command starts here)". The harness typechecks clean and its 2,471 tests pass.
- **The battery pause no longer freezes the run's window (2026-11-29, `93c45670`).** b15-l's window was a beachball at 00:39Z: the Mac went on battery, and the heavy lock stopped the job's whole process tree, the headed app's main process and renderer included. It now stops the agent (`pi`), its tools, model servers, workers and the probe, and leaves the Electron/Bobble window processes running. Each check on battery also stops anything new in the tree. The lock tests pass (27). b15-l predates the fix, so its window processes were resumed by hand; its agent stays paused until AC.
- **Film run b15-l (2026-11-29): FAIL, killed by the freeze guard mid-iteration, not presented.** Started 15:54 PST with the compare's `drawn:` notes. 367 calls in about 77 active minutes (two battery pauses: 16:39-16:51, then 17:24 to the kill). The model read the shape notes and acted on them: in its 14 compares it quotes the boxes, works out font sizes from them, and closed the gaps from correlation 0.20 / 21 stretches to 0.73 / 12. It started far behind b14-l, though: its first compare read 0.20 where b14-l's first read 0.82, so its last state (corr 0.73, gate mean 10.5) is worse than b14-l's (0.83, 9.0). On the contact sheet the logo is the right size by 3 s now (0.8x, was 1.8x), but the lens sits on the logo instead of the word, "Creating video should be easy." lost its word spaces (the spans are written with nothing between them), "Agent" is cut at the right edge at 15 s, and the "≠" draws in another glyph. Three findings:
  - **The window froze again at 17:24** when the Mac went back on battery: the run's lock wrapper started at 15:54 with the old pause code (`93c45670` landed at 16:50; a running node process keeps the code it loaded). Every run started from now on has the fix.
  - **What killed it:** at 18:04:31 the Dock icon session's `/ship` ran `packaged-probe.mjs` and `packaged-smoke.mjs` from `scripts/ship-local.sh`, which takes no lock. A packaged app and its model server started beside the paused run, which still held all its memory. macOS swapped out 71,821 pages/s and the guard killed every test app (`deliverables/session-2026-11-25/freeze-guard.log`, 02:04:33Z). Fixed by that session in `3692e11d`: the two checks now take the heavy lock, and a leftover test app is quit on exit.
  - **The compare now says how a shape changes across a stretch (`c6f24f0a`).** The model was told the logo was 1.2x as wide at 0.38 s and 0.8x at 2.25 s, and resized the logo art back and forth (1.6x at one point, then reverted). Both moments were right; the tween was not: the original's logo shrinks to 0.72x over those 1.9 s, ours to 0.45x. A `change:` line now names the change in each, and says when no one size can fix both ends. On b14-l's and b15-l's films it fires on 2 and 5 stretches and on none of b13-l's. Tests: 12 pass. Film run b16-l is queued with it; the heavy lock holds it until AC and while the installed Bobble has a model loaded.
- **The user's answers, 2026-11-29 night (12 of 15 waiting items).** Instant-reply films good (D65, to the UI queue). Dock icon: L1 (G3 plus a lit night grid, `435a106d`) installed at 18:55 (icon md5 matches the repo's, packaged checks passed); the first ship had stopped at its unlocked smoke test (the 18:04 kill), and the script now takes the heavy lock (`3692e11d`) and sweeps orphans with the lock's rule (`ec694d5d`). The lock's orphan check now sees an MLX server left behind through uv (`1919ab16`). CCORE's file: deleted.
  - Planning thoughts: keep them, rewritten as the agent's own ideas of the piece, rich descriptions kept, never said as seen (this session, below).
  - "Bobble motion" connector: fetch the fonts with it; for Chrome and FFmpeg use the system's when present, else install with the module (gen-queue).
  - Qwen-Image Turbo as the picture default, edits stay on the base (gen-queue).
  - 6-bit default for Spark 4B and Nanbeige 4.2-3B (downloads). Nanbeige 3B is under the 11-01 Q8 floor; taken as the user's exception, since the item named it.
  - Inkling 2 Mini as the default Intelligent model, not Bonsai (downloads; it is 17.6 GB at IQ4_NL, so the fit on 24 GB is measured first).
  - The quick panel: a rework from the user's notes (UI queue), which replaces D′. Bolt's vision: not pursued (the user thought it was not worth vetting).
  - Still waiting: the push (the user's `git push origin main` was up to date because the work is on `fix/chat-area-polish`, not on GitHub), a Google sign-in for the round trip (only the user can type it), the HyperFrames picks.
  - Pinned: Plato's Ears (`m-e-acc/platos-ears`), an audio ear trained against a frozen model's embedding table; the user's aim is to make the models we ship (Inkling) omnimodal. CUDA only as published (ROADMAP-LATEST watch list).
- **Trace cleaner keeps the planning (2026-11-29, `b99bd43b` + the own-render appeal).** Leaked planning thoughts are rewritten as the agent's own ideas ("I picture the logo as…", "I'll swap purple and coral from the usual Figma order"), every detail kept; a retry is told why the last edit was refused; a thought that will not come clean loses only the sentences the checks quoted, round by round; the judge's quote is appealed when it is the person's request, the agent's intention, or (after a look) its own render. MEASURED: b5-s keeps 87% of its thinking characters with none dropped (the old rules: 30%, 1 dropped); read by hand, no leak words. b4-m, where the agent mostly measured the hidden frames, went 33% → 36% on the first version; its rerun with the own-render appeal was cut when Strata stopped for the RingLoop test and waits for b17-l to finish.
- **`chart --file` (2026-11-29, `dc37c4ea`, `2cb6de77`).** The user, after RingLoop wrote a CSV and called `chart --file` that did not exist: "the chart tooling should allow for inputs of csv/xlsx etc." chart now takes `--file` (CSV, TSV, XLSX, JSON), `--columns "Year: Revenue, Cost"` (or `mean(x)`, `count`) and `--sheet`. Rows sharing a label are summed and said; id, row-counter and year columns are never series. XLSX is read with no new dependency (zip + zlib + saxes). +481 bytes on the tool surface (about 120 tokens). Tests: table-file 14, chart-tool 4 new; the harness suite passes. A headed check (Spark 4B, the bank's sales.csv and a two-sheet workbook) is queued under the heavy lock.
- **WebBrain-RingLoop-16B-A1.4B measured (2026-11-29, Q4_K_M; `deliverables/models-2026-11-29/ringloop/NOTES.md`).** Only the author's llama.cpp fork runs it (read before building: one model-code commit). Mac 128 tok/s decode, 2,716 prefill; 3090 Ti 351 decode, 9,563 prefill, 250 decode at 16K. Its template has no tools; Ling-mini-2.0's tool template with a `<think>` opener (`ring-tools.jinja`) makes it call tools, but it overthinks (20K characters for a one-line task), passes wrong flags and once claimed a video it had not made. Headed runs 1-2 were cut by memory (another model server loaded beside it); run 3 is queued.
- **Film run b16-l (2026-11-29): killed by the freeze guard after 1.4 minutes.** It started at 03:14 the moment Strata came back; at 03:16:38 a model server, generation workers and four builds started beside it (not attributed) and the Mac swapped out 171,230 pages/s. The third run lost to co-tenancy today; b17-l started 03:31.
- **The box's /home was full (2026-11-29, about 02:47-02:58 UTC), my mistake.** I checked /data (the root disk) and downloaded to ~/bobble-train-big, which had 3.6 GB free; my files were deleted at once, Strata kept answering, realtimellm's run lives on /var/tmp and was not hit. /home stays at 3.6 GB free; our folder holds 192 GB of it, 72 GB being the older Flash-Next IQ3_XXS build Strata no longer serves (it serves Swift 1.5 from /var/tmp). Deleting it waits on the user.
- **Old downloads removed (2026-11-29, with the user's yes).**
  - The OsaurusAI Turbo build (12 GB) is deleted; the te8 Turbo replaces it.
  - 19 orphaned gen3d store blobs are deleted: 26.5 GB apparent, 15.3 GB freed.
  - A guard is merged (`da76be6b`): a link to a removed blob is kept and reported, not re-fetched, and a job that needs one stops with what to do. 496 storage and generation tests pass.
  - Not done: a model load after the cleanup, waiting for the heavy lock. The check-only repair pass is clean.
- **Handed on (2026-11-29).** Gen-queue has the guardian stopping a low 3D job that was admitted on its measured peak, and d1-2B restarting around 3D jobs. The UI session has two items from its freeze report, queued: the ~1 s main stall after focus (`pi:prefill` ships the whole conversation) and the re-render of the whole chat on every token.
- **Strata "foreign reasoning": the model itself, not crosstalk (2026-11-29).** A Claude-Code-style passage ("system instructions establishing that I'm an expert software engineer ... deferred tools and available agent types ... no actual task") turns up in the reasoning of our film runs and of RealTimeLLM's agent (5 of 299). The crosstalk test (`tools/harness-train/strata-crosstalk.py`, `64131659`, `--images` `0f73707e`) found nothing: 6 conversations x 25 turns, interleaved, 30% in pairs, **0 of 150 leaked text-only and 0 of 150 with a picture in every turn** (no reply named another conversation's colour; 13 empty replies were our 400-token cap). Strata runs one request at a time (no `--batch`). Our own traces settle it: the passage is in the model's own thinking in 12 film runs, **221 of 3,704 steps (6%)**, from 11-22 on the earlier ISTA build, when our runs were Strata's only client. It is not in Strata's code, data or logs. It reads as a memorized coding-agent session shape. All 221 steps still made a tool call; once in the history it recurs (b3-l 47% of steps, b11-l 20%). A time stamp in the tool result is not the trigger (6.5% after a `<harness>` stamp, 5.8% without). Result posted on the box 18:52 UTC; Strata freed.
- **3D in the chat: the "torn" models had three causes, fixed and merged (2026-11-29, `ea4abd1b`).** Inkling built a game scene's assets headed (five models, a three.js scene never presented, 60-min cap; `deliverables/inkling-game-assets-2026-11-29/NOTES.md`). There is no retopo step. Causes: the chat's `generate_3d` defaulted to 512 since September; TRELLIS.2's own hole fill needs `cumesh`, absent on the Mac, so meshes kept thousands of pinholes; the bake's one decimation to 300K faces shattered them (tank 4 pieces to 14,020). Fixed: TRELLIS.2's reference clean-up on the CPU (tank 1,247 pieces, pinholes closed, +7-12 s); a token budget steps big 1024 subjects to 768; the chat defaults to medium at 32 GB and up, low (now cleaned) on 24 GB, since a 1024 job alone peaks at 12 GB; the engine releases an idle warm TRELLIS worker before a heavy picture (it held pictures 5 min); right-drag pans the 3D card, clamped to the model's box (checked in the app); the room-maker stops asking a remote chat model to park every 5 s. 1024 with the fixes matches the CUDA reference by eye (`versus/sheet-soldier.png`). Typechecks clean, 65 unit + 7 engine tests pass on the merge. Not seen in the app: the warm release. Not rebuilt into the installed app.
- **Hi3D ring artifacts fixed (2026-11-29, `e5044e51`).** The seal before Hi3D never filled TRELLIS's leaky surfaces, so Hi3D got a hollow one-voxel skin and drew wood-grain rings from the inside wall on every weight variant; with no seal, thin parts shred (jet canopy, rotors as combs). `make_watertight` now dilates a voxel, floods the outside from the border, keeps the rest solid and re-surfaces a lightly blurred copy. Sheets looked at (`deliverables/hi3d-variants-2026-11-28/sheets/`): mug rings gone, jet canopy whole, rotors solid blades. w8a8 = int8 = fp16 to the eye, so the M5 keeps w8a8. Python suite 114/115 (the one failure, splatmesh, needs `rtree`, absent from the Hi3D venv; not this change).
- **Admission fix merged (2026-11-29, `17bf1e97`).** Heavy jobs wait while a chat model loads and for 30 s after it lands, then admit on a fresh reading and park the chat model for room when needed; MLX chat servers load their weights before "ready"; Kapitsa can be parked for room when main sees nothing using it. Headed (SenseNova-Loop 9B on): 3D admitted after 36 s, 512 in 114 s; speech read back by Parakeet. Typecheck clean; gen + inference tests 551/551. The 82% reading was `kern.memorystatus_level`, which counts compressible memory as free (idle 9B resident: level 75-80%, available 31%); measured-peak admission now reads `memoryAvailable` (`26152b36`). Headed: the idle 9B parked, 512 chain in 103 s with no pause (114 s and two pauses before), chat model back after. Pictures and audio moved too (`4aa14bea`): beside the idle 9B a Turbo picture on the level wrote ~1.2 GB to swap (43.6k swapouts/s); on available (x1.15+1 headroom, no derived reserve; a Settings reserve still applies) it is held, the 9B parked, 81 s, swap I/O peak 1,013 p/s; with no chat model it runs at once (48 s). A voice clip beside the idle 9B fits and runs; macOS compresses the idle model for one second (76 MB to swap), left as is.
- **Speech, dictation and isolation were broken by the shelf move (found 2026-11-29).** huggingface_hub's shared-blob links are relative, and the 11-28 move to `~/Bobble/Models` shelves broke all 8 (CustomVoice x2, FluidVoice, Parakeet, Whisper turbo, isolator). Fixed and merged (`a66a6780`): downloads run without shared blobs (`HF_HUB_DISABLE_SHARED_BLOBS=1`, from main at startup); a repo's outside links become APFS clones before it moves; a boot pass repairs repos already moved, from the store, nothing downloaded. Headed: a CustomVoice clip in 10 s, dictated back exactly. Tests 576/576. Open: store copies stay in `gen3d/hf/hub/blobs` after a model is deleted from its shelf.
- **The freeze guard was down nine hours (2026-11-28 16:01 to 11-29 00:54 PST).** Its SIGHUP handler overrode nohup, so the hang-up at lid-open ended it silently. SIGHUP is now ignored and logged, every stop writes a line (`fe08f3a6`); running again on the fixed code.
- **Generation queue merged (2026-11-28, `35680099`).** Hi3D refine on MLX (opt-in), 3D memory traced (512 geometry 19.3 -> 8.4 GB) and admitted by measured peak; pictures for 3D on Qwen-Image 2.1 and Mage-Flow removed; the voice isolator; built-in voices on Qwen3-TTS CustomVoice (0.6B, the user's pick, as a follow-up); Turbo rebuilt with the 8-bit encoder (12/13 words right first time, 13/13 with the text check). Qwen-Image stays on mflux. Deleting ~81 GB (Mage-Flow, staging, Kokoro), approved.

**Latest (2026-11-22, later).** Installed build `781acb73`.
- **The user's feedback batch, shipped** (`bf79a0dc` … `781acb73`): a projectless chat works in `<chat folder>/workspace`; every tool answer names paths relative to it (the last tool_result handler, `tools/clean-paths.ts`); `see` is gone (render to PNG with `qlmanage` or a browser screenshot, then `read`); the turn-end broken-file check; edits apply what matches (`tools/edit-plan.ts`); a refused write keeps its text in `.held/`; a failed call is one card; one gutter width; 60% hover; no `--help` flash.
- **Iterate, not one-shot.** Measured: 17/18 rewrites were 70–99% the same file; 2/52 writes drafted in the thinking. A near-copy rewrite (write or bash heredoc) is named with `edit`; the first drawing or page says how to look at it; the minimal prompt and `brief-teach.md` say it.
- **Browser screenshots with the canvas closed** were always empty (the hidden view had never been drawn); `captureInHost` draws it in a never-shown window (`c5a5def8`, browser-use-probe).
- **Motion teach, 3 headed runs** (`deliverables/session-2026-11-22/teach-motion*`): run 3 is a real 15-second piece. Bugs found and fixed: the server guard stopped real renders (per-process CPU now), `rm` of scratch went to the reviewer, a wrong-path present counted as shown, the canvas tab missed the new write wording, two probe faults.
- **maya-inkling-mini** on the box: 134/176 tok/s decode, ~2,470 tok/s prefill, tool calls and vision work; headed pelican good but capped (bash-heredoc rewrites, no `edit`). Flash-Next restored after.

**Latest (2026-11-22).**
- **The minimal system is the default** (`deliverables/session-2026-11-22/minimal/compare.md`). Seven designs ran headed on Spark 4B over the same eight tasks.
  - The chat's prompt is ~2K characters (it was 12K): each command in a few words, act and correct, which command makes what, present. The old rules are behind `guide <topic>`.
  - Thinking is capped on every step: 1K tokens for the step that answers the user, 3K for each later step.
  - Fixes at the moment of action, for every prompt:
    - unshown work is answered with the command to present it;
    - `chart` refuses its own help example as data;
    - a typo'd `cd` into the chat's own folder is named;
    - the announced-step nudge no longer overrides a reply that asked a question.
  - Full prompt with the caps and fixes: 40/44 in 1,206 s, against today's 39/44 in 1,807 s. The minimal prompt with the same: 38/44 in 1,470 s, first call at 2 s median.
  - Settings → Harness → System prompt switches back to Full. Subagents and corp roles keep Full.
  - pi measured and kept: 1–6 ms between a tool result and the next request; its cost is ~190 MB per chat.
- **The canvas stays closed while the model works** (shipped 63d73f57). Settings → Appearance brings the old behaviour back.
- **TRELLIS.2 on the box**:
  - It makes a base mesh in 29–57 s. The mug and pear are excellent; the fox is shredded.
  - Hi3D needs a watertight hand-off: it holed the raw TRELLIS pear, and refined it whole after voxel + marching cubes. It also fixed the fox.
  - TRELLIS texturing on the Hi3D mesh gave the best fox.
  - A sphere textured from a brick picture comes out a brick-coloured ball with no bricks.
- **Textures**:
  - Qwen-Image's tileable colour is good.
  - Its "normal map" is not a valid one, and its bricks don't match the colour map. A normal derived from the colour map is right.

**Latest (2026-11-21).**
- **Inkling-2-Mini measured against Qwen3.8-27B** on the box (`deliverables/session-2026-11-21/inkling-vs-qwen.md`).
  - It decodes 1.4× faster (64 vs 47 tok/s), but its prefill halves by 16K.
  - It passed hard code where Qwen ran past its budget. The page tasks ran out on both.
  - Headed in the app: a strong landing page (then a `--help` loop to the cap), and a pelican that met every brief item.
- **Fixes found by those runs** (committed; the app build ships after the comparison):
  - Pillow 13 broke every mflux image model on a fresh uv cache, this Mac's included (pillow<13 now).
  - A loop that only bumps a filename counter is seen (call shapes).
  - A CLI command called as a tool now continues the turn with the right word.
  - `see` renders at its promised width in its own hidden view.
  - A start torn down by a restart is not read as a crash.
- **The UI queue, all seven** (verified headless):
  - menu rows concentric with the menu;
  - an Outlined composer style after Claude's;
  - quick keys and a blue check in the model menu;
  - a tighter chip, with no motion on menu triggers;
  - Claude's menu width;
  - the context popover shows the split.
- **Flash-Next is selectable in Bobble**, served by Strata on the box over Tailscale with a key, with vision on (137–211 tok/s; a 14K prompt in ~4–5 s). Headed: chart 8/8. Strata (ours = upstream v0.2.18) beats llamAmpere for it here (~1.3–1.6× decode, ~6× prefill).
- **Hi3D** measured: it refines surfaces well (pear, fox) and cannot repair a bad shape (mug). 512 in about a minute; 1024 in 3–7 minutes on 24 GB (CPU offload for big meshes). Not wired in.
- **Teacher takeover** built and piloted: 3 runs, 0 usable (a copy of the target, a target named in the teacher's reasoning, a cap). The copy and leak checks catch both. The next round runs headed in the app with vision on and the teacher's thinking off.
- **The canvas stays closed while the model works** (2026-11-22). The work still lands in its tabs; the person opens it. Settings → Appearance → "Open the canvas as Bobble works" brings the old behaviour back. A page the model browses with the canvas closed lives in a hidden view and appears, state intact, when the canvas opens (canvas-follow-probe, browser-use-probe).
- **New rules:** every model run goes headed in the app (training data too); vision is always on when a model has it.
- **One task bank** feeds the box gym and the headed runs: `tools/harness-train/tasks/README.md`.

**Earlier (2026-11-18).**
- **Models another computer serves can be picked on this Mac** (64ba4343, 8a3da421, installed).
  - The start of the Linux port: `~/.bobble/remote-models.json` lists a box's OpenAI-compatible server.
  - It shows under "On other computers" in More models. Picking it launches nothing here; pi talks to the box over Tailscale.
  - Checked headed against Spark on the Linux box: chart 8/8 in 13 s at 83 tok/s.
- **Qwen3.8 Flash-Next (IQ3_XXS) on Strata** is the teacher and the box's model. Strata is built from source on the box. The 76 GB download is in progress at the box's ~5–9 MB/s.
- **Hi3D v1.0** (a geometry refiner after TRELLIS.2/Idol, Linux + NVIDIA only) is being set up there.
- **The step labeller** for the train-the-fix rule is written and tested.

**Earlier (2026-11-17, night).**
- **SenseNova-Loop 9B is the balanced default on 24 and 32 GB** (5fe1ad56). It runs on MLX, text only for now.
- **Headed in-app runs found four engine faults, all fixed:**
  - The decision model beside it pushed memory to 6% free (it now stays off).
  - Node's 300 s body timeout cut its one-call page writes.
  - A flat 10-min blind window would cut them too.
  - mlx_lm.server can lose its generation thread and stay "up"; it is now restarted.
- **With the fixes, its 25-min page turn iterated:** fonts, write, a structure check, an a11y fix, and a hunt for a browser to test-drive. It hit the cap before presenting, with a fatal JS error it had not caught.
- **Training rule saved:** mistakes are prefilled, fixes trained (`train: false`).
- **The box A/B, rechecked:** greybox presents 25/52 against rough-first 14/156, but the 4B alone yields 0–1 keepable runs. That is the case for a target-seeing teacher.
- **~/Desktop/datasets.md:** 20 vetted and ~45 unvetted datasets.

**Earlier (2026-11-17, evening).** SenseNova-Loop-9B measured on this Mac. It is a looped Qwen3.5 VLM under Apache-2.0. On the MLX 6-bit text build: 15.5 tok/s decode at its default 2 loops, against 54 for Spark 4B Q8. Prefill runs at 500–630 t/s, so a 35K-token prompt takes 65 s. Three streams give 34.6 tok/s in total, 11.5 each. One loop decodes at 26 tok/s but agrees with two loops on only 56% of next tokens, so it is not a speed knob. On the same prompts it beats Spark on the hard ones: it got the contest maths right (738) where Spark thought past its budget. Without thinking it wrote the best one-shot landing page measured locally (45 KB, responsive, no errors). With thinking it over-deliberates on making tasks, as Spark does. Its vision build works as a critic and judge: about 40–55 s a page, with roughly 15% invented faults as a critic. As a banded judge it ranks five known pieces 7/6/6/3/2, the order a person gives. Not in the app. The user's main targets for the tuned model are now a held-out HARD bank (`tools/harness-train/make_hard.py`). It has zoom-and-extract tasks on lossless 9600-pixel sheets (25 dense slides; an 80-frame camera contact sheet) and pelican-on-a-bicycle SVGs with a spin. Early submission and a low visual bar fail: new `zoomed`, `animated`, `judgeMin` and `honest` checks, and `judge.py`. Also today: the `see` command (a page or drawing as words for a blind model, with the generated-look tells), the max-effort/no-template spec (MAX-EFFORT.md), and on-policy-only training data. The box A/B, greybox against rough-first, was still running when the tailnet went down on this Mac (Tailscale stopped), so it is unchecked. **Earlier (2026-11-17).** The first model tuned to the harness. Spark-X2.6 4B with a LoRA (pilot 2, Q8_0) and the short runtime prompt passes 45 of 46 runs of held-out tasks; the untuned model with today's full prompt passes 44. The tuned one makes 43% fewer tool calls (2.09 against 3.67), takes a third less time (24 s against 36 s), and its first request is a quarter the size (923 tokens against 3,772), a third of the prefill per task. Untuned, the short prompt alone drops it to 72%. The data came from the same 4B with a cheat sheet beside its prompt, not from a larger model, and the LoRA trained in 18 minutes with Unsloth on the 3090 Ti box (`tools/harness-train`, ROADMAP §6). Outside the bank, on 31 tasks from families it never trained on (knowledge, reasoning, a format to the letter, short writing, drawings and pages, ambiguous requests), it passes 61 of 62 runs against 53 for the untuned model with the full prompt, at 0.65 calls and 17 s against 1.81 and 43 s; knowledge and reasoning are equal (16/16, 12/12). Not measured yet: long multi-step work, computer use and the other connectors, so it is not in the app. Idol (one picture to a 3D splat) now runs end to end on the app's ComfyUI and gives a coloured mesh and coloured quads; not yet run inside the app. Before that (2026-11-15/16), the reading layer: a long file or page comes back as its outline and the passages that match the request (A/B on Spark, five questions: the same 5/5 answers, 297 s to 143 s, 68.8K to 40.4K tokens prefilled). Previous (2026-11-15): Three outside items read for the user and added to the watch list (ROADMAP-LATEST): Idol (one image to a 3D splat in seconds; the app's ComfyUI already has its nodes, a 3.34 GB ungated repack; a splat, not a mesh), Vimoo-1.0-Lite (video; Apache-2.0, an official MLX port, but BF16 only, so it needs quantizing to fit 24 GB), SparseRead (sparse file reading for agents; take the idea behind our own `read`, not its six-tool Pi extension), plus mlx-serve (an MLX engine with builds of most of our gen stack). Nothing downloaded. Previous (2026-11-14): No mark or name on the new-chat screen or above the sidebar; the in-chat model picker's search is a line, not a box, and models already on this Mac show no size; user bubbles have a 12 px corner (was 16). The input bar's keys, after the user's second look: every control on the card and the ledge lights up as the same rounded rectangle (8 px corner, one grey), the card's keys are one 30 px size with 18 px glyphs at one stroke, the info button is gone, and the buttons sit 4 px under the text instead of 16. Then, the user's third look ("not clean looking, border is way too prominent"): Stop, Pause, Resume, Discard and the dictation keys are plain glyphs like ↵, no box, and the card's edge is a hairline. The context ring, fourth look: hover is one line of text, click a small panel (the line, a coloured bar, Compact, how far to auto-compact). Before that, the usability batch from the user's 2026-11-13 notes. New chat adds no sidebar row until Enter, and the row is never removed except by Delete: the harness makes pi write a chat from its first sent message, so a stopped, held or quit first turn keeps it. What is typed in any chat (text, files, pictures, pastes) is kept per chat across switches and quits. The composer: a bigger +, a plain ↵ send with a grey key on hover and no colour, the mic at the far right as in Claude's, a firmer card. The context ring hovers for the number and clicks open what fills the window, in colour. The sidebar's row menus copy Claude's layout and sizes, with letter shortcuts. The resize test's three failures are fixed: a screenshot dragged from its thumbnail is copied before macOS deletes it, a path typed with a plain space where the file's name has U+202F finds the file, and a picture the model presents from anywhere draws in the canvas. Breeze-TTS-2 is on the watch list (non-commercial license, CUDA only). Previous (2026-11-13): native effort on the slider, office editors sleep, motion says blank or still, Raon-1 nano tested, H3-Image blocked by its license.

**Branch.** `fix/chat-area-polish`, the drop-ins merged. Not pushed.

**Resumed 2026-10-21 after the 10-20 pause.** The long-context work and the user's 10-20 UI batch are done, merged on `fix/chat-area-polish` and installed. The bench agent's three harness-loop commits (worktree `agent-ae670a407d49eaecb`) are still unmerged, waiting on the user.

**Waiting on the user (§2).** The motion module's font pack (the ten Google Fonts families its blocks name, a few MB, fetched once by `tools/motion-setup/setup.mjs --fonts`); where the module's Chrome headless shell and FFmpeg should come from for an install UI; ~16 GB of disk freed before Bolt E4B's vision weights can be fetched and converted (19 GB free now); the 8.5 GB TRELLIS.2 weights for a 3D run; a Google round-trip test on the real Drive; whether 6-bit (made on this Mac from the 8-bit files) becomes the default for the fast models. Also: a push (the branch is well ahead of `main`); the bench agent's loop fixes; a try of the three workspace editors (Simple | Editor at the top-left); a pick among the neutral palettes (Today, Linen, Tidepool, Graphite; `deliverables/palette-2026-10-17/sheets/`); another try of the rebuilt quick panel (⌘;) and a word on its D′ idea; CI (unblocked). GitHub's old commits are left to GitHub's own clean-up (the user: fine within about a week).

**Open (§7, §8).** 8 reliability gaps, 8 smaller bugs (the quick panel's short-answer one is fixed: its card fits the answer).

**Pinned (the user, 2026-10-09).** Image models to support and suggest: SenseNova-U1.5-8B-MoT and Qwen-Image-2.1-Turbo. One inference engine hyper-optimized for one model on the Mac (as NInfer is for a 5090): wait for Qwen4 27B (announced, hoped to bring the attention upgrades and native drafters) and start the day it lands; Qwen3.8 27B at Q4 is the fallback target.

**Changed this update.**
- **SenseNova-Loop-9B, and the hard targets** (`deliverables/sensenova-2026-11-17/`, `tools/model-scout/`, `tools/harness-train/{make_hard_assets,make_hard,judge}.py`). The speed and task numbers and the judge calibration are in the Latest paragraph. Not done: the model in the app, the hard bank run headed, the box A/B check.
- **The first harness LoRA: pilot 2 matches the full prompt with a quarter of it** (`deliverables/harness-train/compare-pilot2.md`; the user, 2026-11-15/16: "really push fine tuning a model for this harness", "bake things in like system prompts general guidelines, tool call formats", "very straightforward, not replanning", data "aside from running a larger model", Unsloth on the 3090 Ti). Context distillation from the same 4B: the teacher is Spark-X2.6 4B with a cheat sheet after its prompt (`brief.md`: behaviour rules, the 14 commands' reference, the task's hint); the student learns the same verified runs re-rendered with the short prompt (date, folder, which commands exist) and no cheat sheet. 110 tasks in 11 families (quick maths, explanations, quick search, research, reading, charts, diagrams, maths pages, office, files, code), every fifth held out. Held-out, 46 runs each: untuned + full prompt 44/46, 3.67 calls, 36 s, first prompt 3,772 tokens; untuned + short 33/46; pilot 1 + short 32/46 (it learnt the brevity, not the habits: office files made, never presented); **pilot 2 + short 45/46, 2.09 calls, 24 s, 923 tokens, 1,721 prefilled per task** (336 samples, `--help` calls stripped, office weighted ×2, r=64, 3 epochs, 18 min). Office went from 0/8 to 8/8 under the short prompt. I opened the documents: correct and as full as the untuned model's, one with a wrong stat ("1 Decisions agreed" for three). Weakest family: maths pages (1/2; the pass named its file `name.math.json` from the usage line's placeholder). The first pilot 2 evaluation lost 16 of 46 runs to the Mac sleeping and was re-run whole; one run of the re-run was lost to its app closing and re-run alone. **Outside the bank** (`tools/harness-train/tasks/outside.jsonl`, `deliverables/harness-train/compare-outside.md`): 31 tasks from families it never trained on, two runs each. Untuned + full prompt 53/62, 1.81 calls, 43 s; untuned + short 49/62; **pilot 2 + short 61/62, 0.65 calls, 17 s**. Equal on knowledge (16/16) and reasoning (12/12) in all three; better on ambiguous requests (5/6 asked what was meant, against 2/6: the untuned model went through other chats' folders looking for "it", 44 calls once) and on drawings and pages (8/8 against 5/8; two untuned pages were one `write` still streaming at the five-minute cap). I looked at what they made (`deliverables/harness-train/outside-look.png`): the tuned sun is the nicer one, its house the weakest picture of the set (an orange box with windows), and the untuned bakery page the more designed one. Its one miss: asked "Make me a chart.", it asked what data, then drew one from invented numbers anyway. Not measured: long multi-step work, computer use and the other connectors.
- **`read` of a web address points at `web fetch`** (`ebad8909`). MEASURED in the gym: 137 `read` calls on a URL, each answered ENOENT on the URL glued to the folder; one run read the same URL five times. Now answered like curl's: the page reader's command for the chat's mode. 2,194 harness tests pass.
- **The gym keeps the Mac awake and the app's output** (`ebad8909`): caffeinate for its own lifetime, each app's main-process log kept, and a run lost to a closed app named so it can be re-run.
- **The reading layer** (`43793994`; the user: SparseRead "a good context managing layer"). A long `read`, `web fetch` or `browser read` comes back as its size, an outline with line numbers and the passages that match the request, quoted exactly; the whole text is one bounded `read` away (pages saved as `~/.bobble/reading/page-N.md`). Found on the way: a 34 KB HTML file read as "empty" because the read's header was a bare path; the header now says its lines and characters.
- **The SparkVL vision encoder on the box, tested** (the user: "a vision encoder trained for spark … you can test it out"). Right on a simple render ("a red cube and a blue sphere") and a photo of a mug; wrong on a slide's title, a chart value came back as coordinates, and a chat screenshot's question was echoed. It needs general image-question and OCR data before harness work (ROADMAP §6).
- **Idol: one picture to a coloured mesh and coloured quads** (`1d250d6e`; `deliverables/idol-2026-11-17/`; the user: "it seems like it should be very doable to get a mesh and run quad retopo on idol"). The app's own graph, exported from `comfy-workflow.ts` and run through ComfyUI 0.37 on MPS on a mug, a pear and a fox: 87–94 s a picture (Turbo, 5 steps), 10.9 GB peak, the splat and the mesh both saved. Run for the first time, it was refused twice at queue time (the preprocess node's inputs are `erode_radius`/`size`; SaveGLB's one input is `mesh`), and the earlier runs had hidden that because ComfyUI runs the outputs that do validate. ComfyUI's SplatToMesh at the old level 0.6 gives a shell full of holes at 3–5M triangles; a four-setting sweep picked level 0.2, 20 smoothing passes, a 256 grid (most holes closed, half the triangles). Quad retopology (QuadriFlow, the app's worker) then lost the colour: the loader dropped a glTF's COLOR_0 when the primitive also has a material, which is what SplatToMesh writes. Fixed; the quads now carry the colour (`quads-comfy-vs-ours.png`). Our own splat-to-mesh (`_splatmesh`, closed and smooth, 200K faces in 2–4 s) came out upside down; turned upright. From its mesh the quads are clean and take 109 s; from SplatToMesh's they are crumpled and take 563 s at 11.5 GB. It is not wired into the app yet, and the in-app probe (`MODEL=idol` in `comfy3d-probe.mjs`) waits for the Mac to be on power (the retopo runs took the battery from 44% to 18%). 120 Python tests, 225 gen-service tests pass.
- **Scouted Idol, Vimoo-1.0-Lite, SparseRead, mlx-serve** (the user, 2026-11-15: "check this out", Idol "a really good fast 3d option"). Read from their cards and code, not run; the four rows in ROADMAP-LATEST's watch list carry the sizes, licenses and what each needs here. Nothing downloaded.
- **No name or mark at the top** (`deliverables/chrome-2026-11-14/`). The user: "remove the 'bobble' text from both the top left and the centered area when starting a new chat", then "also remove the logo/mark beside it". The sidebar's identity row (mark + "Bobble") and the new-chat screen's lead (the 48 px mark + "Bobble") are gone, with their styles. MEASURED: the sidebar's first row now starts at 48 px, right under the traffic lights (was 84). The account row at the sidebar's foot ("Bobble · Local") was not asked about and stays. `BobbleMark.tsx` has no users now and is kept.
- **The in-chat model picker** (`deliverables/model-picker-2026-11-14/before-after-light.png`). The user: "in the model manager instead of the search bar being a box just make it no color change and a not edge to edge horizontal line with the search above it at the top", then "no sorry revert this in the dedicated models page, I meant the inline in chat model picker, by the way also don't display sizes next to downloaded models". The Models page's search was changed and then reverted before anything was committed. In the picker's More models flyout the search had a 4 % grey box. It is now plain text at the top, over a hairline that stops 13 px short of each side. A model on this Mac shows no size there or in the menu's Pinned and Presets rows (MEASURED: 14 + 12 sizes before, 0 after). A model not downloaded still shows what it would fetch. The selector probe's three "Manage models still draws a chevron" failures are stale (that row went on 10-25); they fail the same on the committed build.
- **User bubbles, a sharper corner** (`deliverables/bubble-2026-11-14/before-after.png`). The user: "a very slightly sharper edge, less beveled corners". Bobble's `bubble` radius is 12 px (was 16) in both modes, in `packages/themes/src/tokens.ts`; the edit box and the explain chips share the token.
- **The context ring, simpler** (`deliverables/composer-2026-11-14d/`). The user: "too many words too much complexity and spacing in the context area, hover can just show no visual just some text saying n/nk context n%, clicking can show a colored bar, that text off to the left side above the colored fill bar instead of centered over the button and then a compact button and then maybe some text saying nk until autocompact". Hover is now a plain tooltip, "6.1k/16.4k context · 37%" (measured: no picture in it). Click opens a 248 px panel, 86 px tall: that line at the left over the coloured bar, then Compact and "8.2k until auto-compact". Before, the hover was a card with a bar and three lines, and the click opened the Overview's whole Context card in a 340 px popover. The countdown is to the line the harness lets pi compact at (the window less an eighth, `packages/harness/src/compaction-reserve.ts`, now shared with the gate so the two cannot drift); past it the panel says "Auto-compacts next turn". The breakdown by part stays in the Overview panel, whose card lost the popover mode it had only for the ring.
- **The input bar's keys, one shape** (`deliverables/composer-2026-11-14b/before-after-{light,ring}.png`). The user: "hover highlight shape needs to be all the same not pill circle and rounded rect sometimes, just have it always rounded rect, sizing needs to be more or less consistent"; "remove the info button totally"; "thin the send button"; the +, send and mic "vertically closer to the input area so there isn't a dead area", "a bit smaller … but keep them the same size and stroke". Measured before (`composer-look.mjs`, every control hovered): corners of 10 px (+, ↵, mic, info), 7.5 px (model chip), a 999 px circle (context ring) and two 9999 px pills (folder, effort); heights 34 and 24; greys of 7 % and 4 %; glyphs 20/20/19 px at strokes 1.7/1.9/1.7; 16 px between the text and the buttons. Now, both themes: every lit shape 8 px; the card's +, model chip, ↵ and mic (and Stop, Pause, Resume, Discard and the dictation row's keys in their place) 30 px tall; the ledge's folder, ring and effort 24 px; one grey (7 % light, 10 % dark; Full access keeps its red); +, ↵ and mic 18 px glyphs at stroke 1.5; the info button and its card removed; 4 px between the text and the buttons, and the strip left reads as the text box (the I-beam; a click there puts the caret in). The checks still pass (New chat adds no row, drafts survive a switch and a reload, Enter adds the row, P pins).
- **No containers, a quieter edge** (`deliverables/composer-2026-11-14c/before-after-busy.png`). The user, on the build above: "these style changes are not clean looking, border is way too prominent and the pause/play + stop buttons shouldn't have a container like that, just like the send button redesign". Stop and Resume were a solid ink key and Pause and Discard a grey one; the dictation row's × and ✓ a grey disc and an accent disc. All are now plain glyphs on the same 30 px key, no fill at rest (measured: transparent, no ring), the grey key only under the pointer; Stop and Resume dark like ↵, Pause and Discard grey like + and the mic. The card's edge was `border-default` at rest and `border-strong` while typing. MEASURED focused: 194 on a 249 face in light, 82 on 28 in dark. It is now 6 % ink at rest and 9 % while typing: 226 on 249, 48 on 28. The dark top rim is 3 % (was 7 %), and the ledge's outline 4.5 % in both themes. Paused and the dictation row were not shot: they need a held reply or a live microphone, and they use the same classes as the measured keys.
- **New chat, kept from Enter** (the user: "when new chat button is clicked, nothing new appears in the sidebar … only when the enter button is clicked is it added to the chats area, never before and never removed until you click delete"). The row shows once the chat has a message or a send in flight. pi wrote a chat only once the model had replied, so a first turn stopped, held or cut off by quitting was never on disk; the harness now writes it from the first message (`packages/harness/src/session/persist-first-message.ts`, tested against pi's own SessionManager). Checked headless (`composer-look.mjs CHECKS=1`, both themes): New chat 2 → 2 rows, Enter 2 → 3.
- **Drafts stay with their chat** (the user: "files, images, text, pastes etc. persists"). Per chat in the app's storage, pictures as their files; the unsent new chat has its own. Checked: a draft survives going to another chat and back and a reload, another chat's draft does not leak in, a sent draft does not come back.
- **The input bar** (`deliverables/composer-2026-11-13/before-after-{light,dark}.png`). The user: "papery", the + "too small", the mic "something about it", the send "generic"; then a reference: a plain ↵ with a grey key on hover and no colour, the mic on the right as in Claude's. The card has a drawn edge, a lit top rim and a faint fall of light; the ledge sits in its shadow instead of casting its own; + and mic are 20 px glyphs on 34 px keys (the mic now Hugeicons Mic02: Mic01 is drawn off-centre); send is ↵ (CornerDownLeft), muted when there is nothing to send; Stop and Resume are a solid ink key in its place.
- **The context ring: hover and click** (the user: "could be hover and clickable for more information"; then "make the context bar more colorful"). Hover: the percentage first, a bar in one teal → accent → pink gradient whose colour at its tip says how full, tokens used and free. Click: the Overview panel's own Context card (what fills it, each tool's size, Compact) above the ring. The info card reads Read / Wrote / Tool calls / Took, without arrows, the asterisk or "0ms".
- **Menus like Claude's** (the user's side-by-side). Measured from the two screenshots: Claude's ~177 pt wide, text from 16 pt, ~29 pt rows, letters on the right; ours had the same row height and font but an icon column (text at 44 pt) and 205 pt. The chat and project row menus are words only now, 176 px, separators aligned to the text, and a letter that chooses its row while the menu is open (P pin, R rename, D delete; checked: P pins and closes).
- **The resize test** (the user's real test: an image dragged in, then "resize to 448²"; sessions read: LFM3 Omni 2B ×3, Spark 4B ×1). Three causes, fixed: (1) a screenshot dragged from macOS's floating thumbnail is a screencaptureui temp file that is gone (and unlistable) a moment later; the composer copies a temp-folder file into `~/Bobble/attachments` before the message names it. (2) macOS puts a narrow no-break space (U+202F) before AM/PM in screenshot names; a path typed with a plain space now finds the file in `read`/`write`/`edit` and in bash (quoted or backslash-escaped), when exactly one lookalike exists, and the result says so. (3) The presented picture drew blank in the canvas because it was outside the app's folders; a presented or opened picture, film, sound or PDF is handed to the viewer (everything else stays fenced). Checked live, headed (Spark-X2.6 4B Q8_0, `deliverables/files-2026-11-14/`): asked to resize a file typed with a plain space where its name has U+202F, every quoted absolute path found the real file with the note attached; it wrote a real 448×448 PNG beside the original and presented it, and it drew in the chat card and the canvas though the folder is outside the app's. One gap the run showed, fixed after it: a quoted name relative to a leading `cd` (`cd "…/Shots" && convert "Screenshot … PM.png"`) is corrected too now. The model spent 10 of its 23 calls on ImageMagick's `-resize 448x448` keeping the aspect (448×301) before switching to PIL; the result was right (316 s).
- **Raon-1 nano on the Recommended tab and in the engine panel.** Its catalog commit left two tests failing (an engine variant with no Recommended row and no engine-panel row); both rows added, `llamacpp-raon` wired to its variant.
- **Breeze-TTS-2 on the watch list** (the user: "a really good one" for voice and audio). 3B, 7.7 GB, English and Chinese, cloning and designed voices; research and non-commercial license and CUDA only as published, so an opt-in module after a Mac port, never a default.
- **The canvas tab strip: no hard cut, again** (`5ad966c9`; `deliverables/canvas-tab-cut-2026-10-25/tabs-before-after.png`). The user, watching run 7: "why has the hard cutoff here made a return". A present opens its tab first and sets the note under the title a moment later. The selected tab widened past the + and nothing scrolled it back, and as the raised tab it sat over the end fade, so it stopped flat ("Sales C" against the +). Now a selected tab that grows is scrolled back whole. A tab cut at the end fades even when selected, with the seam fading in under it, checked at 4x: no step where the seam starts again. An unselected tab at the end fades as before.
- **The file picker stays inside the canvas** (`5ad966c9`; `deliverables/canvas-tab-cut-2026-10-25/picker-before-after.png`). The user: "this rendering below the chat area is also unacceptable". In a narrow canvas the folder button's picker hung 17 px past the canvas's left edge, where it was cut. It now slides right to clear that edge (8 px inside) and narrows when the canvas is thinner than it.
- **Vision under a model without it greys whole** (`92e432d3`; `deliverables/vision-row-2026-10-25/before-after.png`). The user: "why is the text and all not greyed out also?" Only the switch dimmed. The icon and both lines now go to the same half strength, in the Overview and in the engine menu; nothing changes under a model that sees.
- **Corp run 7, the data tool on the run-6 build: 100 minutes, time limit** (`deliverables/corp-2026-10-25/REPORT.md`, run 7). Every run-6 fix held: replies on their own job, follow-ups added to the running job, compaction 5 times in 124 messages (9 in 64 in run 6). What landed is a text CLI that reads the real file: 293 data rows, BOM and TOTAL row handled. It prints all 293 rows under a "first 20 shown" label (the engineer's fix changed the words, not the table), and none of the data's problems. Four harness bugs, fixed after it:
  - `ls` of `~/Desktop/sales-data 2>/dev/null; echo …` came back "Path not found", so the manager planned around a CSV it thought was missing. `ls`, `find` and `grep` now answer a command line as one, and say whether its folder is there (`aa40c62b`).
  - The test kit `request_test_tools` granted never reached the manager's persistent session: it had no shell for the last 66 minutes. A grant now works in the same turn (`80394613`).
  - The tester's eleven writes after `cd .scratch` were refused as "the product" (`25e62afb`).
  - `read` of a folder gave a raw EISDIR; it now answers with the folder's contents (`35d4f170`).
- **Orqo Hype v1, tested** (`deliverables/orqo-2026-10-25/REPORT.md`, `overview.png`). A 7B (Qwen2.5-Coder LoRA, 4.68 GB) that writes only HyperFrames compositions. It runs at 52–58 tok/s here. The brief alone gives no composition (0/6). Prompted in stages, 12 of 12 rendered through the sealed renderer, and with our guidance (bundled fonts, the brief's language and words) 3 of 6 are presentable: overlaps and off-brief palettes in the rest. A candidate `motion compose` path beside the blocks, with a lint → fix loop and the font pack; not a default. The bench that measured it is general: `packages/gen-tools/src/motion/compose-bench.live.test.ts`. In the library, not in the catalog.
- **The model menu, cleaned up** (`c0e674f2`; `deliverables/model-menu-2026-10-25/light-before-after.png`). The user, beside Anthropic's: no Manage models link; dividers inset; the pinned list reserved a scrollbar gutter, so its hover stopped 10 px short and its sizes sat 10 px left (measured 15 vs 5 px, 45 vs 35 px; now 5/5, 35/35); a model not on this Mac is greyed, never highlights, shows its size at rest and the Download button only under the pointer, and the button has its own hover (darker, ringed). Enter on such a row starts its download.
- **One Search** (`de213c59`; `deliverables/search-2026-10-25/search-after.png`). The user: "a unified search interface (anthropic for reference) rather than the current inline chat search". The sidebar's Search row and ⌘K open one modal: the field and a close, tabs All · Chats · Projects · Scheduled · Commands (← → change type), Recents and Actions when nothing is typed, chats matched by what was said in them with the matching line, routines that open in Scheduled, a footer of the keys. The sidebar's filter field is gone.
- **Scrolling down is never pulled back** (`625653c7`; `deliverables/scroll-2026-10-25/`). The user: "scrolling down gets pushed back up with some jitter". After a click on a chain header the thread held that header for 800 ms, and the reader's own wheel did not end it: measured 16 of 16 wheel steps pushed back, 0 px travelled. Now any wheel, key, touch or scroll position the thread did not set ends the hold (and the restore after a chat switch): 0 pushbacks, 800 px travelled, and a still click keeps its header in place (0 px). A real-model turn watched every frame through two scroll tests saw no pushback either way.
- **tok/s is each reply's own** (`fb1987fc`). Every footer showed the server's running average — the same "~31 tok/s" under two replies, "~0" after idle. Each reply now shows its output over its own decode windows, stamped live (measured: 47 and 40 tok/s for two replies; 42.1 over the turn). The icon is a dial with its needle over (DashboardSpeed01).
- **One clock** (`fb1987fc`). The live head counted the turn while "Worked for" counted only tool calls (12 s on the clock, then "Worked for 5s"). The head counts the chain, and "Worked for" is the same span, to when it stopped being live: measured 6m 54s on the clock, "Worked for 6m 55s".
- **No "Worked" in the gap before a steer** (`fb1987fc`). An agent_end nudge sends another run after the turn ends; the chat read the gap as finished. The harness says `harness-continuing` until that run starts. (The past tense between two steps, the other flash, was fixed in `64bdbf88` and is not installed yet.)
- **Vision reads off under a model without it** (`4784097c`; `deliverables/chat-live-2026-10-25/vision-before-after.png`): Spark's overview read "Vision · Lets the model see pictures", on; now off, disabled, "This model can't see pictures".
- **Corp run 6, the data tool on the fixed build: finished by itself in 73 minutes** (`deliverables/corp-2026-10-25/REPORT.md`, run 6). Every run-5 fix held: no fake "came back" replies, a dozen follow-ups correctly added to the engineer's running job, no false "there is no file", a desktop window that opens on a Mac. The tool's counts match the truth except the TOTAL row and the repeated header; still no revenue totals (the contract narrowed again), and the manager's final reply claims a TOTAL-row check the tool contradicts. Five harness bugs it found, fixed after it:
  - every role reply came back one job late, because pi compacts at the end of a turn and the reply was read from the rebuilt context (`562ed9de`, now read from the turn's own `message_end`): the auditor's written audit reached the manager as "no written report";
  - an answer to a busy sender waited for its turn to end — four answers, twenty minutes (`562ed9de`, now at its next tool result);
  - compaction before almost every turn, because the keep budget ignored ~10k of prompt and tools (`00de469b`);
  - a python heredoc's `> 0` refused as a write to "the product" (`6c991f62`); `--info` missing from the no-window flags (`622dc5b2`).
  - Also new: a role that did work and wrote nothing is asked once for its reply (`0b2d6a8f`). Not yet in a run.
- **Live rows: "Thinking", "Working", no ellipsis, no past tense until done** (`64bdbf88`, `5dad5891`; `deliverables/live-row-2026-10-25/live-row-before-after.png`). The user: "no '...' on the thinking text", and "it can't go to a past tense verb until it's totally done … worked means it's all done". Between two steps a live chain read "Ran a command, thought 7s"; it reads "Working 7s" now, and the past tense waits for the reply's words or the turn's end.
- **Role and subagent clocks count the work, from the first view** (`d94d14c4`). The user: "timer must actually go and be correct, not appear on first view eg. for subagents and corp roles". Their running calls had no running flag, so they read "Queued" with no clock; and their start times were when the chat was opened. Both fixed: a chat opened five minutes into a turn and three into a command reads "Running a command 5m 2s" with the command at 3m 2s (before: "Ran a command 5m 2s", the command "Queued").
- **The subchat tree is one piece** (`bf3357de`; `deliverables/live-row-2026-10-25/tree-before-after.png`). The user: "awkwardly folded together not one coherent part, there's visible overlap … the shimmer should be clean not only going halfway up, also make this one more subtle not total white ever". Every joint was two anti-aliased strokes on the same pixels (measured on the trunk: 80 to 132 before, a single 81 after). The band now runs the whole line into the working row and peaks at about 165 of 255, not white. The Subagents panel's tree likewise.
- **"Getting this ready" only when it is** (`17052f14`; `deliverables/prefill-pill-2026-10-25/before-after.png`). The user: "what is the 'getting this ready' doing here? that appears way too much when things are already running or happening". The composer primed its chat on every return to the window, and during a corp run the prime queued behind the team on the model server, with the pill up for as long as it waited. Reproduced in a real corp run (focus returns every 14 s, the window watched every 100 ms): the pill was up at 20 of 21 returns before, 0 of 21 after. Main now refuses a prime while a turn, subagent, corp or scheduled run holds the model, cancels one when a run starts, and tells the window when the model is free; a corp chat never primes (its next message goes to the CEO).
- **A role's chat keeps a real clock and its Done** (`f2349878`; `deliverables/role-chat-done-2026-10-25/before-after.png`). The user: "29882379m 19s … that time is wrong", and Done "and yet then come back to being generating … a block is either still in progress or it's done". The corp's messages carry timestamp 0, so the clock counted from 1970; an impossible start now falls back to when the work was first seen. Between two steps no block streams, so a role's chain printed Done and took it back; the role's own working state decides now (a "Processing…" ring stands there instead). Before: 29882558m, Done mid-turn. After: 4 s, 7 s, Done once the role stops.
- **The corp chat said nothing in the real app** (`6a2f0cdf`). Walking the user into the manager's chat pins the manager, and the pinned view drew nothing in the user's thread. It says "Orchestrating" with the clock now, measured in a real run (24 s → 1m 41s).
- **Corp runs on Spark-X2.6 4B** (`deliverables/corp-2026-10-25/REPORT.md`). The user: "I have much higher hopes for it working with our newfound success in spark 2.6 … you can try runs and utilize the machine for this purpose for the next 12 hours". Godot sample game, forced corporation, effort Max.
  - Run 1 (73 min): the scene did not load. Seven harness defects, all fixed and merged: corp roles' `bash` ran in the app's own folder (`6969ba7f`); the final check fired while the engineer was still working, three times, and told the manager "IT DOES NOT LOAD" (`6969ba7f`; run 2's log: "work still out, no check yet"); an empty folder was told to fix errors (`10ebdf9b`); `find /` ran to the 5-minute limit and swapped the Mac because a later bounded `find` excused it (`10ebdf9b`); a Mach-O `read` as 36k tokens of noise (`07f31a19`); commands typed into `read` (`10ebdf9b`); a thinking budget larger than the output cap (`07f31a19`).
  - Run 2 (stopped by me at 40 min): run 1's defects gone; the engineer spent ~70 of 88 calls trying to attach a script to a scene. `godot new` now makes the main scene already running `main.gd` (`481ed22d`, live-tested), the guidance says write the game there (`93f1fb89`), `godot script` errors name your own file and quote the line (`60fc6ad3`), and a bash line that writes or runs no longer counts as "only reading" (`f1bbb2fa`).
  - Run 3 (32 min, finished): a project that loads but runs nothing — a grey window with one label. Its script was given to `ext_resource =` instead of `script =`, which Godot accepts silently, and Spark could not see its own screenshot ("Current model does not support images"). Fixed: `godot check`, `godot scene` and the final check name a script no node runs (`034c17e5`, `6643b74c`); a new project.godot typed by hand is answered with `godot new` (`445ed2f4`); `godot shot` says how much of the frame is one flat colour, a blind model's only view of it (`95c6a078`); the manager, which loads no harness extension, gets the command-in-read note too (`6d479f11`).
  - Run 4 (100 min, time limit, four engineers): the scene still does not parse. The engineer ran Godot in a window 28 times (`godot --editor`) — now refused with `--headless` (`a233dd76`) — and typed a Godot 3 scene by hand. Fixed after it: a `.tscn` or `.gd` written into a Godot project is loaded by Godot at the write, and its parse error, with the line, is the write's own result (`be9cb775`, live-tested on run 4's scene).
  - Run 5 (90 min, time limit; the data tool over a messy CSV with a known answer, on the build before the audit): one Python file that parses and whose counts match the truth (12 duplicates, 20 blank amounts, the repeated header, the TOTAL row), but no revenue or region totals (the contract narrowed "what's actually in it" to a list of quirks) and no window on a Mac (gated on DISPLAY, never set on macOS). Five harness bugs, fixed (`3ddef9ed`): every "standby" to a busy engineer came back to the manager as its answer and woke it to send another (~20 times); corp roles have no `workspaceRoot`, so a failed edit said an existing file did not exist and the workspace-delete guard had no root; `script.py --report` refused for the `mainloop()` in the file; `> /tmp/out.txt` refused as "the product"; and a note now says an empty DISPLAY is not "no screen" on a Mac.
- **The corp chat is never blank** (`0c8aecb0`, `496df5d6`; `deliverables/corp-ui-2026-10-25/compare-*.png`). The user: "no user indication here or anything, should show some 'Orchestrating' or something. it absolutely can't be blank". One working row: the mark, "Orchestrating", the run's clock, a chevron to the Subagents tab ("Getting started" before the team forms). It stands aside while the chat's own turn is the live row.
- **The working row: a loader on the left, a clock before the chevron** (`0c8aecb0`). The user: "show between the working verb and the '>' a timer, and then on the left … some small loading animation … using those 3 little white squares". Every live chain head reads "[mark] Running a command 1m 33s ›": the icon's sliding-tile puzzle at text size, in the line's own ink, and the turn's clock (it carries on across the turn's chains). Better words than the verb, and a set of loaders that change into each other, are on the roadmap (product track).
- **Subchats on a tree** (`0c8aecb0`). The user: "just a line going down that curves to the side branching connecting to the left middle of all the subchat buttons and having the ones currently generate have those branches shimmering". The trunk drops from the chat's icon, each branch curves into its row, and a running row's branch carries the shimmer's band (filmed: six frames, the band moves).
- **The Subagents panel in the app's voice** (`0c8aecb0`). The sidebar's grey section heads (TEAM, PLAN) with the count and fold chevron at the right; the team as the same tree; the working mark on a row that is producing, a quiet ring on a lead waiting ("waiting on Engineer 1", named, said once); no blue gems; sidebar-sized rows.
- **HeyGen's HyperFrames, sealed, as the `motion` commands** (`7dc0849d`, `5cb00a30`, `cc72d1a3`). The user: "why don't we use the actual hyperframes framework/project", then "ensure absolute zero telemetry at all occurring, everything is headless and it's adapted to CLI". `motion blocks | make | look | check | render` over the real CLI (hyperframes 0.8.194), registered only where the module is installed. Sealed three ways: its own opt-outs, a Node preload refusing anything but localhost, and macOS's sandbox denying outbound network and DNS; its HOME is its own. `snapshot` would send frames to Gemini when a key is set, so it always gets `--describe false`. A block's words and colours are written into its page, so render, look and later edits agree; its leftover demo words are named in the result. A motion-graphics `generate_video` now comes back as a real MP4 from a block (live: "Byte Sized" as a kinetic title, 6 s, h264 1080p), not an animated picture. A font pack is built but not fetched (waiting on you).
- **Nemotron-3.5 Bolt E4B, measured** (`81f4e5b2`; `deliverables/bolt-2026-10-25/`). In the catalog with its DFlash drafter on b11756. Q4_K_M: 62.5 tok/s plain, **91.9 with DFlash** (60% of drafted tokens taken), 42.0 paced at half duty; n-gram adds nothing. Its GGUF repo has no vision projector, though the BF16 release sees images. Bake-off (`deliverables/bolt-2026-10-25/REPORT.md`): all four tasks in under 3 minutes — chart 8/8 in 21 s, drawing 8/8 (a weak bicycle, like every model's), motion 6/7 (found the `motion` commands itself), deck 7/8. Its two misses were tool-surface ones, fixed: `--set key "value"` spilled into the block name, quotes kept in values, `--output` for `--out` (`16c2ce21`). The office pipeline's placeholder stat ("N/A") and slide notes no longer reach a deck (`1402bd10`).
- **The top-right buttons no longer snap when the canvas closes** (`f5327dcb`; `deliverables/canvas-close-corner-2026-10-25/trace-close.png`). The user: "when I close the canvas I notice a snap of some top right buttons before a smooth slide". The "Open canvas" button appeared at full width in one frame, so the overview toggle stepped 36 px left before sliding right (and the reverse on open). Its slot now opens on the canvas rail's own clock, two frames in on open as the rail does: 36 px against the slide before, 0 after, both ways (`canvas-close-corner-probe.mjs`).
- **Vision for Spark and the Linux port, planned** (`6c0b826f`, ROADMAP §5 and §6). Spark is text only (`spark2_5`, read from the GGUF). Plan: MoonViT-SO-400M (native resolution, already run by llama.cpp's Kimi-VL support), a projector trained with everything frozen, then LoRA on harness runs with images, with text-only replay and the bake-off as the gate. Linux: ~25k of ~260k lines are Mac-only; ~2 weeks to everything but computer use, 5–6 with it.
- **Canvas and overview together** (`ba65e101`, `facd235c`; `deliverables/canvas-overview-2026-10-23/`). The user: "opening the canvas and then attempting to show the overview rail at the same time causes crazy flickering now", then "the canvas should always be to the right of the rail overview".
  - The browser page is a native view over the canvas, and it only ever heard about resizes. The overview's slide moved the canvas sideways at the same width, so the page was left behind, over the overview (measured: page at x=1073 for a canvas at 776). A move observer now reports moves too, and under a column's slide the page is held beneath its still and raised once, where the canvas settles. Dragging the rail still moves it live.
  - At 1280 px the overview docked for a few frames, then jumped to floating; it now decides on the layout the canvas is sliding to.
  - The row is chat | overview | canvas: the canvas keeps the window's right edge, and the corner buttons sit over the overview's band with the canvas open too.
  - Probes: native page at gaps 0/80/200/1500 ms (before: wrong x at 0, 200 and 1500), no reversals at 1280/1400/1512, `overview-canvas-order-look` docked and floating.
- **The bell, sectioned** (`130d3699`; `deliverables/tray-sections-2026-10-24/`). The user: a grey bar per section "in slightly bigger text, and then a down arrow> (if there's too much)", then "why purple … buttons and bars and such should be larger and it should feel more organized and concise". Needs your input, Alerts, Tasks, Downloads and Loading each sit under a grey head; one with more than three rows folds from it. Every row's words start on one line; a download is its name and amount over a 4 px bar with 26 px buttons; nothing repeats its head.
- **The dark accent is a true electric blue** (`130d3699`): #6b78ff read as lavender on graphite; it is #4e7ffd now (ten degrees toward blue, same lightness step, still not system blue). Light #4152f5 is unchanged.
- **Nothing below the working block** (`71d1313b`; `deliverables/live-chain-last-2026-10-24/`). The user: "the inline cards and all, absolutely nothing in fact should ever be below the current 'thinking'/working block". While a chain works, its cards (a generating card, a chart building, what it just presented) and the reply's finished cards stand above it, so the working row is the reply's last line. When the turn is done they return: under their chains, and at the foot after the words. Keyed moves, so a generating card is not remounted.
- **Nemotron Dory 1.0 4B, running and compared** (`2aa25825`, `3ee19c56`; the bake-off report's Dory section). NVIDIA's looped 4B runs on NVIDIA's own llama.cpp, built from source on first start (upstream PR #30306 is open).
  - Speed: 25 tok/s at the file's 4 loops, 42 at 2, 62 at 1; 2 loops drift KL 0.022 (91% same top token) from 4.
  - Bake-off (same prompts, on screen): chart 8/8 in 108 s and 2 calls, drawing 8/8 in 426 s, motion 7/7 in 599 s and 7 calls, deck 5/8 (redrew its chart three times, out of time before the .pptx). As careful with tools as Spark, 2–5× slower. Spark stays the fast default.
  - Fixed on the way: Dory swapped the Mac (server 11.5 GB at 32k). The app now reads a looped model's real context cost (96 KiB a token, not 288), keeps 4 window checkpoints for a state that large (llama-server's default is 32), and caps the saved conversations below 64k too. Three replies in the app: server 8.1 → 10.7 GB growing before, 8.4 GB flat after; the second reply's first token 32.8 s → 5.7 s; the automatic window 32k → 96k.
- **The bar under a picture fits what made it** (`a2f0d97c`; `deliverables/picture-bar-2026-10-25/`). An image model's picture or a photo of yours keeps "Edit image"; a chart, drawing, page, screenshot or animation frame gets "Ask for a change", which sends the words to the chat as your message, naming the file. The composer's queue-or-send rule is shared, so it waits its turn like a typed message.
- **Queued messages stay under the live reply** (the user, 2026-10-25: "queued messages can stay below").
- **Model runs are on screen for now** (the user: "for now until told otherwise run tests that include model runs (not others) headed"). Look probes stay hidden.
- **Small-model bake-off: Spark-X2.6 4B is the fast default** (`90d03639`, `53eb2295`; `deliverables/visual-quality-2026-10-22/`). The user asked how visual quality looks (office files, Google import, motion, 3D) and which of Nanbeige 4.2 3B, Qwen3.5 4B and Spark works best, then picked Spark. In headless chats with the same prompts, Spark made the only clean deck and reached each tool in the fewest calls. Its scores: motion 7/7 in 234 s, SVG 8/8, chart 7/8 in 21 s. Nanbeige was a fair second: chart 8/8; a deck with a cut-off chart and a garbled title. Qwen3.5 fell into repeated failing calls, about 146 per chat. The fast tier on every Mac up to 32 GB and the start model are Spark now; its floor is 6 GB (smaller than Qwen's 4B); a fresh install starts it on llama.cpp. It sees no images, so vision comes from the balanced picks.
  - What is good across models: the office pipeline's own layouts, the charts, the HyperFrames cards (template-driven, so nearly identical for all three).
  - What is weak: drawings (OmniSVG drew poor bicycles for every model), workbooks (poor for all), and text that overflows its box in a model-made deck. A fitting pass in the office pipeline would fix the overflow.
  - 3D was not tested: the default model's weights (8.5 GB, Comfy-Org/TRELLIS.2) are not on this Mac.
- **Speed, measured** (`e0c33c7b`; `tools/speed-bench/speed-matrix.mjs`, results in `deliverables/speed-2026-10-23/`). For any GGUF it makes the smaller quants on this Mac, scores each against Q8 by KL divergence, and times each quant and speculative method at full speed and paced the way low power paces.
  - Spark: Q8 53.2 tok/s, Q6_K 64.5 (94.5% same top token), Q4_K_M 78.9 (83.8%). n-gram adds nothing on free text.
  - Nanbeige: 35.7 plain; 57.1 with its DSpark drafter on llama.cpp b11756 (65.1 at Q6_K). On the pin its first DSpark request aborts.
  - A drafter on disk is now the default launch (only Calibrate had used one). Nanbeige runs on b11756 with DSpark. MiniCPM5 2B with DSpark on the pin: 84 tok/s.
- **Low power keeps 30 tok/s** (`734b42b0`, `f897c8c5`). The pause share's floor was 0.3, which is 16 tok/s for Spark; it is now the share that keeps 30 tok/s for the running model, learned from its measured speed. That measurement had never worked: the server's timing line never reached the worker for streamed requests (status metrics null on both builds). It now comes from pi's own per-reply count. **Installed 2026-10-24** (with everything through `725db95e`). The in-app low-power check could not finish: the user's Bobble held Nanbeige at a 98k window (about 13 GB), and a second model beside it ran out of GPU memory.
- **The user's UI list, installed** (`tests/e2e/batch-2026-10-23-look.mjs`, shots in `deliverables/batch-2026-10-23/`).
  - Google is "Google", in Google's own four-colour G. Its page lists the accounts on this Mac with Manage, Add account (the Mac's Internet Accounts, Google's own sign-in) and Advanced. A browser sign-in would need a Google-registered app of Bobble's own.
  - Switching Google on no longer switches Apple apps on with all six apps ticked (`48165656`). Google's Mail, Calendar and Contacts join the chat's apps on their own.
  - A Low power switch in the engine menu (`2da0f9e0`).
  - Snappy motion (`764ed4c2`): one block re-values the motion tokens while `<html data-motion="snappy">`. Every transition is about half as long, with no overshoot, a half-pixel hover lift and a barely-there press. Settings → Appearance → Motion → Standard restores the old motion. On by default for the trial.
  - The canvas tab strip fades into the + button; the last tab keeps its edge and curve (`cd3a91b3`).
  - The out-of-memory card shows only for the error a turn ended on (`1d83ad68`); unit-tested, not seen live.
  - Small classifiers on the roadmap (`88533078`).
- **Harness fixes found on the way.**
  - An `edit` on a file that is not there says to `write` it (`fc3f6e87`): Qwen made 105 such edits in one chat.
  - `svg` never draws over a file that is there (`24078b89`): `svg present bicycle.svg` had drawn "present" over Nanbeige's own bicycle.
  - Chart labels read 12k, not "12 thousands" (`f52a654f`).
  - The memory watchdog spares another installed app's processes (`792a883b`): it had killed the user's Bobble's model server.
  - Google's Drive upload imports a .docx, .xlsx or .pptx as a Doc, Sheet or Slides deck (`851187d4`). Not yet tested against a real Drive.
- **Godot as a command** (`6dfdaf63`; `deliverables/godot-2026-10-22/`). The user: "a godot command that runs headless, nothing inside the editor". `godot new | scene | script | run | check | shot | api`, each one run of Godot's own binary against a project folder, registered only where Godot is installed. Headless cannot draw, so `godot shot` runs a real Godot in the background, off-screen, and scales the game's whole frame into the picture. The hang guard had refused every `godot` line; Bobble's own subcommands now pass. The prompt line says "when they name it" (an ordinary game stays a web page): 151 bytes, only where Godot is. Verified with real Godot in temp projects and in the app (`godot-cli-probe.mjs`: all seven commands, each its own row). **Focus, measured with the screen unlocked**: the six headless commands never take it (the probe's focus guard watched them); `godot shot` does for about 0.2-0.3 s, since Godot's macOS app activates itself whenever its window opens (0.8 s before the no-focus setting; a background-only wrapper was worse). Its description tells the model to take one picture when a change is done.
- **Blender in one click** (`8e576995`; roadmap step 3; `deliverables/blender-connect-2026-10-22/`). The user: "one click stuffs maybe, connectors and all". It took four steps inside Blender (find Lab's MCP extension, install it, Allow Online Access, Start). Now the Blender card has Connect Blender: Bobble's own bridge (written from scratch, Lab's wire) goes into each Blender version's `scripts/startup`, which Blender loads on every start. Nothing to enable, no prefs written, the scene untouched, localhost only. Disconnect removes it; an upgraded Blender gets it at app start. The `blender` command's messages now point to Connect. Verified on the real Blender 5.2 headless (throwaway resources folder) and end to end in the app (`blender-connect-probe.mjs`). Installed (after two npm registry timeouts while packaging).
- **On the roadmap (step 3), not done yet**: replayable connector demos that end on real work from a good-case run (the user: "more real examples with actual work to show for it … on the repayable demos"), and the next one-click apps. **Open bug**: quitting Bobble with a model loaded took 83 s, and its app id does not answer the quit Apple Event, so ship-local's polite quit never lands.
- **Connector audit**: of 25 catalog connectors, 11 need an account key and 2 need Docker or a GitHub token; those cannot be one click. The rest already are (one "Add to Bobble"). The next one-click candidates are the creative apps on this Mac: Unity (its official `unity` CLI is installed; today's card is a third-party per-project bridge), Godot 4.7 (no connector; its CLI runs headless), Photoshop (scriptable over AppleScript with no setup) and DaVinci Resolve (needs one scripting preference).
- **The first-60-seconds dead end is gone** (checked, `deliverables/first-minute-2026-10-22/`): a message with no model is held with "no model on this Mac" and Open Models.
- **The accent is an electric blue** (`623af6fc`; `deliverables/accent-2026-10-22/`). The user: "make our accent color, a little brighter/more unique blue". Ultramarine #4152f5 in light (white text 5.6:1) and a periwinkle #6b78ff with dark ink in dark; picked over cobalt and cerulean in the real app. It sits 23° off Apple's system blue and 14° off the agent cursor's glow. The mark and the content hues keep their teal.
- **The overview toggle no longer throws the corner buttons around** (`4b77847c`; `deliverables/overview-snap-2026-10-22/compare-open.png`). They were held in the corner by a transform (compositor) while the panel opened by its width (main thread); when main was busy, the buttons overshot right and slid back. Filmed with the DevTools screencast: 33 px of drift before, 0 after. The hold is now `left`. With the canvas open they still ride with the chat column (held, they would land on the canvas's tabs).
- **Opening the app no longer freezes main for 2 s** (`43c82930`; `deliverables/startup-2026-10-22/SUMMARY.md`). A startup profile with the user's 394 chats: engine folder sizes walked synchronously (1.7 s), every coding agent's `--version` run synchronously (0.7 s), all chats parsed in one go. Now async and cached. Main's longest stall 2.1–2.6 s → under 0.1 s in most runs; the composer is on screen at 1.1–1.5 s instead of 2.8–4.0 s.
- **Long context, live** (`02b1d180`, `9a7ba6f3`, `1f8b16f5`; `deliverables/context-window-2026-10-20/SUMMARY.md`). The user: "budgeting 12gb for model we can have a ~200k context window? that's incredibly usable", then "wire".
  - The window is sized from the model file's real KV cost (Spark 36 KiB a token, Qwen3.5 4B 32 KiB, Gemma 4 E2B 14 KiB, Nanbeige 88 KiB).
  - The first live run found the slider stuck at 32k: the fit was capped by the catalog's old launch window, not the trained one (262k for Qwen3.5). Fixed, and pi is now told the launched window (it had been told 32k while the server ran 128k).
  - Past 32k the automatic window grows only into memory free now, read the way Activity Monitor does (the kernel's own level said 84% free with an app holding 12 GB). Live: 18 GB free → 128k, 7.1 GB → 96k, 3.3 GB → 32k, swapping → 32k.
  - The Context card's slider goes as far as the Mac fits (192k for the 4B), says "128k" not "131.1k", and marks the automatic rung.
  - Spark at depth: 120k filled at 580 tok/s (23 tok/s writing); a follow-up at 179k read in 1 s from the cache (13.8 tok/s). First token 231 ms at 128k, 232 ms at 32k.
- **The chat's five oddities** (merge `b9225eaa`; `deliverables/chat-oddities-2026-10-21/compare/`).
  - Snapped to the top: a chat you come back to now opens where you left it (it opened at its top after a short chat, 205 frames at 0 before, 0 after).
  - "Show more" on a thought grows to fit in 150 ms with the fade lifting.
  - "Getting ready" is said in one place (the top bar) and only during a real warm-up: before, two places at once and untrue in ~270 frames a run; after, 0 and 0.
  - The "100% reading your conversation" ring no longer lingers under the reply's first words (39 frames → 0).
  - An opened thought chain stays open and never says "Done" while the turn runs (it shut itself in ~1,110 of 1,550 frames).
- **Chained CLI commands are their tool, never a terminal** (merge `a557f9f9`; `deliverables/cli-surfaces-2026-10-21/`). `cd x && browser read`, `… | head`, `a; b`, `sleep 1 && …` and `npm run build && browser …` all show the browser and the tool's own row; only plain shell lines get the terminal. `browser find` is a real command now (it had failed), and the `web fetch` flag note no longer misleads. 13 command shapes: 32 failures before, 0 after.
- **The model menu and a preset editor** (merge `43d8e550`; `deliverables/model-selector-2026-10-21/`). Manage models is a button; More models shows On this Mac / Not downloaded, largest first; search is a menu row; presets fold, and are edited in place (re-point, rename, add). Only the pinned list scrolls (the whole menu had). On the Models page, presets are cards with a minus badge, filled by dragging models on and off, with keyboard alternatives.
- **Spark on the Recommended tab and its engine in the engine list** (`53a3c95a`): two tests had failed since it arrived.
- **Spark-X2.6 4B, measured** (`72272873`; logs in `deliverables/spark-2026-10-20/`). It runs on an upstream llama.cpp b11756 engine variant, because the pin predates its architecture. It loads in 2 s and decodes at 55 tok/s unpaced. Its XML tool calls come back as proper tool calls, and all 76 calls across both runs were well formed.
  - "Play today's Wordle": like Nanbeige, it built its own Wordle and played that instead of nytimes.com.
  - Wordle clone: it went to the real NYT page, then spent 15 of 20 minutes grepping NYT's minified bundles. It wrote no files and never reached the server or Chrome.
    - The first 4.5 minutes were on track: the page and dialogs, then the right assets (wordle.css and NYT's design tokens).
    - Once trimming started, it lost its own browser results and redid the walkthrough (5 repeats, all flagged).
    - It then chased "wordle" through JS chunks instead of the word list, and never switched to building.
    - It never broke down: every call was valid, and it adapted its greps to one-line minified files.
    - Spark keeps full history in only 9 of 36 layers, so a 64k window would cost ~2.4 GB and would have avoided the trimming entirely.
- **Low power keeps the fans off** (`5424bc99`, `e7d27a2b`). Low power changed only how a server launched, and a running model held the GPU: the fans came on 90 s into a Spark run.
  - Main now reads the fans every 3 s with `pi-mac --thermal` (the SMC, no privilege), and the supervisor pauses the chat server in 250 ms slices.
  - The share starts at 0.70 and creeps up while the fans are off. A fan coming on backs it off hard and sets a learned ceiling.
  - When the fans run for something else (charging, other apps), it stops holding the model at the floor.
  - Measured live: pacing worked (server stopped 70% of each slice), but the fans stayed at minimum anyway. A clean calibration of the model's own share needs an idle, cool Mac. Installed 2026-10-20.
- **The "huge prefill between tool calls" cause, fixed** (`d1a624c3`). Once a chat outgrew its window, every request trimmed one more old tool result, and each trim broke the prompt cache near its start. Measured on Spark: reuse fell from ~100% to 19–34% for every request. Trims now stay put and take a margin. Simulated over 30 steps: 15 cache breaks before, 4 after. Installed; not yet re-measured live.
- **Roadmap §6 filled in** (the user's tuning brief): what the tuned model must be, and where the data comes from. Online RL in the full harness won't fit one 3090 Ti, so the plan uses a local teacher with a richer brief, keeps only verified runs, adds pairs from the harness's own corrections, and runs GRPO only on short decisions. Scouted: the DLite drafter (strong agentic acceptance; CUDA-only release), REMORY (compaction memory; needs soft-token serving). FlashMask-3 is not for us.
- **Sources in the overview rail** (`57867744`): the Sources card left the chat for a Sources section in the rail (newest first, one row per page, five then Show all). A harness note no longer shows as a page's description. `sources-rail-look.mjs`; images in `deliverables/sources-rail-2026-10-19/`.
- **The Wordle-clone run, replayed and fixed at the call** (`4d748280`; `wordle-clone-probe.mjs`, logs in `deliverables/wordle-clone-2026-10-19/`).
  - No nudge answers an aborted turn. "You ended by saying … the turn stopped there" had blamed the model for a stop it never made.
  - `mkdir -p <folder>/…` from inside that folder is refused with the right path. The nested folder had switched off the file tools' repair, so files landed one and two levels too deep.
  - curl to localhost, a header check and plain-text files run. The replay had its own server check refused twice.
  - A server started with `&` that still writes to the call dies with it; the result now says so and how to keep it. The replay spent about 20 calls on this.
  - `web fetch` of a script-built page (NYT, Figma) says so and points to the browser.
- **An install never quits Bobble mid-task** (`f1d45faf`): the app keeps `~/.bobble/busy.json` while anything runs, and ship-local waits for it. The user's run had been cut off at 21:27 by my install.
- **Roadmap §6: tune a model and a DFlash drafter to the harness.** The process first, any model (Nanbeige likely first): data from our own runs, keep what the run proved good, a fixed benchmark that decides, LoRA, then a drafter trained on the tuned model's outputs.
- **Open from this round (30-minute box, the user's).**
  - Why the first stream aborted 37 s in, and the nudge's retry 2 s in: the abort came from the app (pi's own stop signal), not the harness. The replay with typing mid-turn did not reproduce it. Next: log every `pi:abort` caller in main.
  - Prefill: after a big `write`, llama.cpp kept only 55% of its cache (`f_keep 0.551`). The re-sent tool call does not match what the model generated, so each big write is read again. Next: diff the rendered prompt (`/apply-template`) against the generated tokens.
  - Decode ran about 24 tok/s for a 3B Q8 in low power. Check whether low power's scheduling tier slows Metal work, not just CPU.
  - Low power, as the user asked: the guardian already follows real free memory (other apps, new ones, the session's own processes), and low holds new work earlier. The chat model's window now follows the memory actually free at launch (2026-10-21). Still to do: count the processes the session started (model-run servers, Blender) as ours to stop first.
  - `sources-look.mjs` and `arrival-film.mjs` still look for the old in-chat card.
- **Canvas fixes from the user's try** (`4ee5e8df`; before/after in `deliverables/overview-canvas-2026-10-19/` and `deliverables/terminal-selection-2026-10-19/`).
  - When the canvas leaves too little room, the floating overview sits over the chat column, not the canvas. `overview-canvas-look.mjs`: right edge 1280 px past the chat's 840 before, 840 = 840 after.
  - A browser page slides with the canvas instead of snapping. The page's last frame rides the rail both ways, and the live page comes back where the slide ends. `canvas-browser-slide-probe.mjs`: before, the page came back 25 ms after opening, while the rail took 227 ms; after, the frame slides in and the page returns at 287 ms.
  - A terminal selection is a teal highlight, not a black block. Text on it reads at 11.8:1 in light and 10.4:1 in dark; before, light was 1.07:1. `terminal-selection-look.mjs`.
  - Found on the way: after a light/dark switch, terminals and editors kept the old theme's colours, so dark-mode terminal text went nearly invisible. That came from the theme cascade; they now re-read when the theme actually changes.
- **A frozen web page no longer breaks the browser tool** (`9a6aacac`): a hung page used to time out every later browser call in the chat, even example.com. The page is now restarted, and the next call answers in 5.5 s. `browser-wedge-probe.mjs`. Nanbeige's Wordle run then reached the browser; it built its own Wordle instead of opening the real site, which is the model, not the tool.
- **A log line never crashes the app** (`74da5b51`): a closed output pipe had raised the EPIPE crash dialog.
- **Workspace icons in ink on Models** (`8d3d5b6d`): On this Mac and Storage had put the 3D, Image and Audio glyphs on the retired hue tiles. The disk bar keeps its colour key.
- **Models page and Storage, usable** (`dfc103e2`; review and before/after in `deliverables/models-ux-2026-10-19/`).
  - The user's four bugs:
    - search on Recommended was never wired (27/27 left for "kokoro"; now 1);
    - a running download lost its bar on coming back (it now rebuilds from the store the tray reads);
    - Quick Download is its own one-click button that opens nothing;
    - selecting never moves the layout.
  - On this Mac lists every model on disk with real sizes, "In use" and Use. Storage reads like macOS Storage (disk bar, Free up space, friendly names, plain remove dialog; removals go to the Trash).
  - Normal mode is in plain words; power mode adds quant names, repo IDs, paths and the folder tree.
  - Download bars are teal. Two stale-read races in the model store are fixed.
- **The status button says how far** (`1ac7ecc3`): the tray bell beside the sidebar toggle draws a teal ring that fills with download progress (percent in its label) and turns while something loads or runs.
- **Drop-ups open from their own control** (`024f9fe1`, the user: "never pushed to appear above the input bar"). In the editors the +, settings and model menus had opened 150–170 px above their controls; each now sits 9 px above the control that opened it. `composer-dropups-look.mjs` checks every drop-up in the chat and the six workspace layouts: 8 failures before, none after. **Less shadow**: the menu and popover shadow is about half as deep.
- **Workspaces have editors** (the user: "wire in the best current candidate for each workspace"), each behind a sliding **Simple | Editor** toggle at the top-left. Simple is unchanged.
  - Image: direction A, the agreed design.
  - Video: A, the clip with a shot bar; B (storyboard) is shown as the alternative.
  - Audio: A, one sound at a time; B (three lanes) is the alternative.
  - The candidates were reworked after the user's review (the toggle placement, Bobble's real chrome, compact start cards, the real loader capped in big frames), then built in the app.
  - What runs and what waits on a model or backend: ROADMAP-LATEST "Workspaces". Probes: `workspace-editor-look`, `video-editor-look`, `audio-editor-look`.
- **Bobble everywhere** (`15053c03`, `962bef4a`, `1da99e92`):
  - packages are `@bobble/*` and settings variables `BOBBLE_*`, with the old names still read;
  - `~/.pi/desktop` became `~/.bobble`, merged and linked; on this Mac it moved with every file intact;
  - the App ID is `app.bobble.desktop`, so Accessibility must be granted again once;
  - the data folder is `Application Support/Bobble`.
  - Also fixed: a harness test that was writing checkpoints into the real home folder.
- **Top bar:** the sliders (Advanced parameters) sit beside the running model. The overview icon is two list rows in a panel. Tooltips wait 0.8 s and leave with the pointer, even over the drag area.
- **Light/dark** uses the generation's own exit: the old window swept away block by block along the diagonal.
- **Roadmap:** the Workspaces track, and a dynamic "Take a tour / Explain this" button for any screen.
- **Watch: MOSS-Image.**
- **Quick things** (`44bedbd7`, the user's batch, measured by `ui-quick-look.mjs`, before/after in `deliverables/ui-quick-2026-10-17/`):
  - The corner buttons stay put when the overview docks: before 296 px left, now 0. The canvas still moves them.
  - Every corner button has a tooltip.
  - The overview's Vision / Computer use rows light and toggle across the whole row. The Models file row's hover is larger.
  - Light/dark wipes in diagonally from the top-left. The menu's sun turns aside into the moon and back.
  - New chat stays pinned under Search when the sidebar scrolls.
  - The canvas has no pop-out and one Copy, in the file bar beside the tree and Open. Its edge and tab hairlines are a step stronger at rest.
  - Clicking a tool block's toggle never moves it, so a second click at the same point closes it. Before, the head jumped 297 px at the foot.
  - The Models hover was not photographed: it needs the hub's file listing.
- **Watch: MOSS-Image** (the user's drop-in, 2026-10-17). A new image model to poke at later; no testing yet.
- **No Keychain prompt at launch** (`ee789c71`, the user: macOS asked for the "@bobble/desktop Safe Storage" key on every launch).
  - Cause: the Google sheet sits at the app's root and reads Google's status on mount. That status asked safeStorage whether encryption was available, which on macOS reads the Keychain key, even with Google off.
  - Bobble has no Apple team ID, so the keychain pins "Always Allow" to the build's hash, and every update asked again.
  - Now the answer comes from the platform: the Keychain and DPAPI always exist, and only Linux is asked.
  - `keychain-launch-probe.mjs` counts calls through a probe-only stand-in. Before: one at launch, three more in Settings → Extensions. After: none, while adding a key still seals through it.
  - Installed. On the real app, no keychain dialog appeared in the 30 s after launch.
  - The Keychain is still read when a Google own-key token is used (Advanced only), and after an update that asks once more.
- **Neutral palette candidates** (the user: the greys "feel not so great … both oai/anthropic have their own unique styles that are recognizable clean, not generic feeling (especially anthropic)"). Nothing shipped; the user picks.
  - Measured first: Claude's greys carry a faint olive warmth in the lights and the ink (hue 45–60), darks near neutral; ChatGPT is zero chroma, one flat surface. Bobble today is Apple's cool system greys (`#f5f5f7`, dark `#151517`).
  - Three candidates beside today, each a few hand-set surfaces and an ink ladder, with every hover, border, track and shadow derived from its own ink so the greys share one temperature:
    - **Linen**: warm paper (`#f5f2ec`, cards `#fdfcfa`) against the cool teal; dark is a soft warm charcoal (`#201f1d`), a step lighter than the others.
    - **Tidepool**: every neutral takes a whisper of the teal (`#f1f4f3`); deep teal-black dark (`#121716`).
    - **Graphite**: true neutral, zero tint (`#fafafa`, dark `#171717`); the teal and Fraunces carry the identity.
  - Every text rung passes 4.5:1 on base, raised and sidebar, light and dark (links 5.75–10.97:1).
  - Worn by the real app, injected at runtime (`palette-look.mjs`): chat with code and file cards, Models, Settings, the model menu, light and dark. Sheets side by side, full-size close-ups and swatches against the measured references.
- **Models that bring their own engine** (the user: "add to the engine catalogs and adding the model to the recommended … just note right there on download"):
  - **Ternary Bonsai 2 27B** is on Recommended, with "Comes with its own engine: Prism ML’s llama.cpp, 12 MB." on its Download.
    - The engine is Prism's release binary, pinned by sha256 and fetched with the weights. Every Prism GGUF goes to it by its `prism.*` metadata, so a hub download is covered too.
    - Verified in the app from Quick Download onwards: weights, projector, drafters and engine installed; it started on Prism's build; it answered, wrote a file through a tool, and remembered it.
    - Prefill: turn 1 96% cached after a normal pause, later turns 97–99%, first token 0.26–0.88 s. Decode 26 tok/s on a long reply with the app's exact flags.
  - **K2 Horizon** is on Recommended too ("built on first start": its fork has no release).
  - **DiffusionGemma 26B-A4B** runs in the app on mlx-vlm's own server (pinned 0.7.8).
    - It downloads into the library on the job bar (not 16 GB unannounced at first launch). Verified: download, launch, answer, tool call, recall.
    - On 24 GB it fills the machine (6–7% free), so mlx-vlm's prefix cache cannot keep a checkpoint and each turn re-reads the prompt: first token 4.6–8 s.
    - The cache is on with a small budget. Measured directly with memory to spare: turn-2 prefill 1.47 → 0.13 s.
  - **Fixed along the way:**
    - An MLX server started through `uv` outlived the app when killed (its Python child survived), holding 16 GB. Servers now run in their own process group, and the launch reaper also catches mlx-vlm.
    - A Recommended row now shows its bar the moment Download is pressed.
  - **Settings → Engines** lists the Prism and K2 builds as engines a model brought, never offered for other models.
  - **Qwen-Image 2.1 Turbo** is in the image catalog on mflux 0.23 (its own release beside the pin, with Pillow below 13).
  - Probes: `engine-variant-probe.mjs`, `diffusion-engine-probe.mjs`.
- **Google without setting up Google** (the user: "we can't be asking a user to set up a google anything … not asking anyone to follow a tutorial").
  - Google is read through the Mac's own Mail, Calendar and Contacts. The account goes in with Apple's sign-in (System Settings → Internet Accounts, one button), and Bobble names the account it finds in Mail.
  - Switching Google on ticks Mail, Calendar and Contacts.
  - The own-key steps moved under a closed "Advanced". Probe: `app-connectors-look.mjs`.
- **Quick panel field back to A** (`38c279ca`): the tucked ledge, the original shadow and the 18px corners. The judge-picked "one piece" was reverted at the user's word. Their D′ idea (the app and Commands ⌘K inline, the ledge dropping on ⌘K) is prototyped, not shipped (`deliverables/quick-panel-polish-2026-10-17/cmp-A-vs-Dprime.png`).
- **File icons, chosen and shipped** (the user: "I actually like these on their own better than C itself… these should have some subtle hover animation").
  - Every file is now today's page with a small ink mark of its content and no extension on it: file cards, the activity chain, the canvas tree, the overview and attachments.
  - The card's tile is a quiet well. On hover a second sheet fans out behind the page and the page lifts, as in the user's reference; none of it runs under reduced motion.
  - `file-icons-look.mjs` checks each mark and the hover, frame by frame. Installed.
- **File-type icons, round 2** (the user: "A and C look really promising… C has overlapping and cleanliness issues, and A has the awkward colour dots"). The key dot is gone from A, which now comes in four colour treatments with optically centred, weight-balanced glyphs. C now uses today's exact page outline, with the label and content mark inside it; 116 measured tiles have zero overlaps. `deliverables/file-icons-2026-10-17/round-2/`.
- **Security scan before every commit** (the user's ask): tracked files and commit messages checked for names, email, artifact links, session paths and tokens.
- **Quick panel polish** (`b317be2a`, from the user's try of ⌘;):
  - The black squares behind tool-call icons are gone. The icon backings now take the card's colour: 6/6 → 0, light and dark.
  - Expanding or collapsing a tool call is one motion. Measured collapse before: the chain shut while the card held its height, then the card slid down and bounced back (three movements, settled at 615 ms). Now the card follows its content frame by frame and everything settles together at ~205 ms.
  - Computer-use rows show the app's own icon, as in the chat.
  - (The "one piece" field shipped here was reverted to A the same day, above.)
  - quick-panel-probe 76/76. Installed.
- **New models, 13–16 October, measured on this Mac** (`deliverables/models-2026-10-16/REPORT.md`):
  - **Ternary Bonsai 2 27B** (Prism ML's ternary Qwen3.8-27B): 7.2 GB against Q3's 12.2 GB.
    - Decode 25 tok/s plain against 16, and 36 on code with the existing DFlash2 drafter. Same prefill.
    - Strict single-turn tool test 26/30 correct, 0 malformed (Q3: 25/30).
    - It fits 16 GB. Needs Prism's llama.cpp fork. Long multi-turn runs not yet tested.
  - Q3 with DFlash2 swaps on 24 GB and gets slower, so Bonsai's headroom is what makes speculative decoding work.
  - **Qwen-Image 2.1 Turbo** (4-bit mflux, 8 steps): 40 s against the default's 95 s, with exact sign text.
  - **FLUX 3 Image Klein**: 45 s at 4-bit, peak 15.9 GB. Both need mflux 0.23.0 (released 16 October) with Pillow below 13.
  - Diffusion LLMs:
    - **LLaDA2.2-mini**: 30 tool calls in 24 s, but 18/30 correct (escaping breaks).
    - **DiffusionGemma 26B-A4B on MLX (mlx-vlm 4-bit)**: 44 / 74 / 101 tok/s (code / prose / math), 16–32 tokens per denoising step, tools 22–23/30 (1 malformed), ~1.3 s a call, peak 17.7 GB. llama.cpp's diffusion runner had managed only 5–8 tokens per step.
    - **DiffusionGemma-ORL** (the yifanyu collection) converts and runs: ~10–20% more tokens per step, the same tool accuracy.
    - 17 October: a multi-turn agent test (three tasks with real tools, graded on the final files) went **6/6 for DiffusionGemma-ORL at 5–9 s a task**, against 10–17 s for Bonsai + DFlash2 and 19–27 s for Q3. All passed, so it measured speed. Vision works (reads signs and Bobble screenshots). Google's benchmarks put it 5–20 points under its autoregressive twin.
    - The rest of that collection is CUDA/SGLang-only: QwenDLM and I-DLM are SDAR, with no Mac runtime.
    - **Nemotron-Labs-Diffusion 14B** (autoregressive, diffusion and self-speculation): self-spec gains only +15% on a Mac (block 4); tools unstable at temperature 1.0.
  - Nemotron:
    - **Dory 4B** (looped): clean tools, but 6–17 tok/s on the llama.cpp PR.
    - **Bolt 74B-A9B "24GB"**: for 24 GB GPUs, not 24 GB Macs.
- **Colour as a word** (`b2bb6627`, the user: the added colour was "without much purpose … look at this UI/UX through an Anthropic designer's lens"). The full review is `deliverables/design-review-2026-10-14/REVIEW.md`: the ideal written before looking, the references, a 23-item work order with 8 built, structure, feel. `design-review-look.mjs` lists every coloured element per state: at rest 6 → 0.
  - The rule: ink at rest, and every button you press (Send, Stop) is the strongest ink. Teal means the agent has news or is working: a running chat's spinner, a finished-unseen dot, a switch that is on. Amber means it needs you. Red means danger. Hue tiles only as a legend or type key, never on a labelled nav row.
  - Studio glyphs are ink again. The current chat is a 9% ink fill, a clear step above hover. "No project" lost the warning amber it kept from the old Sandbox state. Dots moved from system blue and brown to teal and amber. The context bar is ink until it warns. The ledge gauge draws its whole track, so it no longer reads as a spinner.
  - Open, the user's call: give the neutrals a temperature (a 1–2% tint, Anthropic's warmth without hue); name the model in the composer rather than "Balanced"; sentence-case rail labels; merge the Overview's cards.
- **The quick panel sits at the bottom of the screen** (as ChatGPT's and Claude's do). The answer rises from the field, as in the chat: the newest line stays beside the input. The + menu opens upward.
- **"What is this?" beside every permission.** A ? on the command card and every yes/no card (computer use, an iMessage or email to send).
  - It says at once why Bobble is asking, offers "What is this?", "Who gets this data?" and "How can I be sure this is safe?", and takes any other question.
  - The local model answers from the facts of that one request: the command and the internet addresses it names, the recipient, what an app's windows expose, Google's token and scopes.
  - It says when the facts don't cover a question, never says something can't happen unless a fact says so, and never answers "should I allow" with yes or no.
  - Graded on Qwen3.5 4B, 1–2 s an answer; the first round's false "no" about passwords is gone.
- **Google's pages, annotated in Bobble.** Google refuses its sign-in inside an app's own web view, so the real page stays in the browser. The sign-in step now shows three sketches of Google's pages with arrows, highlighted while the browser is open, with its own ?:
  - check the address says accounts.google.com;
  - "Google hasn't verified this app" is expected for your own key;
  - tick what Bobble may use.
- **A memory-guard park mid-task no longer ends the task** (`a07dc19d`), the blocker from FLIP Fluids run 9. The guard may still park the model when the Mac swaps hard; the model's next request now waits for as long as the app holds it parked (it said "engine not running" after 3 minutes), and the vision switch never relaunches the server under a running task or onto a parked model (that is how the resume found "no server"). `park-midturn-probe.mjs` replays it on the 4B: before, the "engine was not running" card; after, both steps finish. FLIP run 10 waits for the charger (battery 9%).
- **Context breakdown** (`c3734e2b`, the user's ask, after Claude's context card): the Overview's Context card expands into a segmented bar and a legend measured from the exact last request: Messages (your messages / replies / tool results), System prompt, Tools (each tool), Skills, Project notes, Reserved for the reply (the provider's quarter-window headroom, hatched) and Free space. It is calibrated to the engine's own prompt-token count, and the rows sum exactly to the headline. The footer says how much is left before trimming. Compact is wired to the same compaction as /compact.
- **Qwen3.8-27B latent-attention retrofits** (the user's find): training-free MLA halves the 27B's KV cache with no quality loss, but it is vLLM/CUDA-only today. An MLX port would roughly double the 27B's window beside Blender (12k to ~24k); watching for their GGUF/MLX or code release.
- **UI notes, 2026-10-14** (`d52e5013`, `f83a2169`, `ad6957ed`):
  - A picture never shows broken. A file that will never load leaves no card, and a transient failure stays hidden and retries quietly. The name · type · size caption is gone from image, video, audio and 3D cards.
  - The sidebar has a clear edge and hairlines between groups. (Studio hues and the accent-tinted row were taken back the same day: colour without a meaning, see Colour as a word.)
  - The accent is more saturated: light #007d7d, dark #00a6a6, AA kept. Switches now use the accent instead of the pale link colour, which had been 1.6:1 against the knob.
- **Overview panel** (`61137459`, the user's ask, after the Claude desktop app's session panel): a list icon beside the canvas toggle opens a right-hand column, separate from the canvas, with cards for Environment (folder, git branch from `.git/HEAD`, model · quant · engine, effort, permission mode in words, switches for Vision, Computer use and Full access), Context (the composer's own gauge via a shared hook, amber >75%, red >90%, tokens of window), Outputs (files written or edited and generated media from this chat's transcript, opening in the canvas), Changes (+/− and files, Show in Finder) and Background (this chat's reply, generations, subagents, queued sends). It docks while the chat keeps 420px, otherwise it floats. The top-right "exactly one control" rule is amended for it. Probe: `overview-panel-look.mjs`.
- **FLIP Fluids runs 11–12 (unattended night, 2026-10-14).** Run 11 showed the mid-task unload fix working live: the guard unloaded the 27B at 4.5 min, reloaded it 61 s later, and the task went on. It also surfaced four more harness bugs, each fixed and committed:
  - the guard unloaded a model 1 s after it loaded, because its own page-in reads as swapping (`df52275d`: a 90 s load grace, critical pressure still unloads);
  - the context trim left a bare "[701 chars elided to fit context]" where long commands had been, and the model sent it back as its next command 7 times, one of them put to the person as a card (`fae99ece`: keep the command's first 160 characters, catch the marker anywhere, refuse before any review);
  - a grep that found nothing was annotated "did not happen", and the model invented an encoding theory (`610216dd`: "the search found no match");
  - `blender run` executed in Blender's working directory `/`, so the model's relative paths missed and the add-on never installed (`4d2d975c`: every run starts in the chat's folder).

  Runs 12 and 13 found three more:
  - the model guessed Blender 5.2's extension API (`bpy.ops.extensions.install`, `bpy.extensions`), all errors (`229e7503`: a `blender install <zip>` verb that installs an extension or a legacy add-on the right way and enables it, verified headless on Blender 5.2);
  - on the memory-tight ~12k window the prompt reached 12.2k tokens, and two replies were cut off at the window's end, one mid-command, ending the task (`df6c5376`: both providers keep a quarter of the window for the reply and trim before sending; MLX had no trimming at all);
  - `model-bench.mjs` rewrote the person's real settings.json (`d2e75a51`: a throwaway home).

  Runs 14 and 15 found the rest:
  - the model found `blender install` at once, but the probe refused it (fixed: a person who asked for FLIP would allow it);
  - `read <file>` as a bash command hits the shell builtin (`d4ae35a0`: said in words);
  - a tool behind the bash-CLI bridge got the workspace ROOT as its folder, not the chat folder `pwd` shows, so `blender install flip_fluids.zip` missed. The model invented a sandbox and a made-up home folder, then degenerated into garbled commands (`cc0f9a9f`: the shell's folder travels with every bridged command).

  Runs 16 to 18:
  - **Run 18 (llama.cpp Q3) enabled FLIP Fluids** (`bl_ext.user_default.flip_fluids_addon`): 1 of the 4 checks now passes.
  - Blender errors led with the add-on server's own frames, so the model read a FileNotFoundError as "a bug in blender install" (`f3f7ab9c`: the exception leads; `blender install` checks the file and lists what is there).
  - **Run 17 (MLX 4-bit + DSpark) also installed it**, but thrashed beside Blender (30–40k swap pages/s for 20 min, a decode round a minute) while the free figure read 33–53% (`6dc32137`: a severe swap counts as a thrash after ~2 min).
  - On a 12k window, 55 steps did not fit even with all output trimmed (`325cbee7`: whole older steps go, in blocks of 8, with a note of what they ran).
  - The model learned the add-on's API by grepping a mistyped temp path (`d37046ed`: `blender api <word>` asks the running Blender; "flip" returns `flip_fluid_operators.add_quick_liquid()`).
  - Missing from the library: 6 MLX models (~26 GB, incl. the 27B's DFlash2 drafter), not deleted by this session; all on HF (`deliverables/autonomous-2026-10-13/missing-mlx-models.txt`).

  Runs 19 to 21:
  - **Root cause of the "readreadread…" degeneration (run 19) and the `read`-garbage in runs 14–15:** the intent-bias feature put `logit_bias [["read", 6]]` on every request, and a logit bias reaches EVERY token of the reply (`983dd085`: bias only a `_tail` key, never a whole plain name). This affected every bash-CLI chat, not just this test.
  - The model wrote its own installer despite `blender install` in the list (`58220ac9`: a failing installer or missing operator gets the right command named in the result).
  - **Run 21 used `blender api flip`**, found `add_quick_liquid()`, and hit "poll() failed, context is incorrect": code ran from a timer with no 3D viewport (`e5e1c5f2`: `blender run` executes inside a VIEW_3D temp_override).

  Runs 22–26:
  - Step dropping protects the task's leading user messages (`42a07b7c`).
  - The FLIP probe clears stale homes (`aaa65423`) and answers as the person would (`3ae9f5ee`; it had answered "Something else…" then "Skip" to a proper install question).
  - **Where it stands:** the add-on installs and enables on both models (runs 17, 18, 22, 24). No run has yet built, baked and rendered the scene. Run 26 shows the 27B Q3's own limits: the source tree fetched instead of the release, a made-up path, and "installed and enabled" claimed against its own checks.
  - Full run table: `deliverables/flip-2026-10-13/REPORT.md`.

  An outside watchdog (`scripts/oom-watchdog.mjs`) guards every unattended run.
- **Image models, side by side** (1024², the same prompt and seed, wall time including load): FLUX.2 klein **22 s**, exact "OPEN LATE" text and the best composition; FLUX.1-schnell 28 s, two signs; Z-Image-Turbo 44 s, exact text; Qwen-Image 2.1 (the default) 95 s, garbled "OPEN". One prompt, not a verdict, but klein is 4× faster and was better here; worth deciding whether it should be the default. FLUX.1-schnell (9 GB) deleted as superseded by klein (`deliverables/autonomous-2026-10-13/images/image-models-1024.png`).
- **Disk:** 69 GB freed (Qwen-Image 2.1's leftover full weights, a duplicate Mage-Flow, an unused ComfyUI GGUF, a partial download, FLUX.1-schnell), each verified still on Hugging Face and unread by the app (`deliverables/autonomous-2026-10-13/deletions.log`).
- **LFM2.5-24B-A2B** (the user's find), tested on the FLIP task beside the 27B: the first-party QAD Q4_0 (13.58 GB, `lfm2moe`, 4 of 64 experts active) runs on the pinned llama.cpp b10603 and fits beside Blender. It is **~6× faster per step** (115 tool calls in 11 min; the 27B makes 30–57 in 20–27 min) and enabled FLIP Fluids in run 24, but it is sloppier: mistyped paths, repeated commands, an invented download URL. At the app's Qwen-tuned temperature 0.8 it broke llama.cpp's LFM2 tool-call parser once, which ended a task (`4773d6c9`: Liquid's own sampling for LFM2, and a cooler retry of an unparseable reply). Promising as a fast worker; not yet as reliable as the 27B for multi-step planning.
- **Idea noted — tune the decision model to catch prompt injections** (the user): d1-3B judging what tools bring back, beside the bash reviewer. Backlog, not started.
- **The Google guide, simplified**: one ring per page and no arrows (the user: "do we need arrows here at all?" — the ring already marks the one thing to press). The ringed Continue had lost its pill shape to the ring rule's radius; both Continue buttons now match. The probe checks one shape for both and one ring per page.
- **The Google guide, fixed again** after the user found marks off-centre in their circles (avatars, the warning), a redundant label, and no word on what happens on click. The marks are now drawn as SVG on the circle's centre and measured within ¼px. The heading says Sign in opens Google's page straight away and Bobble finishes on its own. No titles wrap a single word.
- **The Google guide, redrawn** after the user called the first one coarse: one step per row with the sketch beside its words, real small text in place of grey bars, and one ringed target with a fine arrow per sketch. The explainer stays a closed ? until clicked.
- **Google's setup opened behind Settings** (Settings sat a layer above every dialog); fixed.
- 3,833 + 452 unit tests; the panel probe 76/76; the explainer probe. Installed. The machine crashed during a full test run (no panic report was saved); test workers are now capped at 4.

## Backlog — everything discussed and not yet done (consolidated 2026-10-08)

Gathered from every message the user wrote since 2026-09-25, every open list in this file, ROADMAP-LATEST.md, the plan notes, and the branches not on main. Deduplicated; each item says its state and where it came from.

### 1. Finished branches — MERGED to main 2026-10-08 (the user: "yes merge them all and install")
Cherry-picked onto main (the branches' own STATUS-only commits left out), then typecheck, every unit suite (desktop 3,610, ui 449, harness 1,919, engine 146, providers 276, gen-tools 63), the build, the branches' own five headless probes (all OK) and `ship:local`.
| What it fixes | On main | From |
|---|---|---|
| "show me a picture" of maths goes to `math`, not text-to-image; a made picture always shows in the chat | `bd3506bf` | student comparison, 10-01 |
| the reviewer stops flagging work in the chat's own folder; a flag must name a harm | `0feb29b3` | student comparison, 10-01 |
| a price is not a formula ("$1.10 … $" no longer renders as maths); `\(…\)` and `\[…\]` render as maths | `03ff44c2`, `dd4d0870` | 27B check, 10-02 |
| a stream that goes silent is sent again once, unless the engine is still working | `ee08abc3` | maths run 6, 09-26 |
| Quick Download decides on the hub's host (as Top Recommended does), not on total RAM | `dd72a443` | 09-25 |
| a repo's card counts what is on disk under any entry; "Use" starts what is on disk (+ the model-fit UI probe) | `bfef3afe`, `3a86c0c3`, `ec11a7e4`, `4a54ccbe` | 09-25 |
| unit tests no longer leak a scratch library folder per file | `8fec2b06` | 09-18 |
| the generated theme CSS still said a 1.25 icon stroke after the 1px change (the themes test caught it) | `c78acccf` | 10-08 icon work |
| a text recipe's Download asks for the file it names: Ling 3.0's "tiny · Q4" fetched the 11 GB Q8_K_XL (quick-download-probe's one failure, older than the branch) | `db49897b` | 10-08 merge check |

Still to check before dropping (not merged): `claude/practical-dhawan-bf1d62` (09-17 code-block frame; later code-card work may supersede it), `claude/loving-driscoll-74b4e8` (fixed differently on main, `16e519e3`), `push/vq-office-w1`, `push/w0-b`, `push/wf-00b`, `bench/bench-1` (unverified WIP from 09-23), two old agent worktrees (09-17 design candidates, 07-26 3D workspace look).

### 2. Waiting on the user's decision
| Decision | Options / note | From |
|---|---|---|
| Ask GitHub Support to purge the old commits | The rewritten history is force-pushed (the user: "yes force-push it", 2026-10-09), and nothing on GitHub references the old commits any more: no other branch, tag, pull request or fork. But GitHub still serves an orphaned commit to anyone with its exact id (checked: the old `main`, `9e8a162c`, still shows the old author). GitHub cleans these up on its own schedule; for it to happen now, the repo owner asks GitHub Support to remove cached views and garbage-collect the repository (GitHub's "Removing sensitive data from a repository" page). Anyone who cloned before keeps their copy. A private backup of the old history sits outside the repo, for the user to delete | 10-09 |
| CI | needs a push to the public GitHub repo (XP-03/04) | 09-23 |
| The quick panel on a real screen | the global hotkey, captures, selection replace and full-screen apps can only be judged by a person; everything else is verified headless | 10-09 |

Decided 2026-10-09 (the user): the 27B is no longer parked between turns — every model unloads after five minutes without input and loads back on the first keystroke (`0b4c361c`); thinking is capped with a mandatory end message (`17fe7e49`); Blender may be touched — a model-driven scene build is verified (`f3ccd07d`); "Got it" stays without an exclamation mark; prototypes — deep research is the plan card floating just above the input bar, the image editor is direction A with a new input bar.

### 3. The agreed roadmap (ROADMAP-LATEST.md, in order)
| # | Item | State |
|---|---|---|
| 1 | **Corp harness**: done only when the full 3D-game prompt runs end to end, autonomously | never completed end to end. The mesh is built (phases 1, 2a–c); phase 3 open: emergent dispatch concurrency, live mid-tool-call injection, file attachments. Also open: xhigh/max effort = coarser decomposition; inter-agent Q&A with aggressive KV/context caching |
| 2 | Lemonade (AMD inference server) as a backend behind `baseUrl` | not started |
| 3 | Connectors / skills / scheduled tasks with zero user instructions (one click injects e.g. a Blender or Unity extension) | partly: connectors are named in the prompt, CLI-shaped, + › Connectors switches, Blender as a command (10-07). One-click injection not designed |
| 4 | Access from anywhere / universal hotkey UI | built 2026-10-09: the quick panel (merged 5f61926a, installed); needs a try on a real screen |
| 5 | Ubuntu + Windows native, then clustering over Tailscale | uv installer per platform only; Tailscale Devices backend merged, no UI |
| 6 | Autonomous fine-tuning (strictly after 5) | plan only |

### 4. Ideas from the strategy talk (10-06/07), not yet acted on
| Idea | State |
|---|---|
| Long-running tasks: per-step reliability is the lever (30 steps at 95% finish 21% of the time, at 99% 74%) | this IS the corp-harness work (§3.1) |
| Blender / Godot through code, not screenshots (UE5 doesn't fit in 24 GB) | Blender command built; a Godot connector not started |
| CLI over MCP (models are trained on bash and `--help`) | connectors run in bash-CLI mode; continue making every connector CLI-shaped |
| Hot-swapping LoRAs (llama.cpp loads adapters at launch and switches them per request) | not built; the harness LoRA is plan only |
| Long-video semantic search with a multimodal embedding model (embeddinggemma2): embed and search a 2-hour film instead of tokenizing it | not started |
| d1 decision models: tune d1-3B for grounding (grid zoom 9/20 untuned; directional moves 0/20) | tested untuned (10-07); tuning not started. d1-omni-600M (audio-visual) noted for later |
| A memory system: Hindsight (the user: "a good pick") | not built (a Memory prototype in the gallery) |
| A 5–10× decode advantage; sublinear attention in the next Qwen/Gemma | watch items, no work |
| Context Language Models (arXiv 2609.37725, Meta/UW, 2026-09-29): the model edits its own context as a file; Suffix Cache Reuse re-rotates RoPE to reuse KV after edits (SGLang patch, code at facebookresearch/context-language-models). Tested at a 32K window; zero-shot works on Qwen3.6-27B, weaker on Qwen3.5-9B until RL (28.8 vs 34.7, 42.5 after) | watch item (the user 10-08: "something to keep an eye on"), no work |
| The reliability bar ("none of this ever happens on OAI/Anthropic any more") | the open gaps are §7 |

### 5. Design language → the app (wired 2026-10-08 on the user's "you can wire the design language into the app")
- Done: the tokens (teal accent, muted `#69696e`, teal focus), Fraunces on screen titles, the three hues on "what it makes" tags, the intro card (3D Studio, Computer use), the pop-out (Segment on the 3D rail, Connectors on the composer's +), the tour on the pop-out's anatomy.
- Done 2026-10-08 late: Try it plays on every connector's page (the connector demo card).
- Still to do: the Made card, the toolbar.
- The user's wider list (10-07): connector explore demos for each connector; the rendering of tables, visuals, office documents and inline cards at the same level.

### 6. Visual quality (pinned since 09-24), what is still open
| Kind | State |
|---|---|
| Website, app-like UI screens | not worked on beyond SVG unblocking |
| pptx / docx / xlsx, charts | renderer fixes done; no model-driven run since |
| HyperFrames animations, interactive widgets | partial (title card; widgets built, no model run) |
| SVG icons / art | OmniSVG's catalog repo (`Lavanuke/OmniSVG1.1_4B-GGUF`) does not exist on the Hub, so a fresh install can't download it |
| Images: observe and improve loop | a small look-back only |
| 3D for games (generate, rig, retopo) | not touched in the push |
| Mixes (a deck with diagrams, data, images and animation; a site with images, SVG and UI) | not started |
| Ming 0.1 for design + the image → editable pptx idea (ling-cookbook) | not started (engine spike only) |
| One generation per kind "you're proud of"; the quick-email control | not done |

### 7. Reliability gaps still open
- A 2B looped 26 minutes with no identical calls: the loop guard needs a wall-clock "no progress" budget.
- The 27B's first send waits ~122 s "starting up" (the select-time warm-up doesn't cover it).
- Compaction summarizes nothing on a small window and still costs a model call.
- "Thought for 1m 28s" over ~20 minutes of thinking (same family as the fixed "Worked for").
- The renderer page was replaced mid-turn under swap (10–13% free).
- An inline maths page isn't rebuilt after an app restart.
- The 4B writes research into `notes.md` instead of answering (3 of 4 runs).
- "What time is it" sometimes runs `date` instead of the connector.

### 8. Smaller known bugs
The office chip flicker (1 of 15 probe runs) · the composer prime on rapid-mlx works now (a chat-endpoint prime, `0b4c361c`); an attachment prefix on it is unmeasured · img2img edits are subtle (the instruction editor needs the 3D engine) · a finished card remounts into the chain when the next tool call starts · a picture embedded in the reply shows twice · ⌘Z into a turn already answering keeps the partial reply · an image-only message can't be rewound · the Ladle build in the bundle (excluded `68cf0219`, unconfirmed) · ~60 unused old icon files in the design artifact's storage.


### 9. Onboarding — DONE 2026-10-09 (the user: "agreed on all your onboarding points, you can fix them as you see necessary")
All twelve points from the 2026-10-09 walk are done. `tests/e2e/onboarding-look.mjs` now asserts them.
- Four pages starting fresh: welcome, look, how hands-on (guidance and computer use), get running (engine, model and the generation switches). The import page appears only when there is something to bring.
- The head is anchored to the top and the buttons to the bottom, with a stable scrollbar gutter, so nothing moves between pages.
- One model: the 4B. The contradicting Gemma box is gone.
- Plain words throughout:
  - the engine is "The fastest engine for this Mac";
  - sizes come from the catalog;
  - a download glyph replaces the empty circles;
  - other agents are named, without Bobble's own pi;
  - the guidance titles say what they change ("Ask only when it is risky");
  - the generation switches say "downloads the first time you use it, not now".
- One primary, "Download and finish · 6.2 GB", next to a quiet "Skip for now". Nothing waits: the engines install and the model downloads in the background. If an engine fails, the model still downloads; it runs on llama.cpp.
- The empty chat offers the same download in one click and becomes its progress, pause and failure. The tips popover waits until a model is on the Mac.
- Fraunces titles; teal and neutral colours; card hover no longer looks selected; the app list starts loading on page one, so the grid is full when its page opens.

## Report — 2026-10-11 (later): the panel at the bottom, "What is this?", Google annotated

The user: the input bar "at the bottom of the screen now rather than centered like spotlight … chat appears up like in the regular app"; "embed the grant google permissions dialog … so that we can annotate it … popups are associated with sketchiness"; "a little question mark … a little input bar that the user can chat with a small model that can simply be an explainer".

![The panel at the bottom, the answer above it](deliverables/status/images/quick-v5-bottom.png)
![The answer rising from the field, frame by frame](deliverables/status/images/quick-v5-rise.png)
![The ? on a command: why, the questions, an answer](deliverables/status/images/explain-permission.png)
![The ? on an iMessage to send](deliverables/status/images/explain-imessage.png)
![Google's pages, sketched and annotated](deliverables/status/images/google-guide.png)

## Report — 2026-10-11: read only by default, the buttons, the panel's field

The user: "I don't know that I like that input bar UI it feels generic"; the pause and stop buttons "feeling out of place, 'bubble' feeling"; "a strict by default read only toggle on messages and emails specifically would be much needed".

![Messages and Gmail, read only by default](deliverables/status/images/read-only-settings.png)
![Pause and stop before](deliverables/status/images/buttons-before.png)
![Pause and stop after](deliverables/status/images/buttons-after.png)
![The quick panel as Bobble's composer](deliverables/status/images/quick-v4-compact.png)
![A thread under it](deliverables/status/images/quick-v4-thread.png)

## Report — 2026-10-09 late night: no ✕, every window pickable, a spring

The user: "I don't like the top right X, maybe also have all windows on screen be clickable to select them for screenshot/interaction"; "animation shouldn't just be fade in/fade out it should maybe have a little wobble in or a sizing".

- The ✕ is removed.
- ⌘2 opens the window overlay with every window outlined and named. Clicking a window asks about it; "Use <App>" works in it.
- In: a small spring (90% → 101.8% → 99.5% → 100%). Out: a shrink with the fade.
- Checked: `quick-panel-probe` 76/76 (every window named with its icon, the hovered one offers Use, Use puts Safari in the field). `quick-panel-motion-probe` films the summon, ⌘K, an answer and Esc. 3,825 unit tests pass. Installed.
- Not proven headless: the overlay over real windows (a probe draws stand-ins).

![Every window named; the one under the pointer offers Use](deliverables/status/images/quick-v3-pick.png)
![The summon, frame by frame](deliverables/status/images/quick-v3-summon.png)

## Report — 2026-10-09 night: the quick panel rebuilt (the user's try)

The user: opening Commands "shows the whole window as white and then fills it in statically"; the top-right ✕ "flashes white rather than pressing esc which does a clean animation"; the inline pills "feel really weird"; ⌥⇧Space is awkward; "ideally this input bar is just immediately working from a single prompt… then if the user wants more control they can unravel the options"; the thread "looks really generic blocky… just a new window put there". They asked for references, Clui among them.

**What Clui CC does differently** (lcoutodemos/clui-cc, read from its source):
| | Clui CC | Bobble's panel before | Bobble's panel now |
|---|---|---|---|
| Window | Fixed size, transparent, no OS shadow; renderer resize events ignored "to prevent jank" | Opaque, resized by macOS to hug the content, animated | Fixed size per size, transparent, never resized to content |
| Empty area | Click-through (`setIgnoreMouseEvents` with `forward`), toggled on hover | None: the window was the panel | Same as Clui |
| Motion | All in the renderer (framer-motion, 0.26 s, ease 0.4/0/0.1/1) | `setBounds(…, animate)` | CSS on Clui's curve; fades on the app's enter/exit curves |
| Input | A 46 px pill; attach, screenshot and skills as round buttons that expand on hover | Field, a row of labelled pills, a foot | A 56 px field: +, the question, mic, send; the rest under + |
| Answer | A card above the pill, height animating 0 ↔ auto | A window with a header, title and four tools | A card under the field in the chat's own style; no header |
| Drag | Manual window drag | CSS drag regions | Manual drag by the field's edge (a CSS drag region would swallow the pointer moves the click-through needs) |
Not taken: Clui's hover-expanding circle buttons (the + menu lists every action with its key instead) and its placement at the bottom of the screen (the panel stays where Spotlight is).

**Checked.** `quick-panel-probe` 74/74, light and dark. `quick-panel-motion-probe` holds every CSS transition at its first frame and steps through it, for ⌘K unfolding, an answer arriving and ✕ fading; no frame paints white where the desktop is. The 3,825 desktop unit tests pass. Installed (`ship:local`, packaged probes OK) and relaunched in the background.

**Not proven headless** (a probe never shows the window or presses a real global key): click-through on the real screen, dragging, and ⌘; itself.

![Compact: one field](deliverables/status/images/quick-v2-compact.png)
![Everything else under +](deliverables/status/images/quick-v2-menu.png)
![A thread in the chat's own style](deliverables/status/images/quick-v2-thread.png)
![⌘K unfolding, frame by frame](deliverables/status/images/quick-v2-unfold.png)

## Report — 2026-10-09 evening: rename, the 27B at Q4, the quick panel, Apple + Google connectors, the FLIP Fluids test

| Asked | Done | Checked |
|---|---|---|
| "rename the repo Bobble" | BobbleBoard/Pi-Desktop → BobbleBoard/Bobble; origin repointed | `gh repo view`, ls-remote |
| "how fast can you get the 27b at q4 going right now" | Every engine × drafter measured on the same prompts. Best isolated: dflash-mlx + DFlash2 drafter at 4-bit, 37–39 tok/s code / 27 prose / prefill 350–380 (2.4× llama.cpp Q3's 16). The app now gives dflash-mlx `--draft-quant w4:gs64 --prefill-step-size 256 --cache-limit 1GB --prefix-cache-max-bytes 768MB` when the model is over half the memory (`8ce7c7e1`, `5b0cc4de`). In the app beside Blender it still ran out of GPU memory at 6–10k tokens, so the robust 27B today stays llama.cpp Q3 | bench27 table (memory note); unit tests |
| "have you reviewed [the hotkey UI] yourself and critiqued?" | Reviewed all screens: complete but busy. Decluttered (`903a8c2a`): one context row + More, keys on ⌘, a thread that hugs its answer, four header tools, one + | quick-panel-probe 69/69 (6 new checks), light + dark shots |
| FLIP Fluids test, verbatim | A headless probe on a throwaway Blender profile (`blender-flip-probe.mjs`), nine runs, not passing yet. Fixes from it: dropped engine stream → retry then an "out of memory" card (`5b0cc4de`); failures said in words in bash/read results (`dff5536d`, `e2190c52`); a repeated missing path gets its folder's listing (`727e691d`); context-trim markers refused as arguments (`e2190c52`); the reviewer's download false positive (`81b30c5e`, from the other session). Open: the guardian parking an in-use model between a turn's steps (task filed) | probe evidence read from Blender each run |
| Google Workspace + Apple as connectors, offered at onboarding | Research → plan → built in a worktree, merged (`7e73143b`): both off by default; Notes, readable iMessages, names for numbers, migration; Google over REST with the user's own Desktop key (loopback + PKCE, safeStorage); onboarding, Settings, gallery, + menu | app-connectors-look (17 screens, light + dark), unit tests (google-workspace 44, mac-connectors 134) |
| (found on the way) | Every iMessage send asks first, in every mode; nobody to ask = not sent (`dee53b67`) | unit tests on the tool and the gate |

**Checks.**
- After the merge: desktop 3,822 tests, harness 2,074, inference 416, providers 292; typecheck and lint clean.
- onboarding-look and onboarding-probe pass on the merged build.

## Report — 2026-10-09: Dock ghosts, history rewritten, onboarding redone, prototypes redrawn

| Asked | Done | Checked |
|---|---|---|
| ">50 'not responding' electron processes in the dock … remove them and ensure this doesn't happen again" | Cleared 99 ghost tiles, with no Electron process left. Dev Electron is now marked an agent app (`LSUIElement`, re-signed), set on install and before every probe, so it never gets a tile. A probe that is killed takes its app with it, and the next probe reaps orphans (`fdc31157`) | 0 tiles during a probe; a probe killed mid-run leaves no process |
| "remove the history that contains names and information" | `git filter-repo` in two passes over all 1,708 commits: capture and ledger paths removed; the name, email, home paths, hosts, tailnet addresses, session paths and artifact links replaced; every author set to Lavanukee; images with the name redacted; the prebuilt wheels patched (same-length, re-signed). The second pass ran in a mirror, and the refs were swapped in one checked transaction, so the shared checkout was never reset. Size 6.5 GB → 381 MB. The repo now has its own neutral git identity | Every object scanned: 0 hits (one random byte run inside the app icon). The patched wheels import with torch 2.14. Force-pushed to GitHub afterwards on the user's yes; the remote's `main` is `e3d80943` (checked with ls-remote and the API) |
| "agreed on all your onboarding points, you can fix them" | All twelve (§9) | onboarding-look light and dark (four pages, nothing moves, Fraunces, sized button, model card, no tips); onboarding-probe; unit tests for the rules, the card's seven states and the start order |
| "same on the design opinions, agreed" | Image editor A: the chat composer as the input, one "Picture settings" chip, a six-tool rail, History and Layers behind one toggle. Deep research: B's plan card docked 8px above the input. Devices A plus B's "on linux-workstation" marker. Memory A. Help: A's real Settings rows, safe changes applied at once with Undo, risky ones confirmed. All in the design language | Each agent rendered every screen light and dark at two sizes and looked at them; key screens checked again here |
| Pinned: SenseNova-U1.5-8B-MoT and Qwen-Image-2.1-Turbo; a one-model hyper-optimized Mac engine (Qwen4 27B when it lands, else Qwen3.8 27B Q4) | Recorded under "Pinned" above | — |

**Checks.** Full desktop typecheck and lint, and 3,789 tests in 329 files. `ship:local` installed `91d6bf79` (the packaged probe and smoke passed), and main was fast-forwarded to it. The prototypes still show "Model management" in their sidebars (the app says "Models"); that is left for their next pass.

## Report — 2026-10-09: real app icons in the chat's computer-use rows

| Asked | Done | Checked |
|---|---|---|
| The chat's app icons go through test-only `mac:debug`, so the shipped app shows none: add a real, sender-gated channel, keep the probe op, no permission prompt, no `app.getFileIcon` | `mac:app-icon` in the contract, handled next to `mac:list-apps`: the long-lived helper's `appIcon` first, then the installed-apps list (an app not running yet, or "textedit"/"chrome"); a per-app cache in main (`electron/mac/app-icon-source.ts`); `src/chat/app-icons.ts` points at it; `mac:debug`'s `app-icon` op unchanged | Unit tests for the store (3 of 6 fail on the old code), the source and the matcher; `app-icon-probe.mjs` refuses `mac:debug` in main and sees all three rows draw real icons, no window shown, focus guard held; the TCC log over the run shows only preflight checks from the helper. Before/after shots in `deliverables/app-icons-2026-10-09/` |

Checks: desktop unit tests 3,773/3,773, `biome check` clean, typecheck clean. Committed as "chat app icons: a real mac:app-icon channel …" on `fix/chat-area-polish`; merged to main and installed with `91d6bf79` (later the same day).

## Report — 2026-10-09: decisions applied, the repo anonymised, thinking capped, idle unload, the quick panel, Blender building scenes

| Asked | Done | Checked |
|---|---|---|
| "no exclamation point is correct" | "Got it" stays | — |
| "approved to touch blender" | A model-driven run that changes a scene, on a throwaway copy opened behind everything: the 27B built a grey plane, a red cube on it, a blue sphere beside it, a sun and a camera in 10 `blender` commands (3.5 min). The add-on only serves while Blender's Allow Online Access is on (the user's is off): the connector's sentence now says so first | blender-edit-probe: Blender's own object list read back after the turn, a render looked at (images/blender-render.png) |
| "cap thinking but put a clever 'thinking end message' … mandatory" | Every request carries a budget sized to what is left of the window (reply keeps 30%, 512–16k) and the end message: "Okay, I've been thinking about this for a long while now. I have enough to go on, so I'll stop here and act on the best plan I have." rapid-mlx gets it through a start-up patch that also caps tool turns. A cap the user types still wins | live: the 4B cut at 60-80 tokens ends on the message then answers or calls a tool, on llama.cpp and rapid-mlx; unit tests |
| "elaborate on the 10 design prototypes" + images | Five screens × two directions, explained, with A/B sheets (deliverables/status/prototypes/) | — |
| The 27B parked between turns → "unload … if there's more than 5 minutes without interaction … the instant the user starts inputting, the load starts prefill starts" | Idle unload (chat server parked, ComfyUI stopped) after 5 min with no input and nothing running; the first keystroke/paste/drop/focus/mic loads it back, the composer re-primes the conversation and the harness re-warms. Found on the way: the composer prime never worked on rapid-mlx (llama-only endpoints), rapid-mlx could never be parked (the busy check asked /slots), and the guard paused the chat mid-turn on memory alone (87 s to the first token) — all fixed | idle-unload-probe: 4B back 5.3 s, first token 503 ms reading 310/6317 tokens; 27B back 2.1 s, first token 644 ms reading 22/5100; stayed loaded through a 44-78 s turn |
| "change 'the user' to 'The user' … other info/chats … should not be findable" | ~1,300 files; home paths, hostnames, tailnet addresses and assistant-session paths made generic; runtime scripts compute their paths; 3 prebuilt wheels patched and re-signed (verified to load); 125 screenshots painted over (text recognition finds nothing now); the request ledger moved out of the repo. Git HISTORY still holds it — a decision for the user (§2) | git grep finds nothing in text or binaries; OCR over every tracked image; all suites |
| "have a subagent … make that universal hotkey UI" | The quick panel: ⌥⇧Space over any app; ask with the window, a picked window, an area, the screen, selected text, clipboard, Finder files or the browser page; computer use on the app in front; palette; per-action hotkeys with conflict checks. Reviewed, rebased, its input wired to idle unload, merged, installed | quick-panel-probe 63/63 on the merged code; real hotkey/captures need a try on screen |
| "keep this really modular" | Core idea 13; how it applies is recorded | — |
| "take a look back at onboarding … specifics" | Walked headless in light and dark: 12 specifics (§9) | onboarding-look |

Checks: lint, typecheck, every unit suite (39/39) on main after the merge; `ship:local` installed 6ac999c5 (the engine patch is in the bundle).

## Report — 2026-10-08 night: no more raw red errors, a way in for dictation, and the pictures' hover card and lightbox slivers

An audit (an agent read the whole app) found the four named examples' causes and about sixty places that put an exception's own words on screen. Every one now says what happened in plain words and carries its fix; the ones the app can fix itself, it does.

| Asked | Done | Checked on screen |
|---|---|---|
| "The local model server returned an error. Please try again." (red, no way on) | A turn that did not finish gets a card instead of red text: the cause in words (out of memory, too long for the model, stalled, engine not running, engine error, unexpected) and the fix as a button — Try again, Restart the model and try again, Choose a smaller model / one that reads more (opens the model menu), Continue in a new chat; the engine's words under Details with Copy | turn-problem-look: a real HTTP 500 through real pi → the card, no red text; Try again → the answer; every kind draws its own card |
| "fetch failed" | The main cause was systemic: a model that failed to start was never reported and the message went to a server that was not there. Now the send HOLDS the message under its bubble with why (no model on this Mac, short of memory, offline, engine or files missing, slow load) and Try again / Choose another model / Open Models; a model coming up sends it by itself. The MLX engine now waits for a server on its way back, as llama.cpp did. A refused send and a picture no model can see are held the same way (Send without the picture) | held-send-look: a fresh Mac with no model → "hello" held under "There is no model on this Mac", Open Models goes there; each reason draws its card |
| "the voice model is not installed" | Dictation had NO way in — nothing anywhere installed it. A Dictation module now does (uv, a Python venv with parakeet-mlx, the speech model, each step skipped when done); the mic shows its Download card and starts listening when it lands. A denied mic opens Privacy › Microphone; no mic, busy mic, nothing heard each say so with Try again | dictation-look: card on a fresh Mac; REAL_INSTALL=1 pressed Download for real (environment built in ~5 s here — the model was already in your library), dictation started by itself, listened, "Nothing was heard" |
| "this file couldn't be found" (a file that is there) | The reasons it happened, each fixed: a path under a folder the chat no longer uses (fs:locate finds it by name in the chat's folders), `cd x && … > out.md` (read under the cd), `~/…` joined onto the chat folder, a file still being written (watched for a minute; the tab fills when it lands). Open with / Show in Finder look too. What is left says which case (not there after looking / macOS did not allow / a folder / held by another app) | file-locate-look: a read of /old/place/reports/summary.md opens the real file; a file not yet written fills in by itself |
| "anything of that sort … red text that's just a real unknown error" | plainError (@bobble/shared) turns an error's raw words into what to do (offline, disk full, busy, refused, missing, not allowed, too slow, damaged, not installed); applied on the Models page, the model menu, Storage, the tray, engines, onboarding, connectors (an add that failed was silent), skills (silent), the studios, image edits, the 3D studio (a failed stage now says why; weights downloads say why and offer Try again), previews (moved vs outside Bobble's folders vs unreadable), charts, office editors (Open in its app), crash screens (details folded). Toasts are amber with a title and a line, and can carry a button (Try again on a chat that would not open, a failed delete). Error text is no longer red anywhere it was a status | unit tests on the real strings; turn-problem-look photographs the toasts; the full lint/typecheck/test run |
| Hover a chain picture: a larger version "like shown in the image" | A floating card under the thumbnail, right edges lined up, up to 520×380, swapping at once between thumbnails | chain-visuals-look: 520 px card against a 44 px thumbnail, right edges equal, below |
| Lightbox: the pictures either side, greyed and cut off, a sliver; hover highlights; click scrolls to it like the arrow | A track: the picture centred, each neighbour pushed out until 64 px shows, greyed; a hovered sliver lifts; a click slides it to the middle; the track stops at the ends (› off) | chain-visuals-look: slivers 64 px each side at 0.4 opacity, 0.62 on hover; click → slides (measured mid-way) → 3 of 3 |
| (later) The sidebar highlight "gets stuck on chats", never shows Extensions and the rest, "multiple ways to get to different places" | The chat row stayed lit whenever its chat was current and no workspace or studio row ever lit. App now publishes what is on screen (a studio over anything, then a workspace screen, else the chat) and the sidebar lights that one row — the same state whichever door you came in by (row, composer +, model menu, deep link, Settings) | sidebar-selection-look: ten visits by rows and other doors, exactly one row lit each time and the right one; the old build lit "New chat" every time (images/8-sidebar-highlight.png) |

Kept on purpose: a failed tool step inside an expanded chain stays red with its raw output — your earlier spec ("expanded tool calls show fails as red … copy raw"), and the model reads and handles those itself.

Checks: lint clean in every package, typecheck, every unit suite (the all-packages run's failures were load timeouts — each file passes alone), the build, nine probes on the final build (chain-visuals, turn-problem, held-send, file-locate, dictation, chart-reentry, connector-demo, inline-move, canvas-edges), `ship:local` (installed). Images: deliverables/errors-and-pictures-2026-10-08/.

## Report — 2026-10-08 late: a connector demo card, tool chains collapsed, pictures beside the chain, and the chat-area fixes

| Asked | Done | Checked on screen |
|---|---|---|
| Connectors: a prominent card — the ask slides up, "Sure, I'll use <connector> to do this", the Used row, a sped-up Worked for, Done | Every connector's page opens with Try it playing: the user's bubble slides up, the reply's line, the real chain row with the connector's own mark ("Using …" while it runs, then "Used …"), a "Worked for" that counts to 1m 12s in 1.7 s, then Done; Replay plays it again; Reduce Motion shows the finished exchange | connector-demo-look: each phase photographed, the final words checked, Replay restarts it |
| Tools collapsed by default | A chain is folded while it runs too; `autoExpandLive` on ActivityChain brings back open-while-running for a future setting | unit tests + every chat probe |
| The > beside a tool chain shown without hover | Always shown, muted, ink on hover | chain-visuals-look |
| Pictures worked with in a chain: small at the right, level with it; hover bigger; click opens it, with the others either side | Up to four thumbnails (+N) at the right of the chain's summary row, level with it; hover grows one 2.6×; click opens a lightbox — the picture, its name, ‹ 2 of 3 ›, arrow keys, Esc, click outside; a picture that will not load is left out | chain-visuals-look: three thumbnails level with the row, hover, lightbox steps 2→3→2, Esc |
| Nothing full size inside an expanded chain | Pictures in a chain row are 72 px previews (they open the lightbox); players and other cards are capped | chain-visuals-look: tallest picture in the open chain 72 px |
| A radar chart, then a failed turn; back in the chat the chart showed at the bottom (twice) | Two causes: a card was placed by message id, and ids differ live and reloaded, so a reopened chat lost the anchor and put a copy at the end; and a chat's folder was owned per window, so a restart made `<name>-2`. Cards are now anchored by their tool-call id (stable both ways) and a lost one is re-anchored, not copied; a saved chat keeps its folder across launches (`~/.bobble/chat-workspaces.json`) | chart-reentry-probe, real pi + a scripted server, three ways (in place, pi restarted, app restarted): one card, after the asking message, one folder |
| The inline ⇄ canvas move "not totally seamless" | Measured four faults and fixed each: the rail animated its own width, so the morph aimed at a half-open layout and the card jumped 440 px / 220 px at the end; a moved chart replayed its entrance; leaving the chat the card flew UNDER the rail, so the panel stood empty ~200 ms; the two snapshots cross-faded the whole flight (a wide card's bars ghosting through the tall panel's) | inline-move-film: the morph's planned end against where the card settles, dx 0 both ways; real screenshots every ~40 ms after the click, both directions |
| The address bar should search, not open https://<words> | Words go to a Google search; an address still opens (https, or http for localhost and IPs) | address unit tests; browser-search-probe: "best pizza near me" → google.com/search?q=… |
| The tab's curves heavier than its sides; a stray rounded corner where the canvas meets the chat | The curves are drawn by the same border as the sides (were a gradient ring, 2–2.5 px at 47 against crisp 2 px at 57); the docked canvas has square corners. Found while checking: where a flare's edge fell between pixels, a 1 px seam notched the strip's line (a clip-path is not pixel-snapped) — the flare is now two snapped boxes | canvas-edges-look at device pixels, light and dark: one line value all round, no lone column |
| (later note) "this square on the 'done' — it used to be a clean circle" | The icon backing that segments the chain's line was the chat's colour; on the connector card it showed as a square. It now takes its surface's colour | connector-demo-look: base-coloured pixels inside the card 2,812 → 0 |

Also: `ship:local` follows an unheard quit with SIGTERM after 10 s — the same quit, through the app's quit hold — instead of giving up at 30 s (the Apple Event went unanswered tonight; SIGTERM quit Bobble in ~1 s with no stray model server).

Checks: lint clean in every package, typecheck, every unit suite (the 9 desktop and 1 harness failures in the all-packages run were timeouts under load; each file passes alone), the build, the eight probes above, `ship:local` (installed). Commits on main: `3e7d14dc` → `8f33d0a7` (12).

Not done / known: Google answers the AUTOMATED test browser with its bot check (`/sorry/`) after the search lands — Playwright runs Electron with `navigator.webdriver` true; a Bobble you open yourself does not. Not bypassed.

## Report — 2026-10-08: the design language in the app, a friendlier Models page, the quick tour

| Asked | Done | Checked on screen |
|---|---|---|
| Wire the design language into the app | Accent and focus are teal (light `#0a7272` with white text, dark a mid `#16a3a3` with dark ink: the mark's neon `#2bd0d0` made a column of Download buttons the loudest thing on the page); muted text `#69696e` (4.6:1, was 3.3:1); Fraunces bundled (OFL) and softened, on the Models, Extensions and Scheduled titles and the hub's section heads; the three hues as tokens, on every "what it makes" tag (text teal, pictures sun, video/3D/sound pink); system blue now only on Bobble's cursor | tour-look checks Fraunces is loaded with SOFT 100 / WONK 0; light and dark shots |
| Intro cards / pop-outs | The language's intro card opens centred the first time the 3D Studio opens (a picture becomes a model) and the first time Bobble drives an app (its cursor types and presses; Choose apps, Got it); the pop-out opens on first hover beside Segment (the lamp splits into its parts) and above the composer's + (Connectors live in +, with the catalog's own marks) | tour-look photographs each; Got it closes and remembers |
| Quant dropdown hover "really thin" | Rows 30 px → 36 px, the wash 4 px from the panel edge, 7% ink (light was 4%, barely visible) | hub-polish-look: hovered row 419×36 |
| "Model hub" reads as a technical page; filters dumped together | Named "Models" (sidebar, top bar, palette); one display title and a plain line; Discover / On this Mac / Storage are the first, largest control; the machine's specs fold into "This Mac"; Datasets moved into the ⋯ menu; format, capabilities, sort, size and layout behind one Filters button with a count; friendlier copy; On this Mac without models says so and offers Discover; Storage's "Measured in" readout moved to a tooltip | hub-polish-look (both themes), model-fit-ui-probe and quick-download-probe still OK |
| A guided tour from the bottom-left menu | "Take a quick tour": spots each control of the screen you are on (chat 9 steps, Models 8, 3D Studio 6, Extensions, Scheduled), skips what is not on screen, the language's pop-out with the notch, step count, Back, Next / Got it, Esc | tour-look walks every step: card inside the window, beside its target, Got it and Esc close it |

## Report — 2026-10-08: lint clean in every package, two flaky tests fixed

| What | Fix | Commit |
|---|---|---|
| `pnpm lint` failed in desktop, ui, canvas, gen-service (warnings in gen-tools, harness) | 0 findings of any level in all 39 packages: fixture SVG/HTML not linted, dead code removed, CSS state rules below their base rules, false positives suppressed with the reason | `5546fc4e` |
| The 3D studio's Image-stage picture sat under the floating card (lint found a `padding-left: 312px` cancelled by a later `padding`) | pads by the measured cover, as the empty state does; image-stage-look.mjs: before FAILED (picture 409 px, card ends 670), after OK (711–966) | `235892f4` |
| canvas: "window is not defined" after a green run | `dispose()` cancels the queued measurement and settle timer; new test failed before (measured 1) | `587268cb` |
| pi-mac: EPIPE test read "Cannot call write after a stream was destroyed" | the test raced the first write; reproduced 3/3 with a stall after spawn, now waits for the helper to say it closed stdin | `7a97ced0` |

Checked: three full `pnpm test --force` runs back to back, 39/39 each, no unhandled errors; typecheck 39/39; installed.

## Report — 2026-10-08: one icon family, Hugeicons at 1px

**The ask.** the user liked 1px icons beside 13px text, and preferred Hugeicons over the hand-drawn ones (the connector icon "really low quality"). Measured first: SF 13px regular stems are ~1.23px, 14px ~1.33, 13px medium ~1.48. The app drew every icon at 1.25px from two systems: 35 Hugeicons glyphs (24-grid) and 56 + 27 hand-drawn 16-grid icons. Evidence: `deliverables/icon-review-2026-10-08/` (every icon as drawn, 6x magnified, candidate sheets, before/after in the app).

| Change | Where | Commit |
|---|---|---|
| `@hugeicons/core-free-icons` 4.3.5 (MIT), one module per icon | packages/ui | `fccc658d` |
| All 56 `icons.tsx` icons drawn from Hugeicons, every export name kept, so no call site moved; where an idea is already a glyph (chat, image, video, audio, puzzle, folder, compass), the icon is that glyph | packages/ui icons.tsx | `fccc658d` |
| Connector is a real plug (Plug01); Gauge (a filling pie) and Speed (a speedometer) read apart in the message bar; gears became a wrench | icons.tsx | `fccc658d` |
| GitHub: the brand's own mark (simple-icons), not a drawn copy | icons.tsx | `fccc658d` |
| The second hand-drawn set (settings/icons.tsx, 27) re-exports the shared set; 18 new shared icons cover what only it had | apps/desktop | `fccc658d` |
| One-offs moved onto the set: "Show" folder, the generic-app and canvas marks, ModelsView's view toggles (now with accessible names) and download count, MediaCard's corner controls | ui + desktop | `fccc658d` |
| `--pd-icon-stroke` defaults to **1** in every flavor; a settings file saved under the old 1.25 default moves to 1 once (`iconStrokeRev`), a later 1.25 is kept | themes, settings | `fccc658d` |
| Kept on purpose, a step heavier: icons lying on pictures (1.6, scoped on `.pd-media-btn`); the models download count (1.25, the user's "slightly thicker") | global.css, ModelsView | `fccc658d` |
| Kept as they are: the filled warning badge over photos, the audio player's filled play/pause, the file glyph's letterforms and the project folder morph (already Hugeicons-based or the user's drawings) | — | — |
| Design language: Icons assets re-rendered (115), its cards use the same drawings at 1px (`.bb-icon`), Iconography rules rewritten, backdrops retaken from the new build; artifact v6 | design/language | this commit |

**Follow-up (the user: "the top left buttons for the computer use icon have a bit of mushiness").** The window's three lights were stroked rings of r 0.7, 2.2 apart, under a bar at 6. At 16px each rounded into a 1.9px blob, 1.5px from the next and against the top edge, so they ran into one bar. Now they are solid dots of r 0.9, 3 apart, with the bar at 6.75, aligned to whole pixels on a 2x screen (`b303f8ea`, test `079053e5`; a test holds the spacing). Installed; design language v7. Images: `11-computer-use-lights-before-after.png`, `12-…-variants.png`.

**Checked.** ui 431 and desktop 3,568 tests (a new one for the migration), typecheck clean. `tests/e2e/icons-look.mjs` ran headless before and after: sidebar, + menu with Connectors, a tool chain with its message actions, Extensions, Models, Settings. The before/after crops are in the deliverables. No icon needed drawing by hand: every concept had a Hugeicons drawing that fits.


## Report — 2026-10-08: example cards, in place on the real app

**The ask.** Example cards and where they appear: centre-screen popups the first time a feature is used, a connector page showing a sample message sent and done with the tool, and pop-out cards with a "<" notch on hover, an animation on top and Got it bottom right. All of it is in the Design System artifact (, v5) under **In the app** and **Anatomy**. Each in-app card sits over the real app, photographed headless at 2x by `apps/desktop/tests/e2e/design-moments-probe.mjs`. Evidence: `deliverables/design-language-in-app-2026-10-07/`.

| Card | Where | What plays |
|---|---|---|
| Intro: Computer use | centred over a new chat, the first time Bobble asks to use an app | the Computer use demo (Bobble's real cursor, "Typing" and "Clicking" pill); "Choose apps" + **Got it** |
| Intro: 3D Studio | centred over the studio the first time it opens | a flat lamp picture, three dots, the lamp model building from the ground up; **Got it** |
| Pop-out: Segment | from the studio rail's real Segment button, "<" notch pointing at it | your cursor hovers, the card opens out of the notch, the lamp colours part by part and comes apart, Got it closes it |
| Pop-out: Connectors | rising from the composer's +, notch pointing down | the + menu, small: Google Calendar's switch flips on beside Gmail (official marks copied from the app) |
| Try it | Google Calendar's page (a stand-in server, so it shows the working state) | the sample ask is sent, two rows "Used <mark> Google Calendar <action>" spin then finish, Done, the answer, a day with the free hour in teal |
| Intro card, Pop-out (anatomy) | — | numbered parts; the notch in all four directions |

**New in the language.** `.bb-intro` + `.bb-scrim` (the bobble flavor's own scrim: 35% / 50% black, 8px blur; new `scrim` token), `.bb-popout` with `--left/--down/--up/--right` and `--notch`, `.bb-btn` (primary in ink, quiet). In-app loops may run to 6.4 s with a 1.8 s hold, because a conversation needs reading time (motion.md).

**Checked.** Every card rendered headless in light and dark and looked at; the animated ones as six-frame strips seeked to exact times (pop-outs open, play, and close on Got it; Try it runs ask, rows, Done, answer); Reduce Motion stills show the open card or the finished exchange. The connector row copies `activity-chain.tsx` exactly (22px icon box, "Used" muted, the app's 14px mark, name at 550, action secondary). The live page itself was not checked; the built-in browser is not signed in.

**Words.** "Got it" without the exclamation mark, per the voice rule ("no exclamation marks").


## Report — 2026-10-07: Bobble's design language (a Design System artifact)

**The ask.** Bobble's own design language at Anthropic's level, its building blocks and anatomy, without the components yet. Built as a Design System artifact, private to the user (source in `design/language/project/`, mirrored byte for byte). Evidence: `deliverables/design-language-2026-10-07/` (every card, light and dark, plus frame strips of each demo).

### What it holds
| Part | What | Source |
|---|---|---|
| Tokens | the shipping neutrals, radii, shadows; the mark's three hues with a tint and an ink each; `on-hue`; `agent` blue; 8 durations, 7 curves | `packages/themes` bobble flavor; `bobble-tiles.ts` before 13028e18; `agent-cursor.ts`; `global.css` loader |
| Type | Fraunces (OFL, variable, `SOFT 100`, `WONK 0`) names things; the system face does the rest; 12 styles | new; font file in `fonts/` |
| Building blocks (8) | Tile, Line, Frame, Picture, Chart, Cells, Cursor, Chip: one `bundle.css` (`.bb-*`) | new, except the cursor (the user's drawing, pasted) |
| Brand (3) | Mark (clear space, hues, app icon), Hues (one job each), Type | the mark and icon copied |
| Motion (2) | Curves (each verb doing its verb), Slide (the mark's puzzle, rule-checked frame by frame) | the loader's own curve and beat |
| Scenes (3) | Kinds (doc, deck, sheet, design), Month (marks landing on the diagonal), Trend | new |
| Demos (3) | Edit (select, ask, rewritten), Computer use (the real cursor's 300 ms glide, 150 ms squeeze, "Typing"/"Clicking" pill), Parts (a lamp tinted part by part, then taken apart) | timings from `agent-cursor.ts` |
| Anatomy (3) | Made card, Demo card (a connector's explore card), Toolbar | new |
| Brand book | README (principles, colour, type, shape, voice with real app copy, iconography) + Pictures + Motion sections; a README per card | — |
| Assets | 4 logos, 2 cursors, 90 icons (the 34 Hugeicons glyphs + 56 control icons, rendered from `packages/ui`; GitHub's mark excluded), 2 licences | copied |

### Decisions for the user
| # | Change | Why |
|---|---|---|
| 1 | **Accent is teal** (`teal-ink` light / `teal` dark), not the shipping system blue `#0071e3` | the hues are the brand; blue is now the agent's alone |
| 2 | **Muted text `#69696e`** replaces `#86868b` | `#86868b` is 3.3:1 on ground; the new one is 4.6:1 or more on every surface, both themes |
| 3 | **Hue jobs:** teal = words and numbers, sun = pictures and pages, pink = things that move (video, 3D) | one hue per picture, so a colour says what kind of thing it is |
| 4 | **Display face Fraunces, softened** | the system face had no voice for titles; Soft 100 rounds the terminals toward the tile corner |
| 5 | The language **copies the shipping cursor**; my first pink-heeled pointer and press ring were wrong and are gone | `agent-cursor.ts`: "nothing else may carry its own copy" |

### Checked
- every card rendered headless (Playwright, the page's own tokens.css compile) in light and dark and LOOKED at; the demos as six-frame strips seeked to exact times; Reduce Motion stills show each result
- contrast: every text pair the README names holds 4.5:1 (focus 3:1) in both themes
- not checked: the live page itself; the built-in browser is not signed in to claude.ai


## Report — 2026-10-06/07: connectors that work, a + › Connectors menu, Blender as a command

**The question.** "are the connectors seamless and working at all?" — measured, the first time a real model met a real MCP server in the real app (`connector-call-probe.mjs`, Qwen 3.5 4B, the official Time server): the bridge worked, but **the model was never told a connector existed** (asked the time in Tokyo it ran `date` and tried curl), `pi-tool list` taught the wrong commands, a Finder-launched Bobble could not even start `npx`/`uvx` servers, and the Blender connector could never work with the add-on installed.

### Fixed
| # | Found | Fix | Commit | Verified |
|---|---|---|---|---|
| 1 | The prompt never names a connector the person added | mcp-lite publishes the enabled connectors (tool bus) from the registry before any server starts; the CLI prompt lists them, one line each: `pi-tool time — Current time and timezone conversions. (a connector)` | `dc71ecbc` | live (4B): asked plainly, it ran `pi-tool time` → `--help` → the call and answered **6:21 AM Thursday in Tokyo**; turn 1 read **3,790 / 3,930** prompt tokens from the warmed cache, each later request ~97% |
| 2 | `pi-tool list` told a CLI model to use `mcp_call`/`mcp_schema`; `pi-tool time --help` was an error | CLI wording; `pi-tool <id>` / `--help` lists that connector's tools | `b0e2b584` | tests; live `pi-tool list` |
| 3 | Finder PATH: `spawn npx ENOENT` for 27 of 29 catalog servers | look in Homebrew, `~/.local/bin`, cargo, Volta, Bun, newest nvm; that folder in front of the server's PATH; a missing `uvx` runs on the app's own uv; no Node → "This connector runs on Node.js (`npx`), which isn't installed on this Mac…" | `5e1f6599` | tests; the live run above **under the bare Finder PATH** |
| 4 | The 4B called a tool named `time` ("Tool time not found") | a connector named as a tool runs as the `pi-tool` line it meant | `de91cffa` | tests (the 4B's exact calls); the rerun went straight to `pi-tool time` |
| 5 | The user: "+ menu … turn (installed) on and off … their actual app / connector icon" | **+ › Connectors**: Browse, Manage, a rule, every installed connector with its real mark and a switch (`DropdownMenuSwitchItem`, one focus stop, stays open); a flip re-opens this chat's session once it is idle | `87d104b6` | `connectors-menu-look.mjs` OK (rows, marks, switch state = registry, flip lands in the file, Manage opens the screen) — `deliverables/connectors-2026-10-06/plus-menu-connectors-*.png` |
| 6 | Blender: the catalog ran `uvx blender-mcp`, a third-party server whose messages Blender Lab's add-on (the one installed) rejects ("Unknown request type") — every call failed; it also carried telemetry and cloud asset tools | **`blender scene | run | render`** — a small command on the add-on's own wire (NUL-terminated `{"type":"execute"}`), registered only where Blender is installed; built-in card shown only where detected | `9f39811a`, `5a8919a5` | fake-add-on tests; the code in Blender 5.2 background (scene read; quick render 1 s, EEVEE 2.7 s at 25%); a **read-only** scene query against the user's running Blender: ok in 452 ms, errors come back as tracebacks |
| 7 | The user: "standing no emoji's rule" (a wrench emoji on a custom server) | a connector without a mark gets the neutral connector glyph; rule saved | `c2093226` | menu look, zoomed |

**State.** suites: desktop 3,566 (+1 known timing flake under the full parallel run, passes alone) · ui 431 · harness 1,907 · mcp-lite 110 · mac-connectors 81 · tool-bus 6 · inference 404 · providers 209 / 32 · typecheck clean.

### Not done / the user's call
| Item | Why |
|---|---|
| A model-driven Blender run that **changes** a scene | it would edit the user's open Blender session; the read-only path is verified |
| Natural "what time is it" sometimes still goes to `date` | `date` is a right answer too; named or not, the connector is now reached |

## Addendum — 2026-10-02: Qwen3.8 27B thinks at medium effort (the user: "it's xhigh by default, set it to medium")

| What | How | Verified by |
|---|---|---|
| The 27B's thinking effort pinned to **medium** | `CatalogModel.chatTemplateKwargs: { reasoning_effort: 'medium' }`, merged into the one `--chat-template-kwargs` the launch carries (`{"preserved_thinking":true,"reasoning_effort":"medium"}`); the MLX twin's template default set to medium; a request that names an effort still wins — `61ede173` | unit tests (launch args, catalog, template patch); llama.cpp b10603's own `/apply-template` on Qwen's template, froggeric v22 and v22.5: **xhigh → medium on the first two**, medium on v22.5 (which had already changed its default) |
| A prefill trap the pin closes | the warm-up prime renders with thinking off, which drops xhigh's "Reasoning effort is set to xhigh…" line from the system turn — so under an xhigh template the primed prefix never matched the turn | same render: prime ≠ turn before, prime = turn after |
| **Live, on the real 27B** (headless, on AC) | `effort-prefill-probe.mjs` | launch carries `{"preserved_thinking":true,"reasoning_effort":"medium"}`; the server renders medium, and xhigh when a request names it; **thoughts 30–350 chars, "Thought for 10s / 13s", both turns answered correctly** (the day before, at xhigh: 6k–20k-char thoughts that ran into the output limit) — `deliverables/effort-prefill-2026-10-02/qwen38-27b-medium-two-turns.png` |

### Prefill — what the check found, and what was fixed
| # | Found (server's own log, `[pi-diag-usage]` + `[llama]` slot lines) | Fix | Commit | Verified |
|---|---|---|---|---|
| 1 | Every side call sent with `enable_thinking:false` (warm-up, prime, title, reviewer, fixer) parted from the chat **right after the tool list**: froggeric's Qwen 3.8 template writes its tool instructions differently when thinking is off. Server: `f_sim_best = 0.224` | the system turn follows the conversation's thinking, not one request's switch (`patchSystemTurnThinking`, in every cached template's patch set); the warm-up and the prime send no switch of their own (Gemma 4's `<|think|>` sits at the top of its system turn — the same trap) | `1919d1c1` | through llama-server's own renderer: title shares **21% → 100%** of the chat's prompt; live 27B: title `f_sim 0.983`, turn 1 **96%** from the warmed prefix |
| 2 | "Getting ready" cleared one tick after the warm-up **started** (~14 s before the prefix was resident) — turn 1, 96% cached, still waited 12.7 s | the label waits for the in-flight warm-up | `3bee16cd` | test fails without / passes with; live: label up 4.2 s → **20.7 s** (the warm-up's real length) |
| 3 | Launched beside another model, the 27B answered every request with an in-stream `{"error":"Compute error."}` — read as an **empty reply**, then nudged, then titled, chat stuck on nothing | both providers turn an error frame into an error the person sees ("short of memory…") | `0582d0f6` | tests (llama.cpp + MLX) |
| 4 | Re-prefills were invisible in the app's logs | llama-server's slot/LCP/checkpoint lines are logged (and written beside `PI_DIAG_PROMPTS`) | `9573d023` | every run above |
| — | Qwen 3.5 4B, the full flow after the fixes | — | — | **effort-prefill OK**: turn 1 **96%**, first token **426 ms**; turn 2 **98%**, **321 ms**; same server both turns |

### Found, not fixed — the user's call
| Finding | Measured | Options |
|---|---|---|
| **The guardian unloads the 27B between turns** on this 24 GB Mac. It loads to ~16 GB (free 82% → 14–15%, with or without the vision projector, at a 12k window), under the guardian's 15% pause line; 20 readings later it sheds and parks (stops) the model, so each turn reloads it and reads its prompt cold: **first token 17–26 s, `cached_tokens=0`** (4 runs). The cache itself works when the server stays up (#1). | `qwen38-27b-guardian-log.txt`: `PARK the chat model: 14% of memory is free — paused for 20 readings and it did not come back` | (a) keep it — the machine comes first; (b) let an idle chat model stay loaded while nothing swaps or stalls (sheds at 8% / swap+tight / stall unchanged); (c) a smaller 27B quant (~10–11 GB); (d) fewer apps open. A window-sizing change was tried and **reverted** (`cd63e23c`): the window was already 12k — not the lever. |
| Currency `$…$` in a reply renders as inline maths ("$1.10, then x + … = 1.10$") | 4B turn 2 screenshot | filed as a separate task |


Installed (`pnpm ship:local`, packaged smoke OK); the installed bundle carries the pin and the four prefill fixes. Images, reports and server logs: `deliverables/effort-prefill-2026-10-02/`.

## Report — 2026-10-01: a visual-learner student, Bobble × five local models vs ChatGPT (logged out)

**The user's asks.** (1) "drive bobble visually as a user and go and ask for some explanation of some math problem, as a visual learner, maybe 1-3 turns … then … go to the chatgpt.com website and see if you think bobble does better … also test with a few others, gemma4-12b, ling 3 tiny, minicpm 2b and then feasibly comparable to oais model: qwen3.8-27b"; (2) mid-run: "explanation shoudl be inline and inline card should be at the bottom also!"; (3) on the reviewer's "Run this command?" modal: "put this sort of permission popup just as a little card same width as the input bar floating directly above it (not on top of), and make the 'ask user' question modals and any user inputs from the model or for the chat just appear there".

**How it was run.** One student, the same opening for every system: *"hi! im a really visual learner and i never got why the area of a circle is πr². like where does the r squared even come from?? can you show me so it actually makes sense"*, then follow-ups a confused student would really send, adapted to what each answer showed. Bobble was driven headless (`apps/desktop/tests/e2e/drive-server.mjs`) by clicks, typing and full-window screenshots only — the one thing read from the page is whether Stop is showing. ChatGPT in the built-in browser, logged out, no account.

**State.** main `9c72996b` (14 commits today, `e0d414d1` … `9c72996b`) · **installed** (`pnpm ship:local`, packaged smoke OK: 3 extensions, pi from the bundle, a maths page from the asar, pd-preview) · suites: desktop 3,565 · ui 431 · harness 1,901 · canvas 392 · mathviz 93 · provider-llamacpp 208 · provider-mlx 31 · top-level typecheck clean · e2e: permission, round9-harness, tasklist, notif-redesign, dialog-focus, turn-cards, ask-card-look all OK · no change to any system prompt or tool schema (tool-result text and nudges only), so the prompt prefix — and prefill — are untouched.

**Images:** `deliverables/student-comparison-2026-10-01/` — `chatgpt-*`, `bobble-<model>-*`, `ui-ask-card-*`.

### C1. Who explained it — the student's view
| System | Turn 1 | Turn 2 | Turn 3 | Resolved the confusion? |
|---|---|---|---|---|
| **ChatGPT** (logged out, web) | 10 s · clear, correct text with typeset maths; ASCII "pictures" (a diamond for the circle, a trapezoid for the rectangle); one small formula card (a circle, r = 3, A = 28.27) that shows no rearranging | asked for an actual picture → "Creating image" → **login wall**, no text | asked again → **login wall** | a 4th, text-only ask: excellent (whole circumference split top/bottom, a rope analogy, "correction to my earlier explanation") — yes, in words; it never showed a picture |
| Bobble · Qwen 3.5 4B | 166 s · no chat reply; an ASCII doc with a wrong row; an error toast | 218 s · no reply; another ASCII doc | 361 s · a doc + a third-person reply, halves right | partly |
| Bobble · Gemma 4 12B | 167 s · flowchart (raw `$\pi r$` in its nodes), the explanation written twice, and a page that plays 4 steps (wedged circle beside a separate box) | 288 s · an "onion" flowchart, top/bottom explained **wrong**, a generated image (a woven disc) that never reached the chat | 26 s · **empty reply** (548 tokens out, none shown) | no |
| Bobble · Ling 3.0 Tiny | 21.5 min · the hand-drawn-figure refusal read as a tool bug; three SVG tries; "too long for the context window" | 8 s · the chat could never send again | new chat, 16 min · 53 reads of one file, the loop guard's abort, "Done" over nothing | no |
| Bobble · MiniCPM 5 2B | 26.5 min · 25+ files (charts, maths, four "final answer" .md files), the window froze; Stop could not be clicked | — | — | no |
| Bobble · Qwen 3.8 27B | 617 s · **correct, clear text and an interactive page in the chat** (wedges, "cut & rearrange", a πr × r rectangle, slices and r sliders), the page at the reply's foot | ~23 min · "You're right — that box was a cheat. Let me actually draw the wedges rearranged…", then three thinks (20k, 6k, 19k characters) each cut off at the **output limit** — nothing drawn; compaction summarized nothing, twice | — (stopped there: a student would have left) | turn 1, yes, in words and a page; the picture it promised for turn 2, no |

**Verdict.** ChatGPT's words are faster and steadier (10–20 s a turn, always correct), but a logged-out visual learner never gets a picture — two asks for one ended at a login wall. Bobble with Qwen 3.8 27B is the only system that put a real, moving, interactive explanation in front of the student — and its words were as good as ChatGPT's first answer — at ten minutes a turn on this 24 GB Mac, at the edge of its memory. The small models (Ling, MiniCPM) never explained anything; Gemma 12B explained turn 1 well and then went wrong.

### C2. Fixed today — every one found by the student runs, each reproduced first
| # | Found (model, what the student saw) | Fix | Commit | Verified by |
|---|---|---|---|---|
| 1 | Gemma · the page sat on step 1 for good | canvas: a page whose scripts ran restarts on a changed snapshot; the same snapshot changes nothing; the host resends to a fresh frame | `e0d414d1` | harness repro (stuck → 1→2→3); in the app Gemma's page told all four steps |
| 2 | Gemma · an empty reply, nothing under the question; 4B · "Agent is already processing" toast | harness: the empty-reply nudge fires without a tool too (not on its own private steers); all five agent_end steers wait for idle | `ebf7d12d` | tests fail without, pass with |
| 3 | Gemma · 548 tokens settled to nothing, no trace | providers: `[pi-ctx]` names an empty reply / a cut call, with what was cut | `edc1ae96` | tests |
| 4 | Gemma · `$\pi r^2$`, `\times` in flowcharts and the page's card | `texPlain` (mathviz): titles and diagram labels read as πr², × — node ids and indents untouched | `be1c91a2` | tests (the Gemma labels verbatim) |
| 5 | Ling · the chat could never send again | llama.cpp overflow: after tool results, older calls' long arguments are elided (sizes kept), then older thoughts | `7cf5d72a` | test (Ling's shape) |
| 6 | Ling · read the refusal as a tool bug, never ran `--help` | the hand-drawn-figure refusal carries a whole small spec; a test proves mathviz accepts it | `7bc977ab` | tests |
| 7 | Ling · "Done" over nothing after the loop guard's abort | after an abort, once idle: "You were stopped: … answer in words" | `983c600b` | wiring test |
| 8 | MiniCPM · the window froze (126 % CPU, 1.7 GB; the inspector could not attach) | rows memoized on stable step data; a row's details made when first opened | `3d9c1ac1` | replayed offline: an update 130 ms → 1 ms at 183 steps, DOM 11.7k → 3.3k |
| 9 | Qwen 27B · "fetch failed" ×2, "working" forever with 79 % free | the guardian resumes the model it parked; a parked model is woken before a send | `19b42a23` | test; rerun: the park was refused mid-request and the turn answered |
| 10 | The user · "explanation should be inline" | the math command's page is an inline Explanation card (any size), its raw view the spec | `f38dbfb0` | Qwen 27B's turn 1 (screenshot) |
| 11 | The user · "inline card should be at the bottom" | finished cards stand at the reply's foot, after its words | `483d1595` | test; Qwen 27B's turn 1 |
| 12 | The user · permission modal → a card above the input | AskCard: permission, yes/no, ask_user, select/input — one card the composer's width, in the flow above it; Escape = Don't | `67733bbc` | ask-card-look (width = composer's, bottom above its top), 5 suite probes |
| 13 | Ling · "Worked for 52s" over a sixteen-minute turn | "Worked for" is never less than the chain's wall-clock span (its first request to its last result) | `9c72996b` | test |
| — | the drive tooling | drive-server (+ /quit stops the model first), fetch-models-probe | `1a179826` | used for every run |

### C3. Found, not fixed yet
| Finding | Where | Note |
|---|---|---|
| The reviewer flags harmless work as dangerous ("lists a private system path" for `ls` of the chat's own folder; "DANGER" for writing an SVG into it) | permissions/flag-bash | partly the probe's home under `/private/var/folders`; needs a check on a real home before changing the prompt |
| "Show me a picture" of maths → text-to-image (a decorative woven disc), and a generated image not presented never shows in the chat | routing / turn cards | should go to math (or svg figures); an unpresented result should still be visible |
| The same explanation written twice (before and after the tool call) | Gemma | prompt pressure, not enforcement |
| First send on a 27B: "starting up · 122 s" | prefill warm-up | the select-time warm-up does not cover it |
| A 2B looping 26 minutes with no identical calls → the loop guard never trips | loop detector | a wall-clock budget for "no progress" |
| The renderer page was replaced mid-turn on the 27B under swap (the driver's handle died; CDP drove on) | app / memory | 10–13 % free throughout |
| An inline maths page is not rebuilt after an app restart (its result text is "Drew …", not "Presented …") | present-store rehydration | small |
| **Thinking eats the whole output budget**: Qwen 27B thought 20k characters, hit `length`, three times, no answer | llama.cpp launch: `--reasoning-budget -1` (off by default, by design) | proposal: cap thinking at the output limit minus room for the reply, with the budget message — a defaults change, so the user's call |
| Compaction summarized nothing ("(none) — No conversation content was provided to summarize") and cost a model call each time | pi compaction on a small window | the known "frees nothing" (`pi-desktop-compaction-defaults`) |
| "Thought for 1m 28s" over ~20 minutes of thinking | ThreadActivity thought estimate | the token estimate uses the live tps; same family as the "Worked for" fix |
| A 27B on this 24 GB Mac: park → resume → swap → park (two cycles in one turn) | guardian | the resume works; a backoff (stop auto-resuming after two parks; the next send still wakes it) would end the ping-pong |

## Report — 2026-09-26 day: maths explanations the model makes itself

**The user's asks.** (1) "it should really feel like there's an explanation going on … like a 3b1b explanation … smooth move/scale/slide … it has to show direction … little nudges … visual cause and effect … a real teacher"; (2) on the SHM page and the proof: "focus on the math animations and explanations right now, generated by the model itself, everything should be clean and clear, there's some faded text … triangles could be a solid color".

**How it was judged.** Only pages the 4B wrote itself (qwen3.5-4b-mtp, headless visual suite, 5-minute cap per task), filmed at 1 s … 48 s of their telling. Every failure became a general reader or harness fix — never a hand-made page — and the 4B's own specs were then redrawn with the new reader for before/after. A library of worked examples for the model to copy was considered and rejected: it would be my pages, not the model's.

**State.** main `63d038a7` (11 commits today, `abe13463` … `63d038a7`) · **installed** at 13:52 (`pnpm ship:local`, packaged smoke OK: 3 extensions load, pi spawns from the bundle, pd-preview serves) · suites: harness 1,893 · mathviz 90 · gen-tools 64 · top-level typecheck clean · the six lesson fixtures draw clear.

**Images:** `deliverables/visual-quality/math-2026-09-26/` — `model-pages-now.png` (the 4B's own pages as the app draws them now), `ba*.png` (before/after per spec, runs 4, 6, 7), `run6-*-as-drawn.png`.

### M1. The page tells itself (the user's brief) — `abe13463`
| What | Verified by |
|---|---|
| Step 1 alone, then each step's words appear while the figure moves to that step's values (1.1 s, eased); Pause / Show all while it plays; then sliders, Back, Next, Play again; any control ends the telling | math-visual-probe (the app, scripted model); filmstrips |
| Direction: each moving object gets an orange arrow from where it was and a faint copy left there — along the curve it took when the move curves (`0ee16491`) | filmstrips (the unit circle's point, the projectile) |
| Cause and effect: a step's `nudge` wiggles a slider around its resting value while what depends on it follows | SHM fixture, step 3 |
| Text never fades (dimmed labels turn mute grey; a label of a fading part is whole-and-muted or gone); solid role fills for objects, pale `-light` fills for areas | tests on the SVG; fixtures looked at |
| Narrow canvas: the step being read is a caption pinned at the foot | narrow screenshot |

### M2. The 4B's rounds — what its own pages lost, and the general fix
| Round | What its pages showed | Fix | Commit |
|---|---|---|---|
| 1–3 | kinds in its own words, sliders as `"a = 3"`/dicts, a path as a Python list; 30 "outside" reports for a clipped tangent; `edit` given its edits as JSON text ×3; its page presented 15× running; SHM ended on an empty reply | read from what they carry; lines clipped, not reported; five fixes at a time; a repair rung for structure sent as text; present answers a maths page; a silent turn is steered on | `9293ce24` `a879e315` `33656c0a` `ecd57eda` |
| 4 | the mass under the view's floor; A·cos(ωt), A = 80, in a −1.2..1.2 plot (an empty grid); y = mx + c flat in −60..100; "a² = 6400" resting at 20 % ink; a solid square hiding its triangles; the lever never reached math (Mermaid ×3 → `svg --figure "<svg…>"` → a painted seesaw); the derivative's spec typed into a bash heredoc, never drawn | views and y-ranges fitted to what the steps show; labels whole or gone; leader lines; ground areas pale; heredoc specs drawn and heredoc maths SVG refused like a write; a switch then a word keeps the word; failed physics flowcharts and seesaw image prompts point at math | `a5130510` |
| 5 | (cut short: the lid closed, the Mac slept) a ball r = 0.5 in a view 100 wide that never moved; `"endpoints"`; its dimensions and captions in their own lists, dropped | still steps take the play slider through its range; discs ≥ 6 px; parts listed by kind; a zero-length "tangent" said with where a tangent belongs; **present names a maths page's open problems once** | `709978b9` |
| 6 | a unit circle refused for `"x in 0..6.28"` alone; the derivative's point and tangent listed as `"elements"` beside `"function": "f(x) = x^2"`, dropped; every curve dimmed by steps that pointed elsewhere; two unnamed curves | ranges with no start; x/y sliders in a figure; graph elements read (a point on the curve, its tangent, "slope {m}"), framed on the slider; per-panel dimming; curves named | `0ee16491` |
| 7 | the projectile's flight a ripple along the top of −75..25; a ball that never left the launch point (three sliders, none played); `"set": {"ball": {…}}` refused twice, then every set deleted; squares by `"size"` and legs by angle + length refused; sliders under `"controls"`; a slider under `"point"` and captions under `"labels"`, silently dropped | the frame on the story; the slider called t is the story's time; a part's "set" left out and said; the forms read; what went unread is said, with the forms that draw it | `85aa9c60` `63d038a7` |

### M3. The runs (the real 4B, 5-minute cap)
| Run | Code | Pages drawn | What the pages were |
|---|---|---|---|
| 4 | `33656c0a`+ | 4 of 6 | lever → a painted PNG; derivative never drawn (heredoc) |
| 5 | `a5130510` | — | stopped: the lid was closed (13-minute silences), numbers meaningless |
| 6 | `709978b9` | 6 of 7 | projectile lost to a model-server stall (143 chunks, then 5 min of keepalives); **the lever reached math** via the diagram pointer; Pythagoras was pushed back at present and fixed its page; SHM's heredoc spec drawn in the bash result — a moving mass beside its graph |
| 7 | `0ee16491` | 6 of 7 | Pythagoras refused twice (fixed in round 7); the line page had no steps and the model hand-wrote HTML after; the derivative's slider hid under "point" (now said) |

**What is still weak — honestly.** The 4B's physics and geometry are its own: the Pythagoras pages are never a correct proof (Garfield's trapezoid with the wrong corners; squares all centred on the origin); the projectile's `theta/deg` flies the ball at 45 radians; the lever's torques are mis-multiplied in the words. The reader draws what it wrote, cleanly; it cannot make it right. Pages move and read clearly now; whether they teach depends on the model.

### M4. Harness and app findings
| Finding | Fix | Verified by |
|---|---|---|
| A 978 s "5-minute" task: the lid was closed and the Mac slept (a 13-minute silence in the app log; pmset sleep / DarkWake) | run stopped cleanly (model server first, then the app; no crash report); keep-awake requested; rerun with the lid open | pmset log |
| A model-server stream stalled after 143 chunks and sent only keepalives for 5 minutes — nothing notices a silent stream | offered as a separate task (a stall watchdog) — a session picked it up | app log |
| A bash heredoc went round both the spec drawing and the hand-drawn-figure refusal | `bash-writes.ts`: what a bash line writes meets the write's rules | wiring test through the hooks; run 6's SHM drew from one |
| `svg --figure "<svg…>"` lost its markup (`figure: false`) | a switch followed by a word: switch on, word positional | CLI tests |
| A maths page with open problems was presented and the turn ended | present names them once, then lets it through | run 6: Pythagoras fixed its page after the push |

## Report — 2026-09-26 00:30 (hard stop): the showcase, the math extension, OmniSVG 1.1, VFIG, the blue kit

**The user's asks this round.** (1) the math extension: "a standard style and control such that we can deterministically have it iterate when things look off"; (2) "remove token limit on vfig"; (3) "are we using omnisvg 1.1? … check the 8b model @ q8"; (4) "this greenish/pale blue isn't that great … keep using [the app's blue]"; (5) "if asked for pythagorean theorem explanation visually, do you have text that appears side by side as the triangles are rearranged"; (6) wrap-up: one fresh prompt per visual kind, screenshots, this report.

**State.** main `db67f548` (38 commits since `741d317d`), dist rebuilt at `db67f548` (headless launch checked) · installed build still `c034085d` — **not installed tonight** (hard stop; `pnpm ship:local` is the next step) · suites: harness 1,878 · mathviz 49 · gen-tools 64 · design-kit 41 · charts 130 · office-gen 184 (Python) · the desktop files touched 116 · top-level typecheck clean.

### S. The showcase — eleven prompts never run before, the real 4B, headless (qwen3.5-4b-mtp, rapid-mlx, 160 s cap each)
Sheet: `deliverables/visual-quality/showcase-2026-09-26.png` (the products, looked at). 8 of 11 gave the user a real product; 7 hit the 160 s cap, most after presenting.

| Kind | Prompt (fresh) | Outcome | What is wrong in it |
|---|---|---|---|
| Math (the model) | projectile motion, animated | ❌ capped, no page: it sent a data dump (`"history": [{t, x, y}…]`) instead of a spec, got the new error, then thought out the turn | the 4B still does not reach a working spec unaided on a new physics prompt; the Pythagorean page in the sheet is the FIXTURE, not the model |
| Chart | café sales, two weeks | ✅ 72 s, drawn | four one-week charts, not one grouped chart; its reply got Wed's change backwards (+6 said −6); inline charts wear their look's mauve, not the app's blue |
| Diagram | library holds, 7-day expiry | ✅ 29 s | good: decisions, yes/no branches, the expiry path |
| Word | first-flat tenancy checklist | ✅ presented (capped after) | the four section headings are missing; 4 pages for "one page" |
| Excel | York trip for 28 students | ✅ 74 s | designed well; the numbers disagree (4,852 vs a grand total of 6,944; the pie is of quantities; percentages sum to 143) |
| PowerPoint | 9:15 school start, 6 slides | ✅ 82 s | the strongest product; its statistics are invented, not sourced |
| Website | Tidy Paws grooming van | ✅ presented (capped after) | good look; emoji dogs as the service icons |
| Website + deck | charity 5k: page and sponsor deck | ⚠️ page made and shown; deck FAILED — `office make` flags in one quoted string ("--kind=pptx --brief=…"), then "no slide plan" | the CLI's quoted-flags case, and the office planner's empty reply |
| HyperFrames | podcast title card | ✅ presented (capped after) | calm, dark; the whole title blurs in, not letter by letter as asked |
| Image | Tokyo tea shop in rain | ✅ Qwen-Image 2.1, saved | excellent picture; the cap ended the turn before it was presented |
| SVG | hot-air balloon over hills | ✅ OmniSVG 4B, presented | simple and a little crude (the basket's shape) |

### H. The math extension (`math`, `@bobble/mathviz`)
| What | Commit | Verified by |
|---|---|---|
| A spec → one standard page (light/dark, KaTeX with fonts inlined, no cards, no coloured text); checks measured in every step's state; the checks come back with "fix it in X and run math again" | `66547d62` … `298e692a` | 49 tests; five lesson fixtures looked at |
| STEM run 2 (4B): every visual task reached for `math`, no spec got through — bare ranges, `@path`, invented keys, undeclared names, 3D points | `a3533846`, `a325ad60`, `db72ab0e` | tests; in the app with the mock |
| STEM run 3 (4B, 5 tasks): physics — 5 specs refused (a view as one number, a box sized `[0.4, 0.4, 0.4]`); SHM — copied the error's one example (a sine curve), nothing moved, then told the user to "adjust the amplitude and period sliders" (there were none); calculus — wrote the spec 5×, never ran math, presented the JSON, hand-drawn SVG refused toward Mermaid, then **image generation** ("sos(x)" on the axis) | `7edd1ce5` | the 4B's own specs re-drawn: all six physics specs draw; its unit circle's crowding and doubled arrows are now said |
| …the fixes: an unreadable view is **fitted to the shapes** (every slider setting and step); `[w, h, d]` boxes; title optional; the no-plot error shows a moving example; the result says what the page has ("Nothing on it moves — it has no sliders"); **a written `.math.json` is drawn in the write's own result**; a hand-drawn maths SVG is refused toward math; a maths-figure image prompt is answered with math | `7edd1ce5` | 27 harness + 45 gen-tools + 5 mathviz tests |
| New checks: labels with no clear spot (on a point or a solid disc, crossed by a line) said as one list; two arrows on the same ends; labels keep off solid discs | `7edd1ce5` | the five fixtures stay clear; the 4B's circle at a 3.2-wide view names fewer labels |
| Motion: `lerp`, `ease`, `between`, `clamp`; any part's `opacity` as an expression; dimming drawn as opacity; the **Pythagorean rearrangement** fixture (Next slides each triangle; c² fades out, a² and b² fade in) | `8a120df6` | tests (Node = page JS); steps 1/3/5 looked at |
| The user's brief (2026-09-26): "like a 3b1b explanation … smooth move/scale/slide … show direction … little nudges … visual cause and effect … a real teacher" | `abe13463` | BUILT — the 2026-09-26 day report above |

### I. OmniSVG 1.1 — "fails this badly" was our image path
| Finding | Fix | Evidence |
|---|---|---|
| The picture never reached the model; the marker came before the instruction; no 448×448 on white (alpha dropped: RGBA inputs reached it on black) | `1ac2de2e`, `56ab06e5`, `bb451110` | server log; TS vs the authors' Python on 20 inputs |
| The pick kept scraps | `8373ed8f` overlap with the picture's ink | re-pick of the 30-task run |
| 4B vs 8B at Q8_0: the 8B GGUF's end token was Qwen's (151645), not OmniSVG's (196999) — every 8B sample ran to the cap | GGUF patched (`gguf_set_metadata`) | EOS-fixed re-run, 13 image tasks × 3 before it was stopped for the showcase: 9 of 39 samples end on their own, 19 hit 1,536 tokens, 11 loop — **the 8B at Q8_0 is not the showcase's quality either**; the disparity with the authors' gallery is not model size on our path |

### J. VFIG behind `svg` — no token limit
| What | Commit | Verified by |
|---|---|---|
| Model-card prompt, greedy, n_predict −1, a loop cut where it began, a cut reply closed into a valid file; its own llama-server (32k, q8_0 cache); `svg --figure / --edit` route to it | `a9fcaf6d`, `b17cbd43`, `fe5fa8c4` | 9 + 3 + routing tests |
| A reply that has stopped drawing (defs with no shapes) is cut — lifting the limit had made the 48-icon grid a 17-minute failure, not a success | `86491bde` | 2 tests |
| In the app, real model: Fig. 3.1 → SVG with 4 `<text>` in 38 s; "make the flame gold" edited logo.svg in place | — | vfig-svg-probe OK |
| `svg` lost from the tool bus (bash-CLI "no such command") | `8959e23d` + a test for every gen command | found by that probe |

### K. Harness and app bugs this round
| Bug | Fix | Verified by |
|---|---|---|
| **27 s first token** on a new chat: pi's cloud compaction defaults fired at half our 32k window after a 23k task, summarised one message (1,532 tokens of thinking, 35 s), freed nothing; the next chat queued behind it | `43945a21` the corp roles' rule for chats: compact within an eighth of the window and only when it frees a tenth; a person's Compact always runs | 4 tests; live on the next heavy run |
| **The app crashed at launch** after `43945a21` (main loaded pi, ESM, to read one string) — the crash dialogs the user saw were this and a llama-server I killed by its parent | `db67f548` the string alone, no imports | main.js has no top-level pi require; headless launch reaches the composer |
| A string field given an object (write's content as JSON) failed validation 3× | `a325ad60` | 2 tests |
| `present name` without its extension | `f2275fbc` | 3 tests |
| A traced picture's folder named after its path (`var-folders-4h-…`) | `64b39427` | in dist now |

### L. UI/UX
| Item | State |
|---|---|
| The house kit's teal → the app's blue (#0071E3 / #0A84FF) for every generated page: maths, diagrams, charts, documents, decks | ✅ `5ca9bfef` Paper & blue, all gates (contrast, colour-blind pairs, no purple); maths pages looked at light and dark |
| A reply linking an image that does not exist shows a broken-image glyph (SHM run: the model linked `…mass-on-a-spring.png`) | open |
| The chat shows "compacting" for a frame when the gate holds a compaction | open (cosmetic) |

## Report — 2026-09-25 night: the per-kind visual suite, and the user's two new asks

**How it was checked.** The 15-task visual suite ran on the 4B (qwen3.5-4b-mtp, rapid-mlx, bash-CLI) at build `4eb34a58`/`f6f1d565` — one real turn per kind, the chat screenshot, every picture the model was handed saved (`PD_DIAG_PRESENT_DIR`), prefill per request. Each defect below was reproduced in that run, fixed, and re-run on the 4B (`suite-4b-rerun`: website, nn-widget, icons, intro-anim, math-anim, game-asset) or checked live without a model where one is not needed (office look, server stop, page problems, contact sheets). Suites: harness 1,850 · desktop 3,552 · gen-tools 56 · typechecks and biome clean.

### F. The visual suite (4B) — what each kind produced, what was wrong, what changed
| Task | First run | Fix | Re-run |
|---|---|---|---|
| intro-anim ("6-second animated intro for 'Byte Sized' — playful, title bouncing in") | 488 s, capped: four `media generate image` calls (one saved as `.mp4`), no animation | `f65b8b20` generate_video gets the guideline generate_image had; `d7dff216` HyperFrames reads "bouncing/playful" (letters drop in on a stagger, squash, settle); `e0c04844` "colorful" is a bright run, a clip is as long as its prompt says (was 5 s for "6-second") | 156 s: `media generate video` → a HyperFrames APNG of "Byte Sized" bouncing in (frames looked at) |
| math-anim (Pythagorean rearrangement) | wrote an animated SVG; the diagram guard refused it toward Mermaid; turn ended | `2d2671ee` markup that animates is never a diagram; `f65b8b20` svg answers a prompt that IS markup instead of sending it to OmniSVG | wrote and presented `pythagorean_proof.html`; capped while rewriting it (the partial-rewrite guard held three whole-file rewrites) |
| game-asset (low-poly treasure chest) | "I don't have access to 3D modeling software" + an offer to write vertex data in Python | `ee34d2ba` a prompt line (re-run: made a PICTURE and called it a model — worse) → `fd4f7cf8` with 3D in the app but off, `3d generate` exists and answers how to turn it on; the line is gone | line: failed as above · command: in the next heavy run |
| icons (six line icons) | `svg recipe-app-icons --icons timer,…` ×3 — a slug prompt and a flag svg does not have | `06929516` a flag the command lacks is named in the result; `f65b8b20` caption-style svg prompts | 94 s, 0 errors: wrote six SVGs — which draw NOTHING (shapes nested in a `<path>`); presented as a folder listing, so unseen → `e0c04844` a folder of pictures comes back as a captioned sheet, and a picture that draws nothing is named (sheet rendered from the real six: six blank cells) |
| website (Kiln & Co landing page) | photos hotlinked from recalled Unsplash ids — the hero a bathroom | `f65b8b20` a guideline line (re-run: hotlinked again, "All images are sourced from Unsplash") → `fd4f7cf8` present names a page's pictures that load from addresses nothing in the chat gave the model | line: failed · note: in the next heavy run |
| nn-widget | 489 s, capped: `python3 -m http.server` in the foreground held the turn 5 min | `ee34d2ba` a command whose own process listens on a port and has gone quiet is stopped in seconds (no command list); the clock's explanation, dead since it was written, now fires | 197 s, 0 errors (no server this time); the stop verified with pi's real bash: http.server stopped at 6.6 s, the port freed, a quiet `sleep 9` untouched |
| deck / budget / report | the model saw a 440-px pane: slide 1 at 29 % zoom; three columns | `e0c04844` + `319fcf7c` a look of its own on a hidden editor: every slide on one sheet, a workbook or document wide | office-look-probe on the suite's own files (looked at): 8 slides legible (slide 8's empty body now visible), all columns (every value 0, the chart empty — visible now) |
| report "with sources" | no research; five made-up references; the reply promised "source citations" | `741d317d` office make names a brief's sources that nothing read in the chat backs | in the next heavy run |
| fourier / nn-widget (a canvas that drew nothing) | a screenshot cannot show a script that threw | `e0c04844` a rendered page reports its console errors, exceptions and failed loads | live: a broken page reports `Uncaught TypeError … getContext (line 5)` and `missing-picture.png failed to load`; the suite's Fourier page reports none |
| intro-anim's look | the model was sent the 14 MB APNG — a decoder shows frame 0, an empty card — and described "the title bouncing" | `e0c04844` an animation is six moments on one strip, with their times | tests (frames byte-exact); live in the next run |
| dataviz / image / email / research / svg-art | chart JSON series, blank render-back, CLI placement, announced step, save_to — fixed earlier tonight (`397d3490`, `f6f1d565`, `1ba47daf`, `395e0810`, `42f670f6`) | — | svg-art ran `rm -rf ~/Desktop/lighthouse-blog-header` (made empty folders only; removed) — bash is unrestricted by design, noted |
| template debris | `coordinate present --path=index.html "</parameter"` on 3 of 15 tasks | `06929516` a word that is only a tool-template tag is dropped | — |

**Prefill (the prompt changes):** the video guideline, the page-photos sentence and (since removed) the not-set-up line: the system prompt is 10,224 characters; first-token probe on the 4B: 372 ms, 3,571 of 3,689 prompt tokens from the warm prefix, no re-prefill. The teach skill never enters the system prompt (it rides beside the one message that asks, once per chat); its cost is measured on the STEM run.

### G. The user's new asks (evening)
| Ask | State |
|---|---|
| "make ggufs using unsloth dynamic ideally, run q6_k_m for all" | ✅ `tools/gguf-export` (`4930c820`): llama.cpp has no Q6_K_M; Unsloth's Q6 is UD-Q6_K_XL — its per-tensor recipe read off Unsloth's own GGUF headers for each base (attention q/k/v at Q8_0 in every layer, ffn_down in 10 layers and gate/up in 5 at Q8_0, embeddings Q8_0, the rest Q6_K) and applied to the fine-tunes. VFIG-4B 3.66 GB and IntroSVG-7B 6.96 GB — exactly Unsloth's base sizes; HiVG-3B 3.03 GB (+0.26 GB: its own output head). Downloads deleted after; the training dashboard's export is design-only (TR-10/11), so this is the piece it will call |
| "test that against the current 4b omnisvg both for image and text and both to svg along with editing existing competently" | 🟡 running: 4 models × (10 text, 6 image, 4 edit), each in its authors' own prompt and sampling. Smoke: on the kinetic-theory figure VFIG rebuilt it with every label as text (one stray dashed diagonal); OmniSVG drew a circle; IntroSVG a box |
| "test some math/physics/chemistry... practice problem requests … add a teach skill.md … detect and inject automatically" | 🟡 built, run queued: `fd4f7cf8` a bundled MIT skill (IES practice guide, Rosenshine, Mayer, Tversky; worked steps, a labelled figure when the problem has a shape, animation only for change, practice to finish), in Skills (new "Learning" category), and attached by the harness once per chat beside a message that asks to learn or sets a problem. Five STEM tasks in the suite, the first with the Fig. 3.1 figure attached |

## Report — 2026-09-25 evening (the user: "a table documenting the bugfixes/suggested worktree runs")

Every row below was reproduced first (a failing test, or a probe/filmstrip on the old build), fixed, and re-checked; images were looked at for anything visible. Suites on main now: desktop 3,536 · harness 1,803 · ui 429 · mac-computer-use 263 · gen-service 194 · gen-tools 52 · gen3d-engine 43 + 104 Python · canvas 384. Typechecks clean.

### A. Worktree runs (agents, each in its own git worktree, merged by me after its suites + images)
| Run (branch) | Scope | Result | Merged | Verified by | Left open (and what happened to it) |
|---|---|---|---|---|---|
| Mermaid lane (`worktree-agent-adc1dccca7ef8a3e7`) | Bobble's own diagram look, live build, card build-in | done | `729d0845` | diagram-build-look, chart-build-film, arrival-film, turn-cards/pending-card looks | class empty compartment → `7d15b07b`; class arrows side-on → `0bfbbbac`; line/area glide → `407386de` (all fixed by me) |
| Vision wave review (`worktree-agent-aa22dc2e86494f458`) | the 6 confirmed vision bugs + the 33 candidates in its area | 12 real, fixed | `ac453f51` | failing test first for each | — |
| Chat delete, run 1 (`worktree-agent-af6b22f6899fa940b`) | 10 review findings | 10/10 confirmed, fixed | `e7bf6741` | 25 new tests; wave-0923-look + chat-projects-probe on main; real pi: abort not acked in 6 s with a question open, 10 ms after "no answer" | 4 follow-ups → run 2 |
| Chat delete, run 2 | Stop waited for generations; talk_to_manager ignored Stop; silent failed delete; lingering Download wait; production nesting | 4/4 confirmed, fixed | `b846a019` | stop-generation-probe (schemas 68 ms, CLI 153 ms, job released), delete-refused-look, pi-level checks | 300 s bash clock would cancel long renders → `363613e3`; "1 image failed" after Stop → `389b4e0c` (both mine) |
| Computer use, run 1 (`worktree-agent-a26ea1a27f3a5ebd1`) | 9 review findings (2 high) | 9/9 confirmed, fixed | `8849f3c9` | 26 new tests, Swift compiled | 3 pre-existing → run 2 |
| Computer use, run 2 | Chrome page commands had no consent gate; a bare look could land on Bobble; one chat's turn end cleared another's overlay | 3/3 confirmed, fixed | `4aea7524` | 13 new tests, helper rebuilt (15:06) | named-app routing + wording → run 3 |
| Computer use, run 3 | a named app lost to the controlled one; header wording; `mac_type` description | 3/3 fixed | `08dd2d06` | 8 new tests | the description change needs a live prefill check (queued) |
| Renderer, run 1 (`worktree-agent-a78959c4c199e1470`) | 8 review findings | 8/8 (R3 partly fixed already) | `dcff54e4` | live-frames / loader-loop / audio-handover / studio-cards looks, re-run and looked at on main | thread bugs → run 2 |
| Renderer, run 2 | the 4 thread bugs | 3 fixed, 1 refuted (⌘Z keeps partial: not on today's code, real pi, both provider paths) | `140d6309` | turn-card-move-look (1 element, 0 regrow frames; was 3 and 133), reply-embed-look, unsend-real-pi-probe; widget-inline-look after the portal change | the model lost its folder after ⌘Z → suggested task `task_ec6092f8` → fixed by me `336771cc`, chip withdrawn |
| Side sessions (suggested runs from 09-24) | `claude/nice-hertz-e0f8aa`, `claude/elated-chatelet-abe541`, `claude/gallant-burnell-c0f392` | finished on branches | `1e85a6af`, `8f4182a2`, `c4864a80` | harness 1,796, inference 396, model-fit-ui-probe (hub looked at) | — |

### B. Harness fixes today
| Bug | Fix | Verified by |
|---|---|---|
| A CLI command escaped its tool's own tool_call rules | `1e85a6af` | harness suite |
| `uv run --with` launches died offline 10 min after resolving | `c4864a80` | inference suite, dead-proxy recipe |
| After ⌘Z or an edit past the turn that told the model its working folder, the model lost it for good | `336771cc` the branch's own notes decide what was told | fork-session 6/6, new case fails on the old rule |
| Stop waited for a running generation (gen tools ignored pi's abort); a killed CLI command orphaned its job | `b846a019` (2cdc2bd7, ca87aba9) — Stop cancels, as delete does | stop-generation-probe in the real app |
| talk_to_manager ignored Stop | `b846a019` (3bec4684) | pi acks in 3 ms, the app sees the hang-up 1 ms later |
| …which would have cancelled any render over bash's 300 s clock (a video took 521 s) | `363613e3` media/svg/3d commands get 30 min in CLI mode | index.test (media gets it, a build and `echo media` do not) |
| Computer use: 15 findings across three runs (Chrome took control from the chosen app; carried-over control ended other chats' driving; no consent gate on Chrome's page commands; looks landing on Bobble; …) | `8849f3c9`, `4aea7524`, `08dd2d06` | mac-computer-use 263 (47 new) |
| A heavy job that began on AC ran on into the battery (an agent saw 2%) | `4e88ea6f` with-lock pauses the job's process tree on battery, resumes at AC | _locks.test, live S→T→S |
| gen3d-engine Python tests failed 2/104 on macOS's Python 3.9 | `16e519e3` they run on the engine's uv 3.12 | 104/104 |
| Flaky under load: abandon-chats' module re-import hook (10 s) | `6b085cad` | full suite green under a model run |

**Prefill:** no always-on prompt text changed today. `mac_type`'s description changed (schemas mode with computer use on only, −7 characters; CLI mode lists just its unchanged first line) — the live prefill check is queued behind the OmniSVG reference. The re-sent folder note after a rewind is ~30 tokens, once.

### C. UI/UX fixes today
| Bug | Fix | Verified by (looked at) |
|---|---|---|
| "why such a pale blue for the notifications?" | `23d21af6` `--pd-status-*-solid` | tray-transfers-look, notif-redesign-probe |
| Diagrams: triangle arrowheads, wandering curves, shiny borders | `33752a35` open chevrons, elbows through labels, solid 1.5 px borders | diagram-page tests, inline-diagram-probe |
| Class/ER lines met their boxes aslant (every kit) | `0bfbbbac` | new "every line meets its boxes square": fails on the old page, passes 6 kits × 2 modes |
| A class with no methods kept a divider over nothing | `7d15b07b` | renders |
| Line/area charts redrew instead of gliding | `407386de` | chart-build-film CHART_TYPE=line filmstrip |
| A light app's report wore a black status bar; docs warned "Missing document fonts" | `420ea136` | office-render-probe (both directions) |
| A finished card remounted into the chain (bars regrew 133 frames) | `140d6309` | turn-card-move-look filmstrip |
| A picture presented and embedded showed twice | `140d6309` | reply-embed-look |
| A chat's generating card showed a studio's clip; the loader blanked on resize, ignored Reduce Motion, ran rAF forever; the sound card popped; a corp thought's clock started at 30m | `dcff54e4` | the four renderer looks |
| Delete: not instant/final in 10 ways; a refused delete said nothing | `e7bf6741`, `b846a019` | wave-0923-look, delete-refused-look ("Couldn't delete “trip plans for march”… permission denied") |
| After Stop the chain said "1 image failed" in red | `389b4e0c` orange "Stopped", "1 image stopped" | activity-mapping + chain tests (fail on the old code) — not in the installed build yet |
| The Ladle component browser (3 MB) shipped in the app | `68cf0219` | installed asar: 0 `.ladle`, 0 stories entries |

### D. Visuals status (the 09-24 request)
| Kind | State today |
|---|---|
| Diagrams | ✅ look, live build, elbows, square class/ER lines |
| Charts | 🟡 live growth for bars AND lines; no model-driven run yet |
| Interactive widgets | 🟡 built (`14a91cc6`), live in the chat, survive the card move; no model-driven run yet |
| Images: look back | 🟡 generate_image and edit_image hand the model a small look (`ee33de15`) |
| SVG (OmniSVG) | 🟡 measured, two causes fixed (below); characters still weak — the bf16 reference is running |
| Office (pptx/docx/xlsx) | 🟡 renderer fixed (fonts, theme sheets); no model-driven run |
| Website, UI screens, math/NN, animations, mixes, 3D for games, Ming 0.1 | ❌ not verified — the 16-task visual suite (one real turn per kind, screenshots, prefill per request) is next in the heavy queue |

**OmniSVG, measured today** (the authors' 19 prompts + our 4 + 4 caption rewrites, 3 samples each, the app's own Q8 pipeline):
| Finding | Number | Fix |
|---|---|---|
| Icons from their prompts | clean (heart, star, arrow, checkmark, thermometer, database, monitor, bookmark) | — |
| A sample loops on one zero-length command to the token limit | 25% of their prompts, 50% of ours/captions | `00b88aed` loop guard: cut at the loop, draw again (3 more tries) |
| llama-server's sampler chain ≠ theirs (min_p 0.05, temperature last, 64-token penalty window) | 25% → 17% looping with theirs | `b13ec0ec` |
| The icon/illustration rule was not theirs | their icon prompts sampled as illustrations | `dd9284bf` |
| Terse prompts ("a fox", "a coffee cup icon") | junk; the same as captions draw clean marks (kiln, cup) | the tool's prompt guidance → caption style (queued with a prefill check) |
| Characters/scenes | weak at 1,536; some recognisable at 2,048 (a bust silhouette, two avatars), 46% still loop | — the model's own limit (next row) |
| **The authors' own bf16 PyTorch pipeline, same 19 prompts** (their `generate` settings, run on this Mac, 17:00) | **loops 26% (ours 25%, with their sampler 17%); icons equal to ours; characters equally hit-and-miss** (it drew a clean avatar and the pink-✕ scene where ours missed, and missed the running figure and the silhouette where ours drew them) | **the conversion and our pipeline are at parity with theirs.** Their showcase characters are best-of-many picks. What is left is how the chat model uses it: caption-style prompts, and single icons/pictograms/marks + tracing (its strengths) over characters — the guidance change is next after the suite's baseline (with a prefill check) |

### E. The overall request, by request
| The user asked | State |
|---|---|
| "omnisvg should be really good … figure this out" | ✅ figured out: our Q8 pipeline is at parity with the authors' own bf16 pipeline (loops 25% vs 26%, icons equal, characters equally hit-and-miss); the loops are cut and redrawn now, the sampler is theirs; the remaining lever is caption-style prompts from the chat model (queued after the suite) |
| "why such a pale blue" | ✅ |
| "custom mermaid arrows and box styling … animate/build in real time" | ✅ |
| "arrows should not be triangles … elbow arrows … clean solid borders" | ✅ (and class/ER) |
| "status for everything else … I don't believe it's totally all finished" | ✅ recalled (the list below), kept current |
| "keep going on the list, bugs can go first, verify" | ✅ bugs: 39 review findings + 4 thread bugs (1 refuted) + 10 follow-ups the agents found + 17 of mine, all verified; the open ones are listed under Open bugs. Next: the visual list |
| "add to the harness + ui/ux report + visuals status + overall … a table documenting the bugfixes/suggested worktree runs" | ✅ this section |

## Morning 2026-09-25 (the user back)
| Item | State |
|---|---|
| "why such a pale blue for the notifications?" | **Done** `23d21af6`: progress bars + unread dots use a new per-theme `--pd-status-*-solid` (the hue at full strength, #0a84ff on Bobble dark) instead of `fg`, a text colour lifted toward white on dark. tray-transfers-look + notif-redesign-probe green, looked at. |
| "omnisvg should be really good … figure this out" | **Two causes found and fixed (evening), the reference still running.** (1) A quarter of all samples (25% of the authors' prompts, 50% of caption rewrites) looped: one command of no length repeated to the 1,536-id limit — fixed by a loop guard that cuts the sample where the loop begins and draws another (`00b88aed`), and by sampling with the authors' chain instead of llama-server's (`b13ec0ec`; 25% → 17%). (2) Terse prompts ("a fox") draw junk where a caption ("A dark gray kiln with an arched opening and a gold flame inside, simple flat logo mark") draws a clean mark: the icon/illustration rule was also not theirs (`dd9284bf`). Characters are still weak in our pipeline either way — the bf16 PyTorch reference (their exact code) and a 2,048-token run decide whether that is the Q8 conversion, the length, or the model. **Before:** The authors' own 18 prompts through OUR app pipeline (Q8, their instruction, their sampling): **icons are clean** (heart, star, arrow, checkmark, thermometer, database, monitor-with-bars, bookmark — p00–p10), **characters and scenes fail** (a lone background circle, a dot, nothing — p11–p17), mostly by running 1,536 tokens on one path (`stop=limit`). Upstream caps at 1,536 too (config.yaml; the demo's default), so the cap is not the gap. Found and fixed on the way: the app's icon/illustration rule was not theirs (`dd9284bf` — their own icon prompts were sampled as illustrations). Still to measure (queued, paced on battery, resumed 15:40 on AC): llama.cpp's sampler vs HF's (min_p 0.05 default, a 64-token repeat window vs the whole history, temperature last vs first — the `hflike` set) and their bf16 PyTorch reference on the same prompts. **Earlier:** The side-by-side waited for AC all morning (battery) and died with the session at ~11:40; re-queued behind AC + an idle machine. Everything below still stands. **Earlier:** Ruled out, measured: the GGUF conversion (embedding rows identical to OmniSVG's own checkpoint, cos 1.0000; the matrix is tied, as their config says), prompt tokenization (llama-server parses `<\|im_start\|>` as specials). Our "fox" fixture decodes to a red abstract shape; the authors' demos are clean flat icons and characters. Suspects: our prompts (terse/abstract, with text) vs their caption style, candidate choice (eos-first favours short drawings; 1,536-token cap vs their 4,096 table), sampler order. A side-by-side (our Q8 pipeline ×2 samplers vs their bf16 PyTorch pipeline, same prompts) is queued behind the AC-power gate. |
| "arrows should not be triangles, beveled tip/tail clean and curved path eg. elbow arrows … clean solid borders no shininess" | **Done, on main `33752a35` (built, not installed):** every arrowhead an open ">" stroked like its edge (round caps/joins, point on the border); flowchart + state-diagram edges re-drawn as elbows from dagre's own points — straight when boxes share room, a decision's branch from its corner, a loop round the side its label is on, labels riding on the route (matched by id), each route checked against boxes, placed labels and earlier edges; solid 1.5 px borders, flat fills. diagram-page tests 50/50 (7 new), inline-diagram-probe OK. **Not re-verified:** the hand-over glide (a game held the GPU at 10 fps during both runs). Class/ER keep Mermaid's routing (their UML marks are placed for it). |
| "custom mermaid arrows and box styling … animate/build in real time" | **Done, on main `729d0845`, installed:** Bobble's own diagram look over Mermaid's (chevron arrowheads, hairline rounded boxes, edge-label pills; six kits × light/dark × flowchart/sequence/state/class/ER, contrast guard green); the card builds live from the streaming `source` (parts matched across frames: new ones pop in, edges draw, moved ones glide; longest frame 16.5 ms) and hands over in place (0 px); charts ease to each new height; small SVGs draw in (<0.7 s); file and Sources cards rise in; nothing replays on a chat switch; reduced motion honoured. Plus `66c1c092`: the chain's wait row grows in / folds away, so a card beneath it glides when a tool answers (largest single-frame move 34 px → 3.2 px). Tests: ui 427, desktop 3,365, canvas 384; probes diagram-build-look, chart-build-film, arrival-film, turn-cards-look, pending-card-look, image-viewer, inline-diagram green on main. Not fixed (reported by the lane): a class with only fields or only methods keeps a thin empty compartment; step-routed class arrows enter side-on in two kits; line/area charts redraw rather than glide when a point is added. |

## Afternoon 2026-09-25 — the bug pass (each one reproduced, fixed, re-checked)
| Bug | Fix | Verified by |
|---|---|---|
| Side sessions' work sitting on branches | merged: `1e85a6af` (a CLI command held to its tool's own tool_call rules), `8f4182a2` (Download asks for the pinned file; hub quants; model-fit probe), `c4864a80` (uv launches offline-first) | harness 1,796, inference 396, gen3d-engine 43, gen-service 188, desktop 3,406; model-fit-ui-probe OK (looked at the hub) |
| Docs made by Bobble opened with "Missing document fonts: Cambria, Calibri" | `420ea136` docx_fonts.own_fonts in both docx builders | new test fails on the stock template, passes after; office-gen 184/184; the canvas status bar now "Opened report.docx" (looked at) |
| (found while looking) a light app's report wore a BLACK status bar after the theme had been dark | `420ea136` office-css-swap: an editor's theme sheets are swapped, not piled up | office-render-probe flips dark→light with the report open: FAIL rgb(21,21,23) before, PASS rgb(243,244,246) after, dark still dark |
| A class with fields but no methods kept a divider over a blank strip | `7d15b07b` divider removed, rows centred | renders looked at (two kits); electron/gen 364 |
| Ladle build (3 MB) in the app bundle | `68cf0219` excluded in electron-builder.yml | to confirm with the asar listing at the next packaging |
| Diagram hand-over glide (couldn't be judged under the game's load) | — | re-run idle: longest frame 9.3 ms, card's largest step 3.3 px, drawing moved 0 px |
| office-render-probe's 1/15 chip flicker | — | passed 15/15 three times today; intermittent, left open |
| The review of the 09-23 wave: 39 findings in four areas | merged, each reproduced by a failing test first: vision 12 `ac453f51` · chat delete 10 `e7bf6741` · computer use 9 `8849f3c9` · renderer 8 `dcff54e4` (one chat-jobs.ts conflict, both sides kept) | desktop 3,484 tests (292 files), mac-computer-use 242, pi-mac 37, both typechecks; wave-0923-look + chat-projects-probe (delete is instant and final), real pi: an abort with a question open is not acked in 6 s, acked 10 ms after the "no answer" the fix sends; live-frames, loader-loop, audio-handover, studio-cards looks OK (looked at) |
| Line and area charts redrew instead of gliding | `407386de` every named label keeps a point level with the last value while typed; line, area and dots ease | PendingChartCard 7/7; chart-build-film CHART_TYPE=line: one path shape throughout (filmstrip looked at). `d71dee0d`: the probe threw after its checks for a line (frames.json never written) |
| Class diagram UML marks and ER crow's feet met their boxes aslant (every kit) | `0bfbbbac` class and ER lines take the elbow pass: square out and in, the UML mark's gap kept, multiplicities carried | diagram-look's new "every line meets its boxes square": FAILS on the old page (4 aslant ends per kit), passes 6 kits × 2 modes × every sample; before/after looked at |
| gen3d-engine Python tests failed 2/104 on macOS's Python 3.9 | `16e519e3` they run on the engine's own uv 3.12 (+ numpy, scipy, Pillow); a file-level Skip no longer crashes the runner; CI gets setup-uv | 104/104 (was 102/104), same 11 worker-venv skips |
| The thread bugs (a card remounting into the chain, a picture twice, ⌘Z keeping a partial, an image-only rewind) | `140d6309`: a presented card moves as the same element (portal + slot, a 320 ms glide); a presented+embedded picture shows once; a picture sent alone rewinds out of pi's session. ⌘Z-keeps-partial REFUTED against the real pi (both provider paths) | turn-card-move-look (1 element, 0 regrow frames, was 3 and 133), reply-embed-look, unsend-real-pi-probe, widget-inline-look after the portal change (the widget keeps its state), turn-cards/pending-card looks; looked at |
| Follow-ups the fixes surfaced: Chrome's page commands had no consent gate; a bare look could land on Bobble; one chat's turn end cleared another's overlay; a named app lost to the controlled one | `4aea7524`, `08dd2d06` | mac-computer-use 263 (21 new), Swift helper rebuilt |
| …Stop waited for a running generation; talk_to_manager ignored Stop; a failed delete was silent; a stopped job's Download wait lingered | `b846a019` (Stop cancels, as delete does) + `363613e3` (a generation command gets a 30-min clock in CLI mode, so the new reach does not cancel a 521 s render) | stop-generation-probe (schemas 68 ms / CLI 153 ms, job released), delete-refused-look; harness 1,803 |
| After a ⌘Z or edit past the turn that told the model its folder, the model lost it | `336771cc` the branch's own notes decide what was told | fork-session 6/6 (new case fails on the old rule) |
| A heavy job that started on AC ran on into the battery (an agent saw 2%) | `4e88ea6f` with-lock pauses a running heavy job's whole process tree on battery (SIGSTOP), resumes at AC | _locks.test 26/26; live bash+sleep tree S → T → S |

## Everything NOT finished (2026-09-25 midday) — the user: "I don't believe it's totally all finished"
**The visual push (the user, 09-24 night) — per kind:**
| Kind | State |
|---|---|
| Website (images as backgrounds, scroll features, SVG, UI) | ❌ not worked on beyond the SVG unblock; not verified |
| UI (app-like screens) | ❌ not started |
| pptx / docx / xlsx | 🟡 renderer-from-spec fixed (fonts, citations, Sources slide/sheet, multi-sheet); the "Missing document fonts" warning fixed (`420ea136`); no model-driven run |
| Charts / dataviz | 🟡 VQ-02/03 fixes + live growth, lines and areas glide too (`407386de`); no model-driven run |
| Diagrams | ✅ tool, look, live build, today's elbow/arrow/border restyle; class and ER lines square too (`0bfbbbac`) |
| Math explanations, math animations, NN inner workings | ❌ not started |
| Animations (HyperFrames) | 🟡 title-card fix only |
| Interactive widgets inline + canvas | 🟡 built `14a91cc6`: a presented one-file page with something to use (canvas/svg/controls/script, ≤64 KB, not page-like) runs live in the chat, sized to its content, light and dark (widget-inline-look: gradient-descent fixture, a click, the fit). No model-driven run yet |
| SVG icons / artwork | 🟡 policy + render-back done, no model run since; OmniSVG quality open (above) |
| Images: observe + improve loop | 🟡 generate_image and edit_image both hand the model a small look (~384 px) at what they made (`ee33de15`); no loop work beyond that |
| 3D for games (generate, rig, retopo) | ❌ not touched in the push |
| Sources UI | ✅ chips, hover card, Sources card — but the 4B puts research into notes.md 3 of 4 times (unfixed) |
| Mixes (deck with diagrams + data + images + animation; site with images + SVG + UI) and improve-loops inside a big task | ❌ not started |
| Ming 0.1 (models + pptx skill) | ❌ not started (only the earlier engine spike, 18d42c0a) |
| One generation per kind "you're proud of", + the quick-email control | ❌ not done (the suite stopped at the time cap) |

**The 09-23 tracks:** Hindsight memory, bobble help, workflows — prototypes only · training/Unsloth parity — brief + parity study, 3 prototypes not built · Linux/Windows GPUs — uv installer only · Tailscale Devices — backend merged, no UI · studios as editors — prototypes + the image viewer's Edit bar · harness LoRA — plan only · the 10 design prototypes — waiting on the user's critique.

**Side sessions (finished, NOT merged to main):** `claude/nice-hertz-e0f8aa` (a CLI command held to its tool's own tool_call rules), `claude/elated-chatelet-abe541` (Download asks for the pinned file; the model-fit probe drives the hub; includes `claude/vigorous-ellis-7c0351`'s one-row-per-model quants), `claude/gallant-burnell-c0f392` (every `uv run --with` starts offline). The gen3d-on-Python-3.9 test task left no branch.

**Open bugs:** ~~the 39 review findings~~ (all merged, above) · the office chip flicker (1/15) · rapid-mlx never lands the paste prime (~4.5k tokens re-read) · ~~the thread bugs and their follow-ups~~ (merged, above) · img2img edits are subtle (the real instruction editor needs the 3D engine) · ~~empty class compartment; class arrows side-on; line/area redraw~~ (fixed) · the OmniSVG catalog repo (Lavanuke/OmniSVG1.1_4B-GGUF) does not exist on the Hub, so a fresh install cannot download it (needs a write token) · Ladle build excluded (`68cf0219`), to confirm in the next packaged bundle.

## Overnight 2026-09-24/25 — the visual-output push (the user: "start working on the visuals (high priority) the model can produce …")
Merged on main (`bacdca5f` … `2c794eae`), unit suites 8,234 pass (the 2 gen3d Python tests on system Python 3.9 still fail — a separate task is fixing that):

| Area | What landed | Verified by |
|---|---|---|
| Inside the thinking block | What a turn makes stays in its work (240px, clickable, no hover controls); only what the model PRESENTS comes out as the full card; chart/diagram tools present what they draw; the handover into the chain is one animated box | turn-cards-look, pending-card-look, image-viewer-probe |
| SVG | The OmniSVG-only fence is gone: the model writes icons, logos with a name, patterns and page glyphs; `present` renders an SVG back as a picture (it went back as source text); OmniSVG is for organic art and tracing | handwritten-svg tests; the 9B baseline that exposed it |
| Diagrams (VQ-10) | `diagram` / `diagram_edit` on bundled Mermaid, six design kits (VQ-04), inline card | inline-diagram-probe 17/17; 4B flow brief 19–23 s → 1 card (was: 420 s cap) |
| Sources | Citation chips (favicon + site, "+N"), hover card, Sources card with Show all, compact search rows in the chain | sources-look; a real 4B research run with a Nature chip |
| Office (XP-16, WF-06) | Bundled OFL fonts; `office.py render --spec` with citations, a Sources block/slide/sheet, multi-sheet workbooks | pytest 166; office-render-probe 14/15 (see open issues) |
| Paste / drop | Any files, folders and pictures natively (real paths; pixels saved once); your own pictures open in the viewer; the custom-instructions re-prefill fixed (5,050 → 133 tokens) | attach-anything-probe, image-viewer-probe |
| Evaluation | `visual-suite-probe.mjs`: one fresh chat per request across every kind + a quick-email control, screenshots, engine accounting; stops a capped turn | — |

Prefill after everything: CLI 3,419 of 3,537 cached, schemas 5,091 of 5,209, 118 computed each (unchanged).

**Not done:** the per-type live verification. The first suite run (9B) lost seven tasks to one stuck turn (fixed in the probe); the second (4B) was stopped at 08:14 on its first task to respect the time cap. Ming-Image-0.1-Design was not started (the agent was stopped before downloading). Inline HTML widgets (presented .html in the chat) are a small, clear next piece: `InlineWidget` already renders html and the harness runs scripts.

## 📌 PINNED HIGH PRIORITY — Visual quality (office, charts, HyperFrames) — the user, 2026-09-24
Order of work:
1. ✅ **Wave 1 landed on main, verified (2026-09-24 night, `d15ee83b` + `97e9ed82`)** — the eval harness judged main and the merged branch with the same ruler: "22M" drew as **3** and "$1.2M" errored → 22,000,000 and $1.2M/$2.4M; the HyperFrames title card printed the whole prompt → "Tidewell" + tagline; a deck's bars read a bare "GW" → 1,200 GW…; two chart calls overwrote one file → two files; overlaps 3→1, contrast fails 63→56, palette fails 5→3. Prefill: the opening prefix is byte-identical in both tool modes (CLI 3,377 of 3,495 tokens cached, 341→341 ms; schemas 5,087 of 5,205, 343→338 ms); a chart turn now takes one tool round trip (457 tokens computed) where main took two (388 + 976). Unit suites 7,461 pass.
   Was: **Land Wave 1 on main, verified** — VQ-00 eval harness, VQ-01 office renderer correctness (`push/vq-office-w1`), VQ-02 chart hardening, VQ-03 palette checks, VQ-11L HyperFrames title card (`push/vq-kit-w1`). Today they exist only in the installed candidate, unverified. Before/after renders from the eval harness for every sample prompt, and the owed prefill/TTFT check on VQ-02's prompt delta (+~0.8k chars per mode).
2. ✅ **VQ-08 anti-fabrication on main (`10f0cc9e`)** — replayed on the four captured 4B specs: invented source lines removed ("Data sourced from internal company metrics", a fake allrecipes URL); "2.5B+ daily consumers", an invented "Tea Lover's Perspective" quote, "Total 28" where the brief's years add to 68 and a mislabelled "83% YoY" flagged to the chat model; kickers that describe the slide dropped; brief parts no slide carries named. pytest 98/98. Tool results only — the prompt prefix is unchanged.
3. **Wave 2 — building now (two agents, one per lane):** VQ-04 design kit → VQ-10 `diagram` tool (kit lane); XP-16 bundled OFL fonts → WF-06 render-from-spec with citations, sources, multi-sheet (office lane). VQ-05 HTML → native emitters follows in the office lane (deliverables/research/PLAN.md §10).

## Then (2026-09-24): the user's batch — generating card, density, studios that keep their job, the task tray
On main (`f600b3c7` … `f56047f2`), not in the installed candidate yet. Unit suite 2810 passing at the studio-track merge.

| Request (the user) | Before | After | Proof | Commit |
|---|---|---|---|---|
| "drop the blue 'new chat'" | the lead row's icon was the rail's one accent (blue) | gone; New chat keeps its medium weight as the lead | `sidebar-look.mjs` | `f600b3c7` |
| "the dropdowns and … the sidebar's buttons are like 1.5x as tall as the ones I see in claude/chatgpt" | rows 32px, menu items 30px, controls 26/32/40, 14px text | Mac density: rows 28px, menu items 26px, controls 24/28/36, 13px sidebar + menu text on 18px lines, section breaks a step tighter; Settings › Interface sliders still scale it. Measured in the built-in browser: chatgpt.com rows are 36px at 16px, claude.ai ~32px at 14px — the gap was to the Mac's own density | `sidebar-look.mjs` + `design-audit-probe.mjs`, before/after | `f600b3c7` |
| Dropdowns' all-round shadow — a regression from this morning's elevation pass | `shadow.edge` cut to a 2px line: the lift the user asked for earlier was gone | a soft halo again (10px light, 12px dark) | design-audit menu shots | `f600b3c7` |
| Generating card: "a distinct black background card that makes it feel raised, not lowered, but without a border, just quick but noticeable falloff" | plateless: the loader floated on the chat (the 09-17/23 choice, now reversed) | black ground on dark with a faint glow in its middle, a raised white sheet on light; no border; a short halo into the chat; the loader feathers into the ground | `pending-card-look.mjs` (ground, border, falloff) | `de9ffd6a` |
| "that terminal logging style text below it needs to go" + a bordered n% pill that "never outright lie[s]" | a sweeping bar with no number over the engine's raw tqdm line | a bordered pill bottom-right: a slope at this run's measured speed; never goes backwards; never claims a step the engine hasn't reported (slows into a late one, travels to an early one); the decode is kept for the result, so it lands on 100 with the picture; a past run is used only for the first step. Workers that only PRINT their steps (the edit path) are read from their tqdm line, which is no longer shown | `progress-estimate` tests (8), `tqdm` tests (3), per-frame pill samples incl. a late step | `de9ffd6a`, `7c377390` |
| "significantly smaller than the images generated" | 271px waiting vs 482px finished (a 4:3 picture) | 482 = 482; the handover keeps the job's shape and its number; no one-frame 200px flash | `pending-card-look.mjs` (thread size parity, handover) | `de9ffd6a` |
| (found while testing) the loader after a light/dark switch | white blocks on the light card — an empty card | the loader's ink follows the theme live | `pending-card-look.mjs`, light + dark | `de9ffd6a` |
| "leaving a studio with a generation running and then going back doesn't keep it going, or maybe it does but the UI resets" | the job ran on; the room forgot it: an empty room with a live Generate over a busy GPU, a picture finished while away never listed, a failure never shown, the 3D clock back at 0 | the job, prompt, knobs, result and error survive leaving; 3D keeps its clock; the % pill carries on instead of counting from 0 | `studio-leave-return-probe.mjs` | `50883cbe`, `7c377390` |
| "a little notifications button … to the right of the collapse sidebar button, this only appears when you leave a running task … a quick little card" | — | a bell beside the collapse button while a chat turn or studio job you left is running or finished-unseen; its slot opens with it (no gap when empty); compact card, status said once, a row takes you there | `task-tray-look.mjs` | `50883cbe`, `f56047f2` |

**The two tracks — merged and installed (`496971b0`, `4b10d749`, `bfd43b10`; candidate `1ad52471`):**
| Request (the user) | Before | After | Proof |
|---|---|---|---|
| Intermediate generations "should be embedded in thinking blocks, not the generating card, that stays out" | four finished edits stacked full size below the generating card, then above the reply | each result files into the thinking chain under its own row; the generating card stays out, below the chain; when the turn ends the chain folds and only what the turn produced stays out (drafts a later edit used stay in) | `turn-cards-look.mjs` |
| "pressing enter on a chat should take you to the bottom" | the view stayed 7,200px up | re-pins and follows the reply; scrolling up mid-reply still lets go | `send-follow-probe.mjs` |
| ⌘Z within 3 s of sending, input empty, "should unsend+rewind the chat" | ⌘Z left the message sent and its reply running | the message leaves the thread, its turn is aborted, pi's session is forked at it, the text goes back in the box; a queued message just comes off the queue. Prefill after an unsend: 13 of 3,460 tokens computed, 213 ms (the fork now keeps its frozen prompt — it was re-reading 3,451) | `unsend-probe.mjs`, `unsend-prefill-probe.mjs` |
| "clicking on a card … does not expand/open it" | a click did nothing | the picture opens the viewer | `image-viewer-probe.mjs` |
| "copy and then attempting pasting into our own apps input bar doesn't work" | pictures vanished on ⌘V | a card's copy, a screenshot or an outside PNG attaches as a picture; the newest copy wins over a copied chip | `image-viewer-probe.mjs` (private clipboard — the system pasteboard is never written by a run now) |
| "images clicked on/fullscreened should have the new studio like ui … a centered bottom 'edit image' input bar" | the old centred overlay | tool rail on the left (Copy, Export, Show in Finder, Send to chat, Open in Image Studio), picture centred, "Edit image" bar with a Low/Medium/High Change picker, History after the first edit; a real edit ran twice on Qwen-Image 2.1 (82 s Medium, 147 s High) | `image-viewer-probe.mjs` (REAL=1 for the real edit) |
| (found by the tracks) the Image Studio's Edit never edited | `gen:generate` dropped the input image, strength and guidance | forwarded; an edit's waiting card says "Editing your image…" | `image-edit.test.ts`, `pending-phases.test.ts` |

**Now building:**
- "why not handle this natively so that any image(s)/files/folders… can be pasted into the input box" (the user) — attachments become real files: Finder files and folders (one or many) keep their paths, pasted pixels are saved once, PDFs/zips/folders stop being "skipped" and reach the model as paths; your own images open in the viewer. One agent.
- ✅ (installed, main `ed415a13`) The task tray lists downloads and model loads (the user: "headers for 'Downloads' 'Loading' … a sort of clean thin blue progressbar w/ % or ngb/rgb red X on the side below some white text that says the running operation"): each row is the operation in primary ink, a 3px blue bar (the hub bars' blue track), "1.3 / 5.7 GB" or a %, and a red X; a model download keeps its ETA and Pause. A load has no counter anywhere, so its bar walks at how long this model took to load here last time and never reaches 100 before it is ready; a first load or an engine compile sweeps. The separate download icon is retired. Probe `tray-transfers-look.mjs` (every button caught in main), light + dark, before/after.
- Not started (optional): ChatGPT's "gravity effect" on the generating card; the subtle glow is done.

## The big push (from 2026-09-23) — where each track stands
| Track | Status |
|---|---|
| 09-23 computer-use / vision list (13 items) | ✅ done — `c1f7d578` + follow-ups (installed) |
| Design prototypes (image editor, Devices, Workflows, Memory, Help) | ✅ 10 prototypes in `deliverables/gallery.html`, waiting on the user's critique |
| Visual quality (office, charts, HyperFrames) | 📌 pinned — see above |
| Training UI (Unsloth Studio parity) | 🟡 design brief + the 133-row parity study (`deliverables/training-ui/unsloth-parity.md`) done; the 3 prototypes not built |
| Tailscale Devices | 🟡 merged: DEV-0 safe Tailscale reads (`f299c754`), DEV-1 adapter (`e0f65c4b`), DEV-3 device store, pairing, tokens, trust policy (`5813e33c`); no UI yet |
| Linux / Windows GPUs | 🟡 XP-04 per-platform `uv` installer (in the candidate); the rest planned |
| Studios as editors (click-to-comment) | 🟡 prototypes done; the image viewer piece is being built now (Images track above) |
| Hindsight memory, bobble help, workflows | 🟡 prototypes only |
| Ming design models | 🟡 research spike merged (Ming-Image engine, `18d42c0a`) |
| Harness LoRA, cross-device training | ⚪ plan only (`deliverables/research/PLAN.md`) |

## Then (2026-09-24): the sidebar's hierarchy and the new-chat "Bobble" line
| Where | Before (measured) | After |
|---|---|---|
| Rail inks | every nav row, studio and chat title 14px/400 at 6.6:1; icons louder than labels | a row with an icon is a place → primary ink (15.1:1); chat titles stay 6.6:1; the current chat lifts with pill + primary |
| New chat | a row like any other, 48px from both neighbours | the lead action: medium weight, one row under Search (its blue icon was dropped later the same day, at the user's request — `f600b3c7`) |
| Search (compact, click to type) | 2.4:1 — fainter than the section labels, read as disabled | 6.6:1, glass in the icon ink; behaviour unchanged |
| Modalities | a 14px row over a 13px indented tree (read as a folder of chats) | the same section header as Workspace/Projects/Chats (still folds, still no icon); studios are the same rows as Workspace |
| New-chat lockup | the mark's tiles 40px beside 32px capitals (5px over the cap line, under the baseline) | tiles = capital height (1cap / 0.828), meeting cap line and baseline; gap tightened |

Commit `62a32658` (`23a2ac12` on the candidate), probe `apps/desktop/tests/e2e/sidebar-look.mjs` (per-row size/weight/contrast/gap + shots). Claude/Codex flavors: only the Modalities structure changes; their inks are untouched.
**Installed while the user's Bobble was open** (my miss: the running-check and the ship shared one command) — quit and reopen Bobble to load this build. `ship-local.sh` now quits a running Bobble first (`ea0ef232`).

## Then (2026-09-24): the History cards — "text not vertically centered inside dots and overlapping not well done dotted lines especially around the curves"
| Where | Before | After | Proof |
|---|---|---|---|
| Numbers in dots (History badges, queue dots, chips, canvas pins — both image-editor prototypes) | −0.9…+0.8px off, and different at every position: Chrome snaps a text baseline to a whole pixel but paints the circle where it falls | text trimmed to cap height + baseline, and each circle moved so the digit's baseline lands on a whole pixel: every kind within 0.25px (the measurement's step), identical at every position | 4× crops measured per kind, light + dark |
| Branch lines (both prototypes) | a dashed-border elbow drawn over the trunk (doubled dashes), a smudged rounded corner, a run that stopped short and above the dot; Direction B's spine restarted its dashes at every row and ran past the last branch | one SVG layer fitted to the laid-out rows: whole dashes per stretch, the trunk split around each fork so nothing is drawn twice, the last branch is the trunk turning (╰) | 8× fork crops |
| The app's 3D History card | one dashed line behind every dot, cut by a ring: a dash + stub in one gap, a lone dash in the next | one stretch per stage, two whole dashes and 3px of air at both dots | app markup + stylesheets at 4×; real studio card re-checked |

Commits: `2ea663a7` (app; `e3276740` on the candidate). The prototypes' fixes are in `deliverables/ui-design/_shared/` (`history-lines.js`, `number-dots.js`) + their own CSS/JS; both image-editor prototypes re-shot, gallery rebuilt.

## First (2026-09-24), since your review: "everything has the same softness" / the History card looks "flimsy"
| Where | Before | After | Proof |
|---|---|---|---|
| Every Bobble surface (theme tokens) | one diffuse blur per level (md `0 4px 14px` 9%) — a haze on all sides, no contact | contact + cast (+ ambient) stacks with negative spread; dark adds a lit top rim; `edge` 2px not a 14px glow | design-audit probe, 50 surfaces before/after |
| Overlays / menus / dialogs | 85% sheet × 0.78 translucency (≈66%) | 95% sheet × 0.92 — still frosted, no longer grey | chat menu + settings pairs |
| 3D studio floating panels (History, generate panel, tool groups, strip pill, action bar) | 70% near-white (#f9f9fb on #f5f5f7), 6% edge, History 18px corners | one overlay sheet, border-default edge, History on radius-lg (14px) | `elevation-look.mjs` (real model dropped in), light + dark |
| Four cards with hard-coded haze (install card 0 24px 60px 36%, image-stage picture, storage bar, chart tooltip) | own literal shadows — the tokens never reached them | popover / lg / lg / md tokens | install-card pair |
| Prototypes (gallery) | same soft cards + 12 proto rules edged with the divider colour | follow the live tokens; those 12 edges on border-default; **all 10 prototypes re-shot** (804 shots; the gallery shows the 437 at 1440 wide). Help (B) links the app's compiled CSS by content hash — re-pointed at the current build | `deliverables/gallery.html` |

Commits: `b493d344` (tokens + studio material), `bc44d674` (four hard-coded shadows; `fec48c2d` on the candidate), `9135cb54` (the studio probe `elevation-look.mjs`). Themes suite 27/27, token-hygiene + terminal-surface CSS tests pass.

## What is in the installed candidate (built by agents; NOT independently verified — the user tests)
Everything below plus the elevation, History-card and sidebar/lockup fixes above. main (today's computer-use/vision wave + the merged push units) plus these branches, merged cleanly:

| Unit | Kind | What it does | How to try it |
|---|---|---|---|
| W0-A pre-wire scaffold | internal | Registries and contracts for every coming feature (settings sections, routes, + menu entries, thread slots, storage rows, per-feature settings groups, 9 new package skeletons, a batch of new glyphs). **Nothing on screen should move.** Byte-identical prompt; 48/50 before/after shots identical (2 = render noise) | Use the app normally: any visual change or broken setting/sidebar/composer is a regression |
| XP-04 uv per platform | functional | The Python tool installer (uv) is now pinned and sha256-checked per OS and CPU (was: macOS arm64 tarball on every OS); Windows by OS architecture | Fresh install of a module that needs uv (Image/Audio/3D module download) still works |
| MAC-01 pi-mac vision | functional (helper) | The computer-use helper gains `--vision`: instance masks, the instance under a point, and OCR on image files | Computer use must still work as before (permissions kept) |
| SPK-02 Mage-Flow downloads | functional | The image-edit model downloads again: the withdrawn microsoft/* weights are rebuilt byte-for-byte from Comfy-Org + Qwen sources | 3D studio → Image editing, or `edit_image` in chat: the edit model downloads and runs |
| VQ-00/VQ-01 office renderers | output quality | The office renderers stop corrupting ordinary input (numbers like 22M/$38k, overlaps, blank headers, table widths) and say what they drew | Ask for a deck/doc with numbers and a table |
| VQ-02/03/11L charts + HyperFrames | output quality | Charts: each call writes its own file, `22M`/`3,100`/`$1.2M` parse, ticks carry units, size presets, sticky look; every look passes palette checks (no periwinkle); a HyperFrames title card shows the quoted words, not the prompt | Ask for charts with units; ask for a "Launch day" title animation |
| W0-B test infrastructure | dev only | Mock model server, mock web, fake Tailscale/Hindsight, one lock scheme, bench-run.sh | — |
| XP-01 probe | dev only | A probe for the guardian fix already on main | — |

Candidate-only fixes: the prompt snapshot now includes VQ-02's chart-tool wording (**+~0.8k chars per mode, ~200 tokens — a real TTFT/prefill check is still owed**); a stale fake-Tailscale test expectation.

## Design prototypes — `deliverables/gallery.html` (open it in a browser)
10 clickable prototypes, 2 directions each, 437 screens light/dark: **Image editor (click-to-comment)**, Devices, Workflows + Deep research, Memory, Bobble help. Plus the visual exemplars (deck, report, diagrams). No automated critique — the user critiques.
Training UI: the Bobble design brief is written (`deliverables/training-ui/bobble-design-brief.md`) and the Unsloth Studio parity study is done (133 rows, `deliverables/training-ui/unsloth-parity.md`); the 3 prototypes were not built before the pause. Resume: workflow `wf_de15cc75-557` (the script now stops before critique).

## Not in the candidate (on branches, WIP)
VQ-08 anti-fabrication (vq-office-w1 WIP), extra w0-b/wf-00b edits (WIP). Branch tips were recorded before the WIP commits.

## Known issues to fix next
- `deliverables/review/wave-0923-findings.md`: 6 confirmed bugs in the vision work (worst: calibration/clicked rapid-mlx rows silently switched to the vision lane) + 33 unverified candidates.
- ✅ **Image Studio's Edit never edited**: fixed 09-24 (`0d79eaf5`, gen:generate forwards inputImage/strength/guidance; a real Qwen-Image edit kept the input's layout, luminance r = 0.91).
- ✅ **3D studio**: the generating stage ran under the floating Generate card's Finish row (any job with the card open, not only view-only) — it now centres in the clear part between the card and the view controls, and the slim bar starts where the card ends (`ed415a13`, installed).
- A stale Ladle (component browser) build ships inside the app bundle, ~3 MB. Minor.
- **Research answers:** the 4B often writes its research into `notes.md` instead of answering in chat (3 of 4 real runs), so no chips; suspected trigger: the `notes.md` example path in the always-on prompt (capability-prompt.ts:340) — unmeasured. It also glues links onto words ("NeuroglancerCell") where the page was not one it read.
- ✅ (fixed `420ea136`) **Docs made by Bobble open with "Missing document fonts: Cambria, Calibri (substitutes shown)"** in the canvas status bar, although every run is set in Helvetica Neue / Georgia. The canvas font check (vendor/genoffice font-check.ts `collectDocFonts`) counts docDefaults and EVERY style's font, and python-docx's default template declares Calibri/Cambria in styles the report never uses. Fix either side (office-gen writes its own fonts into docDefaults + the heading styles, or the check counts only styles in use). Seen in the render-from-spec report screenshot; cause read from source, not yet confirmed by a fix.
- **office-render-probe**: 1 of 15 fails on main only — the composer's model chip takes a hover-like highlight for ~300 ms twice while the canvas opens office files (probably the parked pointer over a shifting layout; unconfirmed).
- The rapid-mlx engine (the 4B's default) never lands the attachment prime (llama.cpp-only endpoints): a paste is re-read on Enter (~4.5k tokens, 2.4 s). **Understood (read from rapid-mlx 0.14.1's source, 2026-09-25):** the 4B is a hybrid (recurrent) model, whose cache cannot be trimmed, so rapid-mlx reuses only snapshots it takes itself at the end of the last user message, closed. A prime of the draft can never be a prefix of the real turn (the pasted text sits inside the message the user is still typing), `/v1/completions` takes no snapshot at all, and its priming flag (`_rapid_mlx_transient_priming`) is server-internal. It can only land if a paste is sent as its own user message (the typed text in the next), which changes what every model sees — a design decision, and an A/B on AC.
- ✅ (fixed `16e519e3`) The gen3d-engine Python tests ran on the system `python3` (3.9.6, no `tomllib`, no tarfile `filter`) — they run on uv's 3.12 now, 104/104.
- From the thread track: a finished card moves into the chain (and remounts) when the next tool call starts; a picture the model also embeds in its reply shows twice (older); ⌘Z into a turn already producing output aborts it and keeps the partial reply; an image-only message cannot be rewound out of pi's session.
- From the images track: the edit re-renders toward the words (img2img), so a Medium lighting change is subtle; the true instruction editor (Mage-Flow-Edit) needs the Bobble 3D engine.

## Blocked on the user
- Testing + feedback on the candidate and the prototypes.
- CI runs need a push to the public GitHub repo (XP-03/04).
- Heavy downloads / GPU jobs (PLAN.md Q1) — none ran.
