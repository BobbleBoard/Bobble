# Roadmap — current

Ordered. Each stage assumes the one above it works.

---

## Where we are

The failures we started with were almost all **capabilities that existed but
could not be reached**: vision blocked by three stacked bugs, generation pointing
at a worker that was not there and a backend that could not run, a team the model
was never told it had *and* was simultaneously instructed not to use, DRY that
could not see the text that loops. Those are fixed and measured.

What changed underneath is that we can now SEE. The probes drive a real model,
forward the main process, log the exact advertised tool list per request, and
measure TTFT from the keypress. Most of the findings came from that
instrumentation rather than from reading code — and twice it caught a diagnosis
that was wrong.

**The one thing that has never happened: a corp run completing.** Not once. Every
attempt died to something else first (the DRY loop, the cached team prompt, the
prompt contradicting itself, the org-chart entry fee). All four are fixed and the
manager's submit gate, the tester commission and the vision-anchored
`DO NOT SUBMIT` line have still never executed.

---

## 1. CORP HARNESS ← we are here

The core of getting large work out of a tiny model, and the least proven thing we
have. Expect this to take a while and to surface several more bugs of the kind
above.

- Get a run to COMPLETE, end to end.
- Verify `present` live in the same run — it is new, unproven, and its whole value
  is the forcing function. If the model does not reach for it, it is inert. The
  manager's gate says "verify as the user"; `present` is the mechanism.
- Produce the complete corp document from a real run.
- Delegation is 3/5 with 0/6 over-delegation. Harness blockers are gone; the
  residual is the 4B under-estimating build size (measured directly: asked
  point-blank with no tools in play, big builds answer SOLO 4/6, small tasks
  answer SOLO 8/8). Revisit only if a structural lever appears.

### A `memory` command (the user, 2026-11-25)

The full plan: `docs/memory-command.md` (command, store, what rides by default, when the
model writes one, build steps, measures).

A small CLI the model uses itself:
- `memory write <name> --category <standing-instruction | guideline | lesson | preference | other>`, with the content;
- `memory search <query> [--category …]`;
- `memory read <name …>`.

It replaces most of what rides in the prompt by default today. That set is likely too
much, and some of it matters less than what a memory would hold.

The question the user raised is what stays in context by default. The proposal:
- **Always in context:** standing instructions and the user's preferences, short and
  capped (a few hundred tokens), plus the NAMES of everything else.
- **Fetched when needed:** guidelines and lessons, through `search` and `read`.

Small models fetch when the moment calls for it, not on a general instruction
(moment-of-action). So a name list in view is what makes `search` get used.

Store: one file per memory with frontmatter, keyword search over name and content,
no embeddings to start. A lesson is written when the user corrects the model, which
is the case that matters.

Measure: tokens per request and prefill before and after, and whether a planted
preference is followed in a headed run.

### Compaction, at the highest quality (the user, 2026-11-25)

What a long run does when it reaches the window, without the two costs it has today:
pi's summary is a foreign prompt on the one slot (a full prefill for the summary, another
for the next turn), and the provider's trim breaks the prefix near the start. Design:
fire at a high-water mark under the provider's trim line, compact in ONE step to a
low-water mark, and stay append-only until the next crossing. Stage 1 masks old tool
outputs (calls kept, placeholder says how to get the output back); stage 2, only when
masking cannot reach the mark, folds the middle into a checkpoint written by the chat's
own model as the cached prompt plus one appended instruction (a cache hit), asked only for
what is new and merged by rule, with the user's words and the files written copied by
code. The task message and system prompt never change. The end of the conversation is
kept verbatim: as much as fits under the low-water mark, up to 30% of the window (48K at
most), cut at the nearest turn end, with only the newest 4 pictures (older ones become a
one-line note); the user's rule, 2026-11-25. Plan, scaffold, tests and sources:
`packages/harness/src/compaction/README.md`; not wired.

Left: wire masks into pi's `context` event and the fold into `session_before_compact`
(re-pinning the task message pi drops); run the retention probes headed in the app on a
real long task; measure prefill (re-read vs cached tokens) before and after.

## 2. Lemonade — evaluate

AMD's open-source local inference server (Ryzen AI NPU + Radeon), OpenAI-compatible.

**Why it is worth looking at:** the fastest route to *shipping something that
works on hardware we cannot test ourselves*. We already talk to an
OpenAI-compatible endpoint through one indirection (`baseUrl` /
`BOBBLE_UTILITY_BASE_URL`), so pointing at Lemonade is a backend swap, not an
architecture change.

**Honest caveat: I have not used it and cannot verify its claims.** Treat the
evaluation as real work, not a formality. What to establish:
- Does it genuinely install and run unattended on a stock AMD machine?
- Is the OpenAI surface complete enough for us — streaming, tool calls with a
  grammar, `logit_bias`, DRY or equivalent sampling? (Our tool-calling depends on
  grammar-pinned function names; a server without that changes model behaviour.)
- Vision / mmproj equivalent?
- What it costs us to supervise: another runtime to install, update and monitor.

**Frame it as an alternative BACKEND behind the seam we already have.** If it does
not fit that shape, it is not worth the second supervisor.

## 3. Connectors / skills / scheduled tasks

The ideal, and the thing to design toward: **zero instructions for the user, one
click, and the target app is connected.** An extension injected into Blender that
turns on its MCP surface. The same for Unity. The same for whatever else.

Nobody should read a setup guide.

**A defaults extension (the user, 2026-11-25).** A CLI tool that lets the
model install models and engines and change the defaults of the other
extensions and tools. For example, "make Turbo the image default", "install the
3D module", or "use Kapitsa for the 27B", done in the chat and asking before
anything downloads. It is the same seam as Settings, not a second one: it writes
through the settings store and the module installs the cards already run, so
what the model changes is what the person sees in Settings. It follows the CLI
pattern of the other tools (`defaults --help`, `defaults set image.model …`,
`defaults install 3d`).

**Built (2026-10-22): Blender in one click.** The card's Connect Blender puts
Bobble's own bridge into each Blender version's `scripts/startup` (loaded on
every start, nothing to enable, localhost only); Disconnect removes it
(mac-connectors `blender-bridge.ts`). That is the mechanism for the rest: a
small piece of Bobble's own that the app loads by itself, put in place by one
click, never a step inside the app.

**Next, the creative apps on the Mac** (the 2026-10-22 audit: of 25 catalog
connectors, 11 need an account key and 2 need Docker or a GitHub token, so
they cannot be one click; the rest already are, one "Add to Bobble"):
- Unity — its official `unity` CLI (installed here, Unity 6000.4) can
  configure Unity's MCP server; today's card is a third-party per-project bridge.
- Godot 4.7 — **done 2026-10-22**: `godot new | scene | script | run | check |
  shot | api`, Godot's own binary run headless against the project folder
  (mac-connectors `godot.ts`); `shot` runs a background, off-screen Godot,
  since headless cannot draw.
- Photoshop — scriptable over AppleScript (`do javascript`) with no setup.
- DaVinci Resolve — scripting needs one preference (External scripting: Local).

**Drop-ins (the user, 2026-11-07):**
- **Connectors inside popular apps, one-click installs** wherever the app can
  load a piece of ours (the Blender pattern above), rather than a guide.
- **A full VM, side by side in the canvas** — a first-party connector, one-click
  download: computer use (and anything else) in a machine of its own, beside the
  chat, so the agent never drives the user's own desktop for it.

**Drop-ins (the user, 2026-11-28, "needs to be done soon"; recovered 11-30, it had
not reached this file):**
- **A real sandbox: a VM everything runs in BY DEFAULT.** Computer use, bash and the
  rest run in the VM; driving the user's own system is off by default. The point is
  UX: most of the app can be tried without granting a single permission. A Linux VM
  most likely, an optional download with a smooth setup: sliders for storage and
  memory, an OS dropdown (Windows / Linux), recommended values filled in, one
  Download button. The user asked how we suggest doing it: a design is owed.
  Relates to the 11-30 folder access ask ("Sandbox" by default, "Full Access" with
  a shield-! icon in the + menu, the same icon as bypass permissions).
- **Onboarding check and overhaul.**
- **Audits:** general use, app security, and test-driving subagents; the settings menu.
- **In-app browser:** let models browse with as few interruptions as possible
  (captchas the main one).
- **3D asset coder as a connector, like OmniSVG** (the user, 2026-11-02):
  `ccore/Qwen3.5-4B-GLB-3D-Coder` (Apache-2.0, a Qwen3.5 4B fine-tune, preview,
  checkpoint replaced 2026-11-02). It writes one standalone Three.js page per
  asset with a GLB export; fixed system prompt, temperature 0.8, top-k 40,
  top-p 0.95. Q8_0 4.48 GB (the 4B floor rules out its Q4), optional 676 MB
  projector for an image reference. Shape: its own idle server, the page run
  headless, the export saved as `.glb`, shown in the 3D viewer, one click into
  Godot or Blender through their connectors.
- **A visual design subagent: CCORE Web Coder 4B as a first draft** (the user,
  2026-11-26). Not working for now; an idea to come back to.
  `ccore/CCORE-Web-Coder-4B` (by ccore, Apache-2.0, Qwen3.5-4B-Base) turns one brief
  into one HTML page, deck or infographic. The idea: the chat model calls `design
  "<brief>"`, gets the draft, then inspects it, fixes it and tailors it. The same
  draft could also be a block for a site, or one frame of a motion graphic to animate.
  - **Built, on the local branch `ccore-design-subagent` (8955dc14, not merged).**
    A `kind:'model'` connector ("Visual design", crediting the author in the detail
    view). It runs the model outside the harness with its card prompt and sampling,
    one llama-server per job, with guards for runaway thinking and repetition loops,
    and hands back the file, a picture of it and its load errors.
  - **Why it does not hold yet.** Measured headed, with Inkling-2-Mini-Fast on top:
    - Inkling called `design` first every time and looked at what came back.
    - Only 1 draft in 3 was a usable base. That one, Inkling fixed: arrows,
      the brief's real prices, the hero.
    - One draft did not compile (a JSX syntax error, blank page).
    - One deck was cut off at the time cap: 46 tok/s at Q8 on the Mac, and a deck is
      25–35K tokens.
    - The broken two were thrown away and rewritten, so the draft cost 6–9 minutes
      for nothing.
    - As the chat model itself, CCORE does not fit the harness. It answers with the
      page as text, cannot close a `write` call, and loops.
  - **Earlier evaluation (2026-11-25, `deliverables/ccore-web-coder-2026-11-25`):**
    - Landings were strong and working: 3 sensors gave $213.30 with the discount.
    - 3 of 3 decks were blank as delivered, each from a one-line visibility bug.
    - The dashboard looked good but mostly did not work.
    - Infographics and editorial pages slipped on totals and layout.
  - **To make it hold:**
    - A compile check (Babel) with one automatic redraft.
    - The `.slide.active` / nested-`.slide` repair the decks need.
    - A faster decode. The off-the-shelf z-lab DFlash drafter gave 1.6× on CUDA; the
      tuning is parked. Or the box's GPU when it is free: a page in about 2 minutes
      there.
    - The motion-graphics and infographic demos are still to run.
  - **Possible: tune this model, or a similar small coder, as the design subagent**
    (the user, 2026-11-29). Train it on drafts that compile and decks that show, at a
    length that fits the time cap, rather than patching its output afterwards.
  - The Q8 model file was deleted 2026-11-29. Picking the branch back up means
    downloading it again (4.48 GB).

**Replayable demos that show real work** (the user, 2026-10-22: "the
connectors page needs more real examples with actual work to show for it
(that is representative of what it can actually do, in a good case scenario)
on the repayable demos"). Today each connector page plays one ask and a
"Used <connector>" row ending in Done, with nothing made. Each should end on
the work itself, from a real good-case run: the Blender scene rendered, the
calendar week it read, the file it wrote, the page it found. Recorded once
from real runs (the result kept as an asset), replayed on the page, and true
to what the connector does at its best — not a mock-up of something it can't.

**Open, found while shipping (2026-10-22):** quitting the installed Bobble
with a model loaded took 83 s (the built app with no model quits in 0.1 s),
and `tell application id "app.bobble.desktop" to quit` answers "Application
isn't running", so ship-local's polite quit never lands and its 30 s SIGTERM
wait gives up. Needs a model run to reproduce.

## 4. Access from anywhere / universal hotkey

Quick chat and screenshot from any app, configurable keybind. (Already sketched in
`roadmap.md` item 4.)

---

**At this point the core vision of the project's initial prompt is fulfilled.**
Everything below is expansion.

---

## 5. Clustering + other platforms

- Ubuntu and Windows native.
- Multiple machines over Tailscale, work scheduled across them.

Scoped already: the core is portable; the blockers are three mechanical things
(Linux llama.cpp binary in the manifest, `hardware.ts` returning RAM 0 on
non-Darwin, no linux/win electron-builder target). The expensive part is that
`pi-mac`, the connectors and computer-use are new implementations per platform
rather than ports. Two seams are already indirected and would carry most of the
clustering: `ComfyClient.resolveOrigin()` and the inference `baseUrl`.

**How long a Linux (Ubuntu) port is — sized 2026-10-25.** Measured over the
tree: about 25k of ~260k lines of TypeScript and Swift are Mac-only — the
`pi-mac` helper (9.5k Swift + 1.2k TS), computer use (4.8k), the Apple
connectors (6k), the MLX and Apple Foundation Models providers (2k) — plus
~40 files that call `pi-mac`, `osascript`, `/Applications/` or a `darwin`
check. Three stages, each usable on its own:
1. **Chat, corp harness, Blender, Godot, browser — about a week.** The three
   blockers above, plus: the guardian's memory signal from `/proc/pressure`
   (PSI) instead of `vm_stat`/`memory_pressure`; `xdg-open` for `open`; XDG
   paths; Electron's safeStorage on libsecret; Blender/Godot found on Linux
   paths; the HyperFrames seal on `bwrap --unshare-net` instead of
   `sandbox-exec`. llama.cpp on CUDA/Vulkan is already the engine there.
2. **Generation on CUDA — about a week.** ComfyUI is cross-platform and
   faster on CUDA than MPS; the MLX-only pieces (mflux image, the MLX TRELLIS
   sidecar, MLX dictation) get their CUDA paths (ComfyUI Qwen-Image, native
   TRELLIS.2, NeMo/ONNX Parakeet). Low power's fan steering has no Linux
   equivalent and turns off.
3. **Computer use — three to four weeks, X11 first.** A new implementation of
   what `pi-mac` does (screenshots, AT-SPI accessibility tree, synthetic
   input, per-window targeting). Wayland is harder: input and capture go
   through portals and libei, with a permission prompt per session. The Apple
   connectors have no Linux counterpart; Google's and the browser cover most.
So roughly two weeks to a Linux build that does everything but drive the
desktop, five to six with computer use. Windows is the same shape with UI
Automation in place of AT-SPI. A Linux box is also the 3090 Ti, so stage 1 is
what lets that machine serve models to the Mac (clustering) and run Bobble's
own harness for training data.

**Started 2026-11-18: models another computer serves** (17c4a078, 7a3ef0a4,
installed). `~/.bobble/remote-models.json` lists a box's OpenAI-compatible
server; the model appears under "On other computers" in More models, and
picking it launches nothing on the Mac. Running on the box now: Spark,
Inkling-2-Mini, and next Qwen3.8 Flash-Next on Strata.

**Next (the user, 2026-11-18): choose where things run and download.** A
machine bar at the bottom left of the sidebar — "Run on: this Mac · the Linux
box · …" — sets where models download and where the chat's model runs. The
remote-models file is a stopgap; the devices store and pairing (DEV-3) are the
real source of machines.

**And (same day): model and engine selection cleaned up.** By default no engine
is shown anywhere. Onboarding asks one question, "power user or not?". Even then,
Settings → Advanced holds "Show advanced settings in chat", which brings back
the GPU icon and the engine choices in the chat.

### Computer use: what is left, and what carries to Windows and Linux (2026-11-26)

**Built and measured on the Mac** (5866d9b5, bcccce53, 5e2f28e0; README in
`packages/desktop-helper`):
- **Born out of sight.** An app Bobble opens is bound to the agent display's
  Space while it starts (the window server's app → Space binding, the Dock's
  "Assign To"). Its windows are *created* there: Blender, Godot, TextEdit and
  Calculator spent 0 ms on the person's screen, sampled about every 1 ms.
- **Focus can't be refused on macOS, so the person's input is guarded.**
  - A watcher in the helper (a 5 ms front poll plus a session event tap) hands a
    steal back in about 30 ms, and keys typed in that gap go to the person's app.
  - Godot, before: it held the front 300+ ms and 26 of 163 keys leaked.
    After: 7–8 ms and every key arrived (163/163 and 161/161 in the installed app).
- **Observe.** The person's own ⌘-Tab, Dock click or Return after a launcher
  counts as choosing the app. Its windows come to the menu-bar screen and stay;
  nothing hands them back.
- **Loose names.** "Godot Engine" opens Godot, and two words of a name are
  enough. One word of a longer name is only offered back, since "Visual" opened
  VS Code Insiders in a test. A name that matches nothing answers in words.

**One real model run (Qwen3.5 4B Q8, headed, vision on, installed Bobble).**
Prompt: TextEdit, then Godot. Result: 23 calls in 86 s, task not done. The
four findings:
1. The model wrote `note.txt` instead of using TextEdit, although "Use
   TextEdit" is one of the forms the `mac` help advertises.
2. It went to the `godot` command first (headless) and then asked `mac` for
   "Godot Engine". That launch failed with `open`'s raw error; fixed in
   5e2f28e0, not yet re-run with the model.
3. `mac snapshot` with no app took control of the person's front app (a
   remote-desktop window). It is read-only, but it is the person's app.
4. Fast commands (`which godot`, `ps aux | grep …`) were moved to the
   background as if they would never return. That is the bash runner, not
   computer use.

**The same prompt again on the shipped fix (5e2f28e0).** 27 calls; the task
was half done:
- **What worked.** `open -a TextEdit` and `open -a Godot` were both turned into
  hidden launches. `mac snapshot Godot` read "Godot Engine - Project Manager",
  and Godot's one steal lasted 17 ms.
- **What still failed.** The model again wrote a file instead of typing into
  TextEdit. With no picture (Screen Recording off), it then described Godot's
  *editor* from memory instead of reading the snapshot text it had.
- **New: windows land on the person's screen when Bobble quits.** The agent
  display goes away and macOS moves every window on it to the main screen.
  Godot and TextEdit sat on the person's screen for 122 s after the probe's
  Bobble quit. Decide: close what Bobble opened, hide it, or ask.
- **To check:** System Settings came to the front once during the run, cause
  unknown (a grant prompt, or the person).

**Left on the Mac:**
- **By hand:** a real Dock click, a real ⌘-Tab and a Spotlight launch. Every
  check so far simulated them.
- **The model side.** "Use TextEdit to write …" still became a file twice out
  of two runs. Put the pressure at the moment of action: `write` could answer
  "the user named TextEdit: type it there with `mac type`". With no picture,
  the snapshot's text needs to be the obvious thing to answer from.
- **Apps Bobble opened, when Bobble quits** (see the second run above).
- **A matrix across app types**, each pass or fail with a picture:
  - apps: an Electron app, Chrome, a game, Finder, System Settings, Office;
  - acts: click, type, scroll, drag, menu command, a chord.
- **Clicks in the gap.** Keys typed during the ~30 ms steal are rerouted;
  clicks are not. They land on the person's own windows (the agent app has
  none on their screen), but this is not measured.
- **The same main-screen trap elsewhere.** `NSScreen.main` is the agent display
  while the controlled app is key there. Five other uses (Accessibility.swift,
  Capture.swift, Screenshot.swift, Overlay.swift) need checking.
- **Apps already open on the person's screen** can't be moved off it. Options:
  Accessibility-only acts, or a relaunch on the agent display with the
  person's yes.
- **Screen Recording is off on this Mac**, so the model got no pictures in the
  run. That is a grant, not a bug, but onboarding should make it one click.
- **A helper killed with SIGKILL during a launch** leaves the Dock's binding
  table changed until the next helper start restores it. The next start does
  restore it, but nothing has measured an app the person opens in between.

**Scaffolding for Windows and Linux: each Mac idea, as far as it holds.**

| Mac idea | Windows | Linux |
|---|---|---|
| Born out of sight (Space binding) | A second desktop (`CreateDesktopW`, `STARTUPINFO.lpDesktop`) with its own input queue. Measure capture with `PrintWindow`, since DWM does not compose it. Lighter fallback: `SW_SHOWNOACTIVATE` + `SetWindowPos(HWND_BOTTOM)` | Its own display (`Xvfb :87`); on Wayland, a headless compositor (`weston --backend=headless`, `cage`) with XWayland. Total by construction |
| Focus guard (hand back + reroute keys) | `LockSetForegroundWindow(LSFW_LOCK)` refuses steals at the source. Keep the watcher as the backstop: `SetWinEventHook(EVENT_SYSTEM_FOREGROUND)`, then `SetForegroundWindow` back, and a `WH_KEYBOARD_LL` hook that re-posts keys to the person's window | Not needed: an app on its own display cannot take the person's focus. Keep the watcher only for apps on the person's display |
| Observe (the person's own switch) | An Alt-Tab, taskbar click (`Shell_TrayWnd`) or Start launch just before the foreground change counts as choosing. Windows can't move between desktops, so show it in the canvas monitor, or relaunch it on the person's desktop | Same rule for their own switch. Bring it over with `xpra` attach/detach, or show the agent display in the canvas monitor |
| Input to a background app | UI Automation patterns first; `PostMessageW` to the HWND, no `SendInput`. Raw Input apps need the second desktop or a refusal in words | AT-SPI actions first; XTest on the agent display |
| Pictures of covered windows | Windows.Graphics.Capture; `PrintWindow(PW_RENDERFULLCONTENT)` | `GetImage` / MIT-SHM on the agent display |
| Loose app names | Start-menu `.lnk` names and the App Paths registry, same whole-word rule | `.desktop` `Name=` / `GenericName=`, same rule |
| Honest results (`focusWatch` summary in `frontmost`) | Same keys | Same keys |
| The measuring tools | Flash detector (`EnumWindows` on the person's desktop, ~1 ms). Focus logger (`GetForegroundWindow`). A typist gated to its own test app. A Grabby test app that forces itself forward (`AllowSetForegroundWindow` tricks) | The same over `_NET_ACTIVE_WINDOW`, with a test client that calls `XSetInputFocus` |

Order: Windows first (the second desktop is the one unmeasured bet), then X11,
then Wayland. The rest of each per-OS list is in the README.

## 6. Autonomous fine-tuning / specialising models

**Strictly after 5.** It needs the other hardware and the machine-to-machine
connection to be real first — fine-tuning on one Mac is a much smaller idea than
fine-tuning across connected machines.

### A model, and a drafter, tuned to the harness (the user, 2026-10-19)

The user: get the **training process** right before worrying about the model —
it should run on any model. Nanbeige 4.2 3B is the likely first, since we like
it. Tune a **DFlash drafter** for the harness too: a drafter trained on our own
traffic should accept far more tokens than a general one.

The process, in order:
1. **Data from our own runs.** Every chat and benchmark run already leaves a
   session file and, with `PI_DIAG_PROMPTS`, the exact request bodies. Collect
   them as `(rendered prompt, model output)` pairs, through the model's own
   chat template, so the training text is byte-identical to what it sees.
2. **Keep only what went well, judged by the run, not by eye.** A tool call
   whose result was not an error. A step the harness did not have to block or
   nudge (`harness/loop` entries mark the bad ones). A task that finished.
   Then repair the near-misses: the call the harness had to correct, rewritten
   the way it should have been made. That teaches the habits the notes keep
   correcting (the nested folder, `&` servers, raw curl).
3. **A fixed benchmark that decides.** The `corp-benchmarks.md` prompts plus
   the probes that replay real failures (`wordle-clone-probe.mjs`, the
   deep-task probes): pass rate, steps and wall time against the untuned model
   on the same Mac. A tune ships only if it wins there.
4. **LoRA first, on the Mac** (MLX `mlx_lm.lora`, or Unsloth where a GPU is
   available), merged and quantised to the GGUF and MLX formats the engine
   menu already serves. Any model in the catalog can go through the same steps.
5. **The drafter, trained on the target's own outputs** from step 1 (DFlash /
   DSpark style: the drafter learns to predict the TUNED target's next tokens
   in our prompts). Measured as acceptance rate and tokens/s through
   llama.cpp and dflash-mlx. Our prompts are mostly a long, fixed tool preamble
   and tool-call JSON, which a specialised drafter should predict very well.

6. **Each person's drafter, tuned on their own chats** (the user, 2026-11-25):
   "tune per model on user's own chats the whatever drafter is being used commonly
   so that it's ideal for them and they get faster speeds and better acceptance
   tailored to what they use the stuff for most." On the Mac, in the background
   and only on idle (the memory guard's rules), for the drafter of the model they
   use most: their own session files, rendered through the target's template, are
   the training text, and nothing leaves the Mac. A tune replaces the shipped
   drafter only when it beats it on their recent chats (acceptance rate and
   tokens/s, measured as in step 5), and can be reset. Same seam as step 5, per
   person rather than per harness.

Steps 1–3 need no new hardware and are worth doing before stage 5; the
"strictly after 5" line above applies to training across connected machines.

**What the tuned model should be** (the user, 2026-10-20): efficient and fast,
direct and to the point; keeps the user updated as it works; reads ambiguity
well (when to assume and say so, when to ask); uses the connectors (Blender,
computer use, browser, office) across tasks from quick to large and complex;
and careful before anything destructive, the way a good assistant hesitates
before deleting.

**Where the data comes from.** Online RL inside the real harness is not
viable on one 24 GB GPU. Memory is not the limit: a 4B LoRA fits. Rollouts
are: a real task takes minutes, a group of eight per prompt makes one step an
hour. So, in order:
1. **A local teacher in the real harness, with a richer prompt than the
   student gets.** Qwen3.8 27B (or the strongest model the 3090 Ti box runs)
   drives Bobble headlessly over the task bank, given an extra behaviour brief
   (progress lines, caution rules, how to treat ambiguity). The student is
   trained WITHOUT that brief, and with a much shorter harness prompt, so the
   behaviour and most of the 1.8–9.4k-token preamble move into the weights:
   faster turn 1 and more room in the window. Teachers are local, like
   everything else.
2. **Keep only what verifiably worked** (rejection sampling / expert
   iteration): a check per task (the file exists and runs, the server answers,
   the Blender scene holds the object, the computer-use end state is right),
   and prefer the shortest successful run. Repeat with the tuned student as
   its own generator.
3. **Pairs from the harness's own corrections** for DPO/KTO: every step the
   harness blocked or nudged (nested folder, `&` server, raw curl, unread
   overwrite, rm outside the folder) against the corrected step.
4. **Short-episode RL where it is viable**: single decisions with rule-checked
   rewards, seconds per rollout, GRPO with LoRA on the 3090 Ti. Confirm or act
   before a destructive step; ask or proceed on an ambiguous request; the right
   path; the tool-call format; brevity.
5. **The user's own sessions, opt-in and local**: a correction right after a
   turn ("it hung", "use a real dictionary") marks that turn as a negative.

Destructive scenarios and computer-use runs only in a throwaway home or a
macOS VM, never on real files. Measured on the fixed benchmark: success, wall
time, tokens per task, and harness interventions per task (the habits).

**Drafters to try first.** DLite (arXiv 2610.23787, MIT): a history-free
drafter for agentic workloads. It reuses the target's hidden states and keeps
no draft KV. Reported acceptance on SWE-Bench (Qwen3-4B) is 3.15 against
DSpark's 1.89. A Qwen3.5-4B checkpoint is out, but the release is inference
code for CUDA only; its training framework (LiteSpec) is not public yet.
Needs a port to llama.cpp or MLX before Bobble can use it.

### The gym and the first tuned model (the user, 2026-11-15/16; built 11-16/17)

Pulled forward by the user: "really push fine tuning a model for this harness".
Bake the system prompt, the guidelines and the tool formats into the weights; be
straightforward, no replanning; get the data "aside from running a larger model";
Unsloth on the 3090 Ti box. Built as `tools/harness-train` (its README is the manual).

**The method: context distillation from the same model.** The teacher is
Spark-X2.6 4B itself with a cheat sheet after its prompt (behaviour rules, every
command's reference, the task's hint). The student is trained on the same runs
re-rendered with the short runtime prompt (`BOBBLE_PROMPT=compact`: the date, the
folder, which commands exist) and no cheat sheet. Only runs that pass the task's
rule check, the fewest calls preferred, `--help` calls stripped. The runs come
from the real app, hidden, five at once, against llama-server on the box.

**Held-out result** (Spark-X2.6 4B Q8_0; 23 tasks never trained on × 2 runs):

| Condition | Pass | Calls | Seconds | First prompt (tokens) | Prefilled per task |
|---|---|---|---|---|---|
| Untuned, full prompt | 44/46 (96%) | 3.67 | 36 | 3,772 | 5,177 |
| Untuned, short prompt | 33/46 (72%) | 2.22 | 44 | 899 | 2,050 |
| Pilot 1, short prompt (163 samples, r=32) | 32/46 (70%) | 2.96 | 27 | 923 | 2,420 |
| **Pilot 2, short prompt** (336 samples, r=64, 3 epochs, 18 min) | **45/46 (98%)** | **2.09** | **24** | **923** | **1,721** |

The short prompt alone costs the untuned model the office habit (files made,
0/8 presented). Pilot 1 learnt the brevity but not the habits: 19 of its 25 office
samples were full of `--help`. Pilot 2 stripped those, weighted office ×2 and
trained harder: office 8/8, and every family at or above the untuned model on the
full prompt except maths pages (1/2).

**Outside the bank** (`tasks/outside.jsonl`: 31 tasks from families it never
trained on, two runs each, checked by rule):

| Condition | Pass | Calls | Seconds |
|---|---|---|---|
| Untuned, full prompt | 53/62 (85%) | 1.81 | 43 |
| Untuned, short prompt | 49/62 (79%) | 1.85 | 36 |
| **Pilot 2, short prompt** | **61/62 (98%)** | **0.65** | **17** |

Knowledge (16/16) and reasoning (12/12) are equal in all three, so these simple
items show no forgetting. The gains are on ambiguous requests (it asks: 5/6 against
2/6) and on drawings and pages (8/8 against 5/8). By eye the drawings and pages are
comparable: one each way (`deliverables/harness-train/outside-look.png`).

**What this does not show yet.** Long multi-step work (the deep-task bake-off, the
corp benchmarks), computer use, browser, Blender and Godot are unmeasured, and the
tune also writes the office documents (the writer lane runs on the chat model).
That measurement, headed in the app, is the gate before a tuned model ships.

**Next, in order.**
1. Measure long work: the deep-task bake-off and the corp benchmarks, untuned on
   the full prompt against tuned on the short one, headed in the app.
2. Widen the bank where the product lives: computer use, the browser, Blender and
   Godot, longer multi-step work, ambiguity (ask or assume and say so), and caution
   before anything destructive. Add general replay so the tune cannot narrow the model.
3. Most of the short prompt's 923 tokens are the four tools' schemas; a slimmer
   schema for the tuned model is the next prefill win.
4. The gym under a separate macOS user or a VM before the bank grows: one tuned
   run listed the real home read-only.
5. Vision: the SparkVL encoder on the box (from the user's RealTimeLLM project) reads
   simple renders and photos but not slide text or chart values, and echoes chat
   screenshots; general image-question and OCR data first.

**On domain experts merged into an MoE, or LoRAs swapped by a router** (the user's
question, 2026-11-15). Branch-train-mix and sparse upcycling exist, but their
experts end up token-level, not domain-level, and an MoE of 4B experts does not fit
24 GB. Swapping LoRAs per request breaks the cached prefix (a re-prefill on each
switch). Specialists fit best as subagent or critic roles with fresh contexts. A
generalist first, then merge tests.

### Reconstruction trajectories (the user, 2026-11-22; started)

From a dataset's request and its finished output files, Flash-Next in the Bobble harness makes
the request again from scratch: greybox, improve one element at a time while rendering and
measuring, then verify until the files are byte-for-byte the finished ones. It plays a model
that has never seen the project; its asides and every command that touches the sandboxed copy
are cut from the example. Any dataset of outputs (sites, apps, decks, documents, motion) becomes
end-to-end harness SFT data. Built: `tools/harness-train/brief-reconstruct.md`, `reconstruct.mjs`,
the probe's reconstruct mode, the reconstruction guard. First target: HyperFrames' NYT Graph.

### Deterministic design checks (the user, 2026-11-22; to figure out later)

An evaluation tool or set that locates and points out, deterministically, things like
overlapping elements across many kinds of projects (pages, decks, SVG, motion frames), and the
tells of generic or low-quality, LLM-looking work. Powerful, cheap checks that steer toward good
art and design direction, usable by the harness at the moment of action and by evals.

### Data and RL for the behaviour we want (the user, 2026-11-07)

Ideas to turn into data and rewards, each checkable rather than judged by feel:
- **Persistence** — keeps going on a long task to the end, no stopping for "context".
- **A few tool calls, then a word to the user**, then a few more: talking out loud
  as it goes, never ten minutes of silent thinking and acting before one answer.
- **Delegation where a tool or subagent exists** for the job, instead of doing it
  by hand in bash.
- **Efficiency and directness** — the fewest calls that do the job.
- **Visual design principles and true verification** — a reasonable "this looks
  good" from looking at the result, and noticing flaws big and small, not a
  pass because a file exists.
- **Deep research and data analysis** as their own skills, with sources and numbers.
- **No templates in the training data.** Core building blocks for commonplace
  things are fine; whole outputs assembled from blocks (motion's registry blocks
  today) teach a model that everything looks like a template. Once we LoRA a model
  to our harness, it should write the thing, with small helpers only where they
  save repeated work.

### Vision for Spark-X2.6 (the user, 2026-10-25)

The user: "an extreme problem is a lack of vision. it is an absolute must
practically to get this working with vision, I would suggest the 400m moonshot
ViT and then we train with a lot of data from successful harness runs that use
various connectors and tasks and have vision be interleaved very naturally
within those". They want to jump-start fine-tuning soon, with Spark.

**What Spark is.** Read from the GGUF: architecture `spark2_5`, 36 layers,
2560 wide, GQA 16/4, sliding window 512 on three layers of four, 1M context,
its own 131k tokenizer, base `XHToken/Spark-X2.5-4B-Base`, Apache-2.0. Text
only: no vision tower, no projector. So vision is a graft, LLaVA-style: an
encoder, a small projector into Spark's 2560-wide embedding space, and
training.

**Why MoonViT-SO-400M is a good encoder for us.** It is Kimi-VL's encoder,
released on its own (`moonshotai/MoonViT-SO-400M`, ~417M parameters,
continued from SigLIP-SO-400M, 1152-wide, 14 px patches) and it reads images
at their NATIVE resolution and aspect ratio. Screenshots, slides and renders
are most of what this harness looks at, and those are wide and full of small
text; a fixed 384² square crushes them. llama.cpp's multimodal library
already runs it (Kimi-VL support in mtmd, ggml-org/llama.cpp#15458), so a
Spark + MoonViT build could ship through the engine we already use, as a
text GGUF plus an `mmproj` file, once the projector is trained and converted.
Cost to watch: a 1280×800 screenshot is ~5,200 patches, ~1,300 tokens after
the 2×2 merge; the pixel cap is a prefill decision (see the prefill rule).

**The training, in stages (one 3090 Ti is enough for all of it).**
1. **Align the projector, everything else frozen.** MoonViT frozen, Spark
   frozen, only the MLP projector trains, on general image–text pairs
   (captions, OCR, UI screenshots with their text). The language model's
   weights do not move, so its text abilities cannot get worse at this stage.
   Harness images alone are too narrow for this step; open captioning/OCR/UI
   sets are the bulk.
2. **Teach it to use what it sees, in our harness.** LoRA on Spark (projector
   still training, MoonViT frozen or its last blocks unfrozen at a low rate),
   on harness runs where images arrive the way they really do: computer-use
   screenshots, browser snapshots, Blender and Godot renders, chart and slide
   previews, the user's attachments. Labelled the way section 6 already
   plans: a local teacher that sees images (the balanced tier's vision model)
   drives the harness, only verified successes are kept.
3. **Keep the text model.** Interleaving vision into diverse harness runs
   helps, but it does not by itself rule out forgetting: what protects the
   text skills is that most turns stay text-only replay from Spark's own
   successful runs (a third to a half of the mix), a low LoRA rank and rate,
   and a measurement. The deep-tasks bake-off and the corp benchmarks are run
   before and after; a tune that loses text tasks does not ship, however well
   it sees.
4. **Ship it.** Merge the LoRA, quantise, convert the projector to an
   `mmproj` (Kimi-VL projector type) and add a Spark-vision row to the
   catalog. MLX would need its own port; llama.cpp is first.

Open: MoonViT's licence must be read off its card before anything ships; and
the alternative of a VLM that already sees (Qwen3.5-4B, Gemma 4 E4B / Bolt
E4B) stays the control — a graft is only worth it if Spark plus MoonViT beats
them on our own benchmark.

**Watch: REMORY** (arXiv 2610.11287, MIT): a 1.9B memory network that adds
soft tokens after a compaction summary for Qwen3.8 27B. It is aimed at our
compaction problem, but serving it needs soft-token input (SGLang today), so
it is not usable on our engines without work.

---

## Product track, beside the path

These run alongside the stages above. They are the user's, and they had drifted
out of this document, so they are written down here.

### Drop-ins (the user, 2026-11-07)

- **Memory and personalization, to explore:** Google's SLEEP framework (Behrouz
  and Mirrokni, blog 2026-10-27, arXiv 2606.03979). A "wake" phase works in
  context; an offline "sleep" phase distils what was learned into low-rank MoE
  experts (on-policy distillation), resets the short-term parameters, then
  "dreams" synthetic practice and fine-tunes on the best of it. Reported: little
  to no forgetting on continual translation where ICL and SFT forget, BABILong
  near-perfect to 10M tokens. No code or weights linked. For us: what a nightly
  "sleep" over a person's chats could be on a Mac, with nothing leaving it.
- **Headed-browser web search as the default:** a real browser (headed, the
  built-in surface) that searches and reads reliably with good results, instead
  of the API-style fetch that gets blocked or returns thin pages.
- **Native effort levels on the effort slider:** where a model has its own
  setting (a `reasoning_effort`, a thinking budget), the slider sets that, rather
  than anything custom of ours.

### Workspaces (image, video, audio, 3D)

The brief (the user, 2026-09-23): the workspaces are **not chat interfaces**.
They are professional but very simple editors, with the models built in.
Chat-style generation stays available through tools in an ordinary chat. They
are called **Workspaces** everywhere, never "studios".

Each workspace gets a small sliding toggle at its top-left: **Simple** (today's
chat-like layout) or **Editor** (its new editor layout).

| Workspace | Today | Editor candidate | Next |
|---|---|---|---|
| Image | Simple: the shared layout. | **Built 2026-10-18**: direction A (`deliverables/ui-design/image-editor/proto-native/`) behind the toggle. | Real: generate, whole-picture edit (Low/Medium/High), pin and region edit (Apple Vision finds the object), crop and scale, add text, presets, remove background, takes, history, export, Send To. Waiting on a model: erase/inpaint, markup, extend/outpaint, upscale. |
| Video | Simple: text to video, takes. | **Built 2026-10-18**: direction A (`deliverables/ui-design/video-editor/proto-a/`; B is the storyboard alternative). | Real: generate, takes, history, playback across shots, trim, split, join, grab a frame, sound off, export of a cut through the Mac's own encoder. Waiting on a backend: a picture as the first frame, extend, frame-rate choice. |
| Audio | Simple: speech, music, effects. | **Built 2026-10-18**: direction A (`deliverables/ui-design/audio-editor/proto-a/`; B is the three-lane scene alternative). | Real: generate (Kokoro voices, cloned voices on Qwen3-TTS, Stable Audio music and effects), waveforms from the real file, re-reading one sentence, adding words at the end, trim, fades, split, join, history, export. Waiting on a model: redoing part of a music or effect take. |
| 3D | Its own working editor: TRELLIS image-to-3D, retopology and texture bake, the medial rig, Grey/Color/PBR, Segment. It keeps a job across leaving. | Already an editor. | Stays as it is; it gets the same top-left toggle if a simpler layout is ever wanted. |

The image brief's full list: generation, inpainting, editing, click-to-comment
(a numbered pin on the picture plus a "Describe changes" chip), remove
background, character sheets, UI, mockups and presets.

**One model for drawing and editing (2026-11-25).** Qwen-Image 2.1 is the
default for every image generation AND edit. On mflux 0.24 the picture goes to
the model as a reference: its Qwen3-VL encoder reads it, and it is laid into the
sequence as reference latents. Until then, every chat edit ran on the 3D
studio's Mage-Flow model. The only prompts are "Install image generation?" or
"Repair image generation?". A non-default model is a Settings choice, never
offered by a tool.

**The 3D default (the user asked, 2026-11-25): TRELLIS.2 → watertight → Hi3D →
TRELLIS texture is NOT the default, yet.** On 11-22 it made the best fox and pear
of anything measured (`deliverables/session-2026-11-22/trellis/`), but:
- Hi3D needs CUDA (flash-attn, spconv). It has no Mac path, so it runs only on
  the box.
- The app's 3D runs TRELLIS.2 on the Mac, and nothing routes a 3D job to another
  computer. The remote route exists only for chat models.
- The whole chain is about 11 minutes for the fox, against TRELLIS's 1–4 alone.

To make it the default: a **remote 3D route** to the box like remote chat
models (the box serves the three stages behind one endpoint, the app sends the
picture and gets the textured mesh), used when a box is set up. The Mac keeps
TRELLIS.2 as the default when there is no box. A Mac-native Hi3D (sparse
convolution and attention on MPS) is the other path, and the much bigger one.

**Update (the user, 2026-11-27): Hi3D has MLX ports now** — `devin-lai/Hi3Dv1.0-mlx-w8a8`
(M5) and `devin-lai/Hi3Dv1.0-mlx-int8` (M1–M4). So the Mac-native path is the
near one: TRELLIS.2 → Hi3D → TRELLIS texturing as THE default on the Mac,
CubePart kept, Pixal3D an option, TripoSR gone (removed in the 11-27 sweep).
Being built in one queued session with the audio and engine work below.

**Audio, next (the user, 2026-11-27).**
- **Voice isolator as a tool:** `inworld/voice-isolator` ("complete black magic")
  as a tool in the Audio workspace, and possibly as a pre-pass on voice INPUT
  (dictation, the reference clip a cloned voice is made from).
- **A "high quality" voice setting**, in the audio CLI tool and the workspace:
  candidates to measure: `FluidVoice-Labs/fluid-speech-pro`, Drama 3, Higgs
  Audio 4B; and Qwen3-TTS CustomVoice to take over Kokoro's built-in voices.
  Ideas source: r/LocalLLaMA "Best audio models, Nov 2026".
- **Voice mode:** talk with Bobble by voice (dictation in, speech out, turn by
  turn). On the roadmap; not started.

### The working row: better words, and a loader that changes (the user, 2026-10-25)

Built 2026-10-25: every live row — a turn's chain head, a corp run's
"Orchestrating", the Subagents panel — carries the app mark's three squares as
a small sliding-tile loader on the left and the turn's clock before the
chevron ("Running a command  23m 16s ›"). Two things the user wants next:
- **Better than a verb.** "it is ideal to have a better description than just
  an acting verb, but it is what it is for the moment". The row names the kind
  of step ("Running a command"); it should say what the step is for ("Checking
  the tests pass"), from the model's own stated intent or a tiny summariser.
- **Loaders that change into each other.** "anthropic for example mixes up a
  few different loading animations that seamlessly transition between each
  other … creatively using those 3 little white squares we have in a number of
  different ways!" A set of patterns for the same three squares (the sliding
  puzzle, a stacking build, an orbit, a pulse wave, a flip) and transitions
  that hand one into the next without a jump — each pattern starting from the
  mark's resting frame, so any one can follow any other. Pure and tested like
  `bobble-anim.ts`; the pattern could also follow what the step is doing
  (searching, writing, waiting on the team).

### Motion graphics on the real HyperFrames (the user, 2026-10-25)

The user: "why don't we use the actual hyperframes framework/project:
https://github.com/heygen-com/hyperframes, this contains skill files, rendering
and all that stuff". What Bobble calls HyperFrames today is its own still-frame
renderer (`electron/gen/hyperframes-still.ts`): a title-card template or a
model's HTML, seeked frame by frame in a hidden Chromium window and joined into
an animated PNG. So every model's card looked alike, and the result opened as
a picture with "Edit image" under it.

HeyGen's HyperFrames (Apache-2.0, `hyperframes@0.8.194` pinned for the trial):
HTML compositions with GSAP timelines, rendered deterministically to MP4 by
Chrome's headless shell (Puppeteer) and FFmpeg; a CLI (`init`, `add` from ~450
registry blocks, `check`, `snapshot`, `render`); agent skills (`/hyperframes`,
`/hyperframes-cli`, `/hyperframes-registry`, `/media-use`). Read from GitHub and
npm; not yet run here (running its CLI needs the user's OK).

The plan:
- A Motion module (the gen-modules Download card): the pinned package (102 MB
  installed), Chrome's headless shell (its own `browser` install), an FFmpeg
  build (source to pick: an LGPL build with VideoToolbox is enough for H.264).
  Its CLI runs on Electron's own Node (ELECTRON_RUN_AS_NODE; it needs ≥ 22).
- Local only: every run sets `HYPERFRAMES_NO_TELEMETRY=1`, `DO_NOT_TRACK=1`,
  `HYPERFRAMES_SKIP_SKILLS=1` (it has PostHog telemetry and fetches skills
  from GitHub on `init`); `cloud`, `lambda`, `cloudrun`, `publish` and
  `usage` are never offered; `~/.hyperframes` kept inside Bobble's cache.
- A `motion` command over its CLI (new, add a block, check, look, render), and
  a trimmed Bobble skill: the render contract, the work loop and the registry,
  without the HeyGen account, desktop-app and cloud parts. Small models build
  from registry blocks rather than hand-writing timelines.
- The output is an MP4: a video card, the video viewer, poster and moments
  from its own `snapshot`; the old still renderer stays as the fallback until
  the module is installed.

**Direction, the user 2026-11-07:** steer away from blocks. "The over pushing of
the 'blocks' for motion … trends toward everything looking like a template";
models should essentially just use HyperFrames, with a few small helpers for
common things that save rebuilding them each time. The model-benchmark suite for
visual work is categories by levels (easy / medium / hard), with hard levels that
are genuinely ambitious, the Code2Video showcase as the bar: small models are to
be shown where they are on complex work, not given only simple briefs.

### Explain anything on screen

A dynamic **"Take a tour" / "Explain this"** button that works on any screen
and for anything on it. Today's tour is a fixed list of steps per screen (chat,
Models, the 3D Workspace, Extensions, Scheduled). The goal:
- it reads what is actually on screen (its controls, their state, what is
  selected) and builds the tour from that, so new screens and states need no
  hand-written steps;
- pointing at any element ("what is this?") explains that one thing in the
  context of what you are doing;
- it uses the local model, like the "What is this?" beside every permission,
  answers only from the facts it can see, and says when it doesn't know.

Not started. The pieces it would grow from:
- the guided tour (`tour/`);
- the permission explainer (`explain/`);
- the design language's pop-out with its notch.

### Small classifiers as the bar (safety first, then everywhere a judgement repeats)

The ask (the user, 2026-10-22): make the new small, light classifier models
the bar for classifying harmful tool calls, and use one anywhere else a
classifier would help.

**Today.** Three kinds of judgement are done three different ways:
- **Harmful commands.** The bash reviewer asks the chat model itself for
  `SAFE` or `DANGEROUS: <harm>`, through `shell-effects.ts` and
  `interpretFlagReply`. That costs about 2 s on the 27B. Small models flip on
  wording (Ling 3.0 Tiny), and every review shares the chat model's server.
- **Misdirected calls.** These are caught by hand-written rules:
  `coerced-write`, `intent-bias`, `handwritten-svg`, `degenerate-command`,
  same-call and the loop counters.
- **Prompt injection.** Nothing judges what tools bring back. The 2026-10-13
  idea was to tune d1-3B for it.

**Candidates to measure.** All are open weights. Sizes and claims are as
published; check each before use.

| Model | Size | What it judges | Note |
|---|---|---|---|
| Semalith v1.4 | 184M | prompt injection and safety | Claims 11.6 ms per pass; preprint only. |
| Llama Prompt Guard 2 | 22M / 86M | injection and jailbreak | Small enough for every call; Llama licence, not Apache. |
| GLiGuard (Fastino) | 300M encoder | safety, toxicity, jailbreak, refusal | Apache-2.0. |
| Qwen3Guard | 0.6B (4B, 8B) | Safe / Controversial / Unsafe | Apache-2.0; its Stream variant judges while text is generated. |
| DynaGuard | 1.7B (4B, 8B) | any policy written in plain words | A fast PASS/FAIL mode. |
| Shieldstral (Mistral) | 3B | a plain-language policy given at run time | Apache-2.0; release date reported inconsistently. |
| AgentDoG | 4B (7B, 8B) | agent trajectories: malicious tool use, injection, bad plans | Licences unverified. |
| Granite Guardian 4.1 | 8B | harm, jailbreak, function-call hallucination | Too big for every call; a second opinion only. |

**The bar.** A classifier replaces a model call or a rule only when both of
these hold:
- **It beats today's judge on our own sets.** The reviewer's rig in
  private-notes has harmless, dangerous and held-out sets. Its numbers to beat:
  27B 0 false flags / 42 caught; 4B 0 / 39.
- **It is cheap.** It runs in tens of milliseconds, on the CPU or Neural
  Engine, beside the chat model and never in its KV slot.

It sits behind one seam (`classify(kind, input)`), so models swap without the
harness changing.

**Where one could help.** The first two come first.
1. **Harmful tool calls.** It replaces the chat-model review for bash and
   computer use, and a run keeps the model's full speed.
2. **Prompt injection in what tools bring back:** web pages, mail, files,
   connector results. It flags them before the model acts. This is the d1-3B
   idea, now with ready-made candidates.
3. **Outward actions** (send, post, upload, share). It gives a risk tier on
   the confirm card, and catches personal data before it leaves the Mac.
4. **Which tool a request is for:** image, chart, SVG, diagram, 3D, office.
   Today a tool result at the moment of action steers the 4B; a classifier
   could choose the advertised tools up front.
5. **Loops and stalls.** The same failing edit, or the same `ls`, is counted
   by rules now; a classifier would read the recent calls whole.
6. **"Done" claims.** It checks a reply's claims against what the run did
   (the submit/verification classifier is regexes today).
7. **Effort.** It decides whether a request needs thinking at all, which sets
   the thinking budget before the first token.

Not started. First step: put Prompt Guard 2 (86M) and Qwen3Guard 0.6B through
the reviewer's rig, and an injection set built from real tool results.

Sources: [any-guardrail tracking issue](https://github.com/mozilla-ai/any-guardrail/issues/179),
[Semalith v1.4](https://arxiv.org/pdf/2607.22545),
[open-weight guard models compared](https://vdf.ai/blog/open-weight-guard-models-on-premises-ai/),
[Shieldstral](https://mistral.ai/news/shieldstral/).

### Watch list: models and engines

The one place for outside work to keep an eye on (the user, 2026-10-23: "so
we don't lose track keep them all here"). Add here, keep the state current,
and move an item out when it is tested or dropped.

| Item | What it is | State |
|---|---|---|
| **PINNED: Plato's Ears** (`m-e-acc/platos-ears`, MIT, 2026-11-29) | An "ear" for a frozen LLM: audio becomes embeddings fed into the host's input layer, so the host hears music, prosody, emotion and ambience without being retrained. A 48-dimension DSP front end, then a truncated Qwen2.5-Omni-7B (layers 0-12 of 28, a 59 MB LoRA), then a projector trained only against the host's embedding table. 1.05 GB of PyTorch `.pt` (no safetensors, GGUF or MLX): two ears for GLM-5.3-Flash (320B, NVFP4) and one for **Gemma-4-E4B** (249 MB). Self-reported: GTZAN genre 76%, NSynth instrument 88%, RAVDESS emotion 70%. CUDA only as published (SGLang host plus a FastAPI sidecar, about 10.4 GB VRAM for the ear's Qwen layers). | Pinned by the user 2026-11-29. Not runnable here as published. **Why (the user):** a component that lets us make the models we like and ship (Inkling, say) omnimodal fairly easily, which removes the "can't assess this file type" friction. The recipe trains only a small adapter against a frozen host's embedding table, so it needs no retrain of the host, and the Gemma-4-E4B ear shows it moves between hosts. Here it needs an MLX port of the 13 Qwen2.5-Omni layers plus the projector, and an ear trained for each host we ship. One day old, one author, unverified. |
| **WebBrain-RingLoop-16B-A1.4B** (webbrain-one, MIT, 2026-11-28) | Ring-mini-2.0 (Bailing-MoE-V2, 16.4B / 1.4B active) with layers 5-14 run twice (about 2.1B effective), a small loop gate over frozen weights. Only the author's llama.cpp fork runs it (`bailingmoe2_loop`, upstream PR #33298); GGUF up to Q4_K_M; no MLX, no drafter. Ships a template with no tools; Ling-mini-2.0's tool template with a `<think>` opener makes it call tools. | **Measured 2026-11-29, Q4_K_M** (`deliverables/models-2026-11-29/ringloop/NOTES.md`): Mac 128 tok/s decode, 2,716 prefill; 3090 Ti 351 decode, 9,563 prefill, 250 decode at 16K. In the app: overthinks (20K characters for a one-line task), wrong flags, a false success claim. Its chart call gave the idea for `chart --file`. A clean headed run is queued. |
| **Nemotron-Labs-Image-30B-A3B** (NVIDIA, 2026-11) | Text-to-image, AUTOREGRESSIVE: a NemotronH (`NemotronHForCausalLM`) 30B total / 3B active, from Nemotron 3 Nano, writing visual tokens in raster order that a bundled ~642M tokenizer decodes. Any size in multiples of 16 (1024², 1184×880 recommended). Card's table: GenEval 92.86 vs GPT Image 2 89.00, BizGenEval 86.0 vs 83.2, OneIG 54.63 vs 51.60, but GenEval2 65.43 vs 81.00. vLLM 0.21 + Transformers, CUDA, 4×H100 in the example; no Mac engine. **License: NVIDIA One-Way Non-Commercial (research and evaluation only)** | **Watching (the user, 2026-11-25: "100% the best thing we will have likely for a long time on image generation").** Why it matters here: autoregressive and 3B active, so it is bandwidth-bound like a chat model: speculative decoding (a drafter over visual tokens) and the engine work we already do apply, and the picture can be shown AS IT IS WRITTEN (rows of tokens decoded progressively). Path to the Mac: NemotronH runs in llama.cpp (Nemotron 3 Nano), so the language part may convert to GGUF (Q4 ~18 GB, tight on 24 GB; the box first) with the 642M decoder on MPS beside it. The licence decides how it ships: not a default, an opt-in download the person chooses for non-commercial use |
| **Nemotron Dory 1.0 4B** (NVIDIA) | Looped nGPT: 20 shared layers run 1–4 times; 256K context. Card: SWE-bench Verified 59.5 at 2 loops (Qwen3.5 4B 54.7). Q5_K_M 3.67 GB. llama.cpp support is the open PR ggml-org/llama.cpp#30306; MLX ports need dory-mlx or mlx-lm PR 1988 | **Testing (2026-10-23).** In the catalog on NVIDIA's llama.cpp (the `dory` variant, built here at the PR head 3834b4a). 10-16 at 98a74c9: tools 7/10, 16.6 / 10.6 / 6.2 tok/s at 1 / 2 / 4 loops |
| **Nemotron-3.5 Bolt E4B 4GB** (NVIDIA, 2026-10-23) | Gemma-4-E4B post-trained by NVIDIA: better multi-turn tool use and instruction following; 8B total, 4B effective; 64K context; thinking budget; Q4_K_M GGUF 6.18 GB; a companion DFlash drafter | **Tested 2026-10-25** (`deliverables/bolt-2026-10-25/REPORT.md`): in the catalog on upstream-b11756; 62.5 tok/s, 91.9 with its DFlash drafter, the fastest small model measured here; the four-task bake-off in under 3 minutes. Text only: its vision needs the 15.9 GB BF16 release and the disk room to convert it |
| **Orqo Hype v1** (cristianoaredes, 2026-07) | A Qwen2.5-Coder-7B LoRA that writes HyperFrames compositions only: design → storyboard → scene HTML with a GSAP timeline. Q4_K_M GGUF 4.68 GB; also MLX 4-bit | **Tested 2026-10-25** (`deliverables/orqo-2026-10-25/REPORT.md`): 52–58 tok/s. The brief alone gives no composition (0/6). Prompted in stages, 12/12 rendered through the sealed renderer, and half of the guided ones are presentable. A candidate `motion compose` path beside the blocks, with a lint → fix loop and the font pack; not a default. In the library, not in the catalog |
| **Kapitsa** (nace-ai/kapitsa, Apache-2.0, C++) | An Apple Silicon engine for Qwen and Nemotron with OpenAI and Anthropic APIs. Its "KFlash" is tree speculative decoding: the drafter proposes branches of tokens, not one line, and the target checks the whole tree in one pass. Claimed on an M4 Pro, v0.2: Qwen3.5 4B 201 tok/s, Qwen3.6 35B-A3B 161, Qwen3.8 27B 63 | **Measured 2026-11-01/02, the 27B's default engine since 5505ea26** (`deliverables/engines-2026-11-01/`). Qwen3.5 4B 6-bit + DFlash2: 208 / 126 / 99 tok/s (code, 4K, 30K of prompt) vs llama.cpp Q8 54 / 43 / 34. Qwen3.8 27B 4-bit + MTP head with KFlash: 42 / 33 vs llama.cpp UD-Q3 14 / 11; the claim of ~70 needs DFlash2, whose 2.04 GB does not fit beside a 16K conversation on 24 GB. KFlash is the verify method (a tree of a published drafter's guesses), not a drafter. Runs Qwen3.5/3.8, Dory, Flint; refuses LFM3 and Spark (fork card started; hit a session limit). On 24 GB: one slot, no Neural Engine split, no decision model beside it |
| **LFM3-1.7B, LFM3-Omni-2B** (Liquid AI, 2026-10-27) | Tri-hybrid (gated short convolutions, Liquid attention); 128K window; Omni adds vision and audio towers. Needs llama.cpp b11960 | **Measured 2026-10-31** (`deliverables/models-2026-10-31/`). 1.7B Q4: 170 / 132 / 87 tok/s at 1K / 30K / 100K of prompt, so "100+ at 100K" holds only near 30K; 24/30 strict tool calls, 3/3 agent tasks. In-app bake-off: see STATUS |
| **Spark-X2.6-1.7B** (XHToken) | The 4B favourite's edge version. Q4 is 1.77 GB | **Measured 2026-10-31.** 127 / 97 / 65 tok/s, follow-up latency 21–49 ms (better prefix reuse than LFM3). llama-server b11960 rejects its template with tools, so it stays on b11756 |
| **d1-2B, d1-Omni-2B** (Liquid AI) | Decision models: one forward pass, no tokens generated (`/v1/systemone`). Boxes, extraction and estimates are not in llama.cpp yet, only Transformers with remote code | **d1-2B measured 2026-10-31.** Health 15/15, 1 false alarm in 16, 74 ms. Dangerous tool calls with a "choice" question: held-out 11/12 caught, 0/12 false alarms, 92 ms, no chat KV eviction. A candidate for the reviewer gate |
| **SenseNova-6.8-Code2Video** (SenseNova) | A Qwen3.8-27B fine-tune for code-made films over hours, with its own `code-video` skill. Not a default; IQ2_XXS is 8.64 GB | **Speed measured 2026-10-31:** 20 / 15 tok/s at 1K / 30K, prefill ~270 t/s. Quality: see Orqo's report |
| **MedGemma 1.5 4B** (Google, HAI-DEF terms) | A health-trained Gemma 3 | **Tried 2026-10-31/11-01, not used.** Even reading the FDA label in front of it, at Q6: "6 tablets (3600 mg)". The health route, with its library of MedlinePlus and FDA labels on the Mac, is built and off (`BOBBLE_HEALTH_ROUTE=1`). Paused: a tuned model comes first |
| **LFM3-Audio-2B** (Liquid AI) | Audio chat. Q4 + mmproj | Downloaded; not tested |
| **Deepthink** (ryoiki-tokuiten) | A max-effort orchestrator: parallel strategy branches, a critic that diagnoses without rewriting, deterministic continue/evolve/rollback/prune verdicts | Read 2026-10-31; notes under "Max-effort mode" below |
| **SenseNova-Loop-9B-Preview** (SenseNova, Apache-2.0, 2026-10-30) | A looped multimodal 9B: layers 4–27 run twice (56 layer passes from 32), two-stream mHC, hybrid linear/full attention; 256K training context; agentic, PPT and data-analysis showcase. Q6_K 7.37 GB, Q8_0 9.54 GB | Mid-tier candidate, to test (the user, 2026-11-07). Stock llama.cpp and mlx-lm cannot load it; only a third-party llama.cpp fork (GuideboardLabs) and third-party MLX ports exist, plus SGLang/vLLM PRs. Test when upstream support lands, or on the user's OK to build the fork |
| **Qwen3.5-4B-GLB-3D-Coder** (ccore) | Three.js assets with GLB export | Connector plan in section 3 |
| **Mage-VL-Cowork** (Microsoft) | Computer-use VL model | **Speed only, 2026-11-01** (MLX 4-bit, the Q6 GGUF needs a projector llama.cpp lacks): ~2.1 s per step, ~1,300-token prompt with a screenshot in 0.85 s, 96 tok/s, 4.5 GB peak. Competence tested on another machine by the user |
| **Drex Max v1** (nace-ai) | A 27B classifier for browser use and tools | **Not runnable here:** Q8 27 GB; the affine Q4 (14.5 GB) asks Metal for one 14.45 GB buffer, over the device's limit. d1 stays the classifier |
| **MiniMax-H3-Image** (MiniMax, 2026-11) | Open-weight text-to-image and editing: a 33.1B single-stream DiT (pruned GGUFs: Q3_K_M 8.9 GB, Q4_K_S 11.6 GB) reading MiniMax-H3's Qwen3-VL-32B text encoder (Q2_K_M 13.1 GB), a 1.2 GB VAE; 6 steps, no CFG, ~16 MP native (2048² minimum by default); ComfyUI support | **Blocked by its license** (the user, 2026-11-11: "an upper tier image model"). The MiniMax-H3-Image Community License limits use to an "Applicable Territory" that EXCLUDES the United States, the EU, the UK and South Korea; outputs may not be used to improve other AI models; over $1M annual revenue needs MiniMax's written authorization; a commercial UI must show "MiniMax-H3-Image". Not downloaded. MiniMax invites requests for those territories through its license console |
| **Raon-1 nano** (KRAFTON, Apache-2.0, 2026-11) | A dense 3.1B (1.5B effective): Raon Delta Attention (gated delta-rule linear attention) 3 : 1 gated MLA, NoPE, Raon-mHC, per-layer embeddings, a 55M MTP head; 262K context, ~7 KiB KV a token; Korean and English; tool calls in Qwen-style XML; thinking on by default. Q8_0 3.39 GB | **Tested 2026-11-13** (`deliverables/raon-2026-11-13/`), in the catalog on the `raon` variant (KRAFTON's own llama.cpp fork, pinned 4d72ff0d, built here). Headed deep tasks 62/80 (Spark 1.7B 62, Nanbeige 3B 63, MiniCPM5 2B 61): chart, table, docx full marks; motion, research-deck and office-edit at the cap. Q8_0 speed: 97 tok/s on a short code answer, 36 / 53 at 4K / 30K of prompt (one pass; the 4K dip unexplained), prefill 2.8K / 1.2K t/s. Below LFM3 1.7B and Spark 1.7B on speed |
| **Breeze-TTS-2** (BreezeBlue, 2026-11) | Open-weight text to speech, 3B (BF16 safetensors, 7.7 GB), its audio tokenizer built on Qwen3-TTS; English and Chinese; voice cloning from a reference clip and its transcript, a voice designed from a description, and directed delivery (tone, emotion, pace) with inline cues such as a laugh or a sigh; 24 kHz streaming PCM. Vendor claims: first among open-weight models on the Artificial Analysis TTS board, under 40 ms to first audio and RTF 0.32 on an H100 | **A drop-in for the voice and audio pipelines** (the user, 2026-11-14: "a really good one"), beside Qwen3-TTS (cloned voices) and Kokoro. Two things stand in the way. Its **license is research and non-commercial only** (the BreezeBlue Research and Non-Commercial License covers the weights, derivatives and self-hosted outputs), so it can be an opt-in module the person installs, never a default. And it is **PyTorch on CUDA only** as published (Linux, 12 GB GPU minimum); nothing for MPS or MLX yet, so it needs a port or a community conversion before it runs on a Mac. Not downloaded. Next: watch the 20 quantized derivatives on the hub for an MLX or GGUF build, then measure speed and quality against Qwen3-TTS here |
| **Idol** (Speri Labs, Apache-2.0, 2026-10-28) + **Idol Turbo** | One image to a 3D Gaussian splat (up to 1,048,576 Gaussians, a standard 3DGS `.ply`), including the sides the picture never showed. 1.8B in all: a 371M DiT, an octree and a Gaussian decoder, BiRefNet for the background, read through DINOv3 ViT-H+/16 and the FLUX.2 VAE encoder; 7.2 GB peak. The vendor's own 8-view benchmark ranks it above TRELLIS and TripoSplat; 19 s on a 4090 at 50 steps. Turbo (`speridlabs/idol-turbo`): a 60 MB pair of phase LoRAs, 5 steps with no CFG (20x fewer passes), a little softer than 50 steps | **In the 3D studio 2026-11-15** (the user: "it should be very doable to get a mesh and run quad retopo on idol"; weights downloaded with their OK: `Comfy-Org/Idol` 3.34 GB + Turbo's slow LoRA 59 MB). A third model in Generate beside TRELLIS-2 and Pixal3D, on the app's ComfyUI: BiRefNet → TripoSplat conditioning → Idol + Turbo LoRA, 5 steps, no CFG → 262,144 Gaussians → ComfyUI's SplatToMesh → a vertex-coloured GLB (the splat kept as a .ply). Retopologize gives it quads, and the bake now reads vertex colours (`_texbake`), so the colour survives. `_splatmesh.py` is our own splat → watertight mesh (orthographic fill, marching cubes, Taubin) for splats from elsewhere. **2026-11-17: the app's graph run end to end** (87–94 s a picture, 10.9 GB peak; two queue-time refusals fixed), SplatToMesh moved to level 0.2 / 20 smoothing / 256 after a sweep, the retopo loader keeps COLOR_0, `_splatmesh` turned upright. Its mesh retopologises cleanly in 109 s; SplatToMesh's comes out crumpled in 563 s. Open: wire `_splatmesh` as Idol's mesher (it needs the meshtools venv on the ComfyUI path), close its remaining holes, and the in-app probe (`MODEL=idol`). Detail in STATUS |
| **Vimoo-1.0-Lite** (Vimoo AI, Apache-2.0, 2026-10) | Text- and image-to-video in one ~9.5B MMDiT (40 dual-stream blocks; a 2x2 token merge cuts the sequence to a quarter), Qwen2.5-VL-7B text encoder, a Glyph ByT5 encoder for on-screen text, SigLIP for I2V, the Wan 2.2 VAE; 1280x720, 121 frames, 24 fps; English prompts only; silent. Vendor's own 500-prompt human eval: overall T2V 32% vs LTX-2.5 27%, I2V 41% vs 35%; motion below LTX (51 vs 55, 59 vs 65) | **To test; needs a quantization to fit 24 GB.** An official MLX port (`Vimoo-AI/Vimoo-1.0-MLX`: MLX 0.32.2, no PyTorch at run time, a 12-step distilled LoRA, Sol sparse-attention Metal kernels, one stage resident at a time), but its weights are BF16 only: a 19.3 GB transformer + 2.27 GB LoRA, plus 16.6 GB of Qwen2.5-VL-7B fetched on first run, so ~42 GB to download (69 GB free here) and a transformer bigger than a 24 GB Mac's GPU budget. The port has no quantization; an 8-bit or 4-bit MLX transformer (and text encoder) is the work. The one 4-bit build (WaveCut OrbitQuant W4A8, 11 GB) runs on CUDA kernels. For comparison, LTX-2.5 Q2_K here: 640x352x49 in 195 s, 14.2 GB. The Glyph-SDXL-v2 encoder's card states no license. Not downloaded |
| **SparseRead** (Liuzedooong/SparseReading, MIT, arXiv 2608.22237) | A training-free reading layer: a gate picks native or sparse reading per file; readers for text/PDF, tables and folders answer with an "EvidencePack" (cited passages, what is still unresolved, a raw fallback). Paper: up to 92.9% fewer tokens; 30 of 30 model-scenario cells cheaper and faster, 26 of 30 the same or better score, all on six frontier cloud models | **Built 2026-11-15 as the reading layer** (`packages/harness/src/reading/`; the user: "a good context managing layer"). SparseRead's shape, our code, no new tool: a long `read` (not code, config, HTML or the chat's own file), a `web_fetch` / `web fetch` page or a `browser read` page comes back as its size, its outline with line numbers and the passages that match the request, quoted exactly; the whole text is one bounded `read` away (pages saved as `~/.bobble/reading/page-<n>.md`; `web_fetch` now keeps pages past its 40K cut). Budget a tenth of the window (1,200–4,000 tokens), smaller as it fills. A/B on Spark-X2.6 4B Q8 headed: see STATUS. Off with `BOBBLE_READING_LAYER=0` |
| **mlx-serve** (ddalcu, MIT, Zig) | A native Apple Silicon server with no Python: chat plus image, video, music, speech and 3D on MLX, behind OpenAI and Anthropic APIs. 8-bit MLX builds of TRELLIS.2-4B, Hunyuan3D-2.1, Pixal3D, Idol, LTX-2.5 (4- and 8-bit) and MiniMax-H3 | Found while reading Idol (2026-11-15). Vimoo's MLX port credits code adapted from it. A possible MLX path for 3D and video beside ComfyUI. Third-party binary: read its code and ask before running it, as with Kapitsa |
| **Memorilla** (arXiv 2610.21375, Stanford, 2026-10) | Context management: a document collection (chats, chapters, an agent's earlier turns) encoded once, then 16 query-specific "memory tokens" placed in a FROZEN model's input embeddings. Beats Mem0 and MemoRAG on 5 of 8 benchmarks; FactKG 84.3% vs 80.4% with the full context, 108x fewer tokens; an agent wanders less in TextWorld (18.6% to 24.2%) | Watch (the user, 2026-11-15: "more context management ideas"). Same blocker as REMORY: it injects embeddings, and llama.cpp only does that for its own vision/audio encoders, so it needs engine work. No code linked. The reading layer is the part of this idea we use today |
| **Xiaomi Lens 0** | Visual grounding | Watch (computer-use grounding, beside d1-3B) |
| **Falcon Perception** | Visual grounding | Watch |
| **LocateAnything** | Visual grounding | Watch |
| **WeVisOne-VL-4B** | Visual grounding, 4B vision-language | Watch |
| **Qwen4 27B** | Announced; hoped to bring the attention upgrades and native drafters | Pinned: the one-model Mac engine starts the day it lands; Qwen3.8 27B Q4 is the fallback |
| **Sublinear attention** | DeepSeek-style attention, 5–10× faster decoding, expected in the next Qwen and Gemma releases | Watch |
| **Context Language Models** (arXiv 2609.37725) | The model edits its own context as a file; Suffix Cache Reuse keeps the KV valid after edits | Watch |
| **Tencent DSpine** | A parallel drafter, mean acceptance 7.83 vs DFlash2's 7.55 | Watch: "DSpine for Qwen3.8-27B" is on their roadmap; SGLang only |
| **Uno** (Qwen3-8B) | A diffusion LoRA that drafts for its own frozen base, lossless, up to 3× | Watch: Transformers/CUDA only |
| **MOSS-Image** | An image model | Watch: nothing tested yet |
| **SenseNova-U1.5-8B-MoT, Qwen-Image-2.1-Turbo** | Image models to support and suggest | Pinned: Turbo is in the app and recommended |

### Max-effort mode: what to take from Deepthink

Read 2026-10-31 (`ryoiki-tokuiten/Deepthink`, the user: "could inspire or help us
build on for a max effort mode or help us improve on the corp harness"). It runs
parallel strategy branches, each a generator and a reviewer, then a final judge.
What is worth taking:

- **A critic that diagnoses and never rewrites.** Our reviewers either pass or
  redo. A list of what is wrong, handed back to the author, keeps the author's
  context and costs one role's turn. Corp's manager is the first place to try it.
- **Deterministic verdicts on a branch:** continue, evolve, roll back, prune,
  decided by code from what was measured (does it parse, do the tests pass), not
  by a model's opinion of its own work. This is the same principle as the corp
  submit gate.
- **Rollback by git.** Its sandbox commits each step, so a bad branch is thrown
  away rather than repaired. Corp already works in worktrees, so the cost is small.
- **Memory distilled at each correction,** not a growing transcript. Fits a small
  window and keeps the prefix stable.

What not to take yet: parallel branches on a big model. One 27B has one serious
slot. At LFM3 and Spark 1.7B speeds (130+ tok/s at 2 GB) several small generators
at once become affordable, which is what would make a real "max" setting possible
here; measure that before designing it. All of this comes after corp, which is
paused.

---

## Not on this path, but open

- **First-60-seconds dead end** (from `UI-UX-REVIEW.md`): dismissing the
  model-download modal still sends the message, and the chat hangs forever with no
  model, no error, no explanation. Small fix, worst thing a new user can hit.
  Worth doing whenever there is a gap.
- `experimentalGeneration` is currently ON in settings (backup in the scratchpad).
  Now that the tool-name conflict is fixed it is what makes image and motion
  reachable, but it is the user's call.

## Companion documents

- `LIVE-TEST-FINDINGS.md` — what broke, per task, with traces.
- `HARNESS-FIXES-REPORT.md` — every finding and the evidence it is fixed.
- `UI-UX-REVIEW.md` — a new user's first sixty seconds.
- `roadmap.md` — the user's own file. Not edited by me.
