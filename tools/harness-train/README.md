# harness-train — tuning a small model to Bobble's harness

The user (2026-11-15/16): bake the system prompt, the guidelines and the tool formats
into the weights so they are not needed at runtime; be direct and efficient; get the
data **without running a larger model through the harness**; train with Unsloth on
the 3090 Ti box.

## The loop

1. **Tasks** — `make_tasks.py` writes `tasks/pilot.jsonl`: requests a person would
   type, each with a hint (the shortest good way, for the teacher only) and a rule
   check (`verify.mjs`). Every fifth task of each family is held out (`split: eval`).
   Pages for the reading families are served locally (`docs/pages`, as
   `gym-pages.localhost`); documents live at `/tmp/bobble-gym/files` so no user path
   reaches the data.
2. **Gym** — `gym.mjs` runs the real app, hidden, several at once (`PI_E2E_NO_SERVER`
   plus a `models.json` pointing the app's own provider at the box's llama-server).
   Per run it keeps every request body (`PI_DIAG_PROMPTS_FULL`), pi's session, the
   chat's files and the verdict.
   - `MODE=base` — the model as it is, today's full prompt.
   - `MODE=teacher` — the same model with a **cheat sheet** after the system prompt
     (`brief.md`: how to behave plus every command's reference, and the task's hint),
     through the harness's `BOBBLE_TRAIN_BRIEF_FILE`.
   - `PROMPT=compact` — the short runtime prompt (`packages/harness/src/prompt/compact-prompt.ts`).
3. **Dataset** — `build_dataset.mjs` keeps, per training task, the passing runs that
   took the fewest calls, and rebuilds each from the request bodies with the SHORT
   prompt and no cheat sheet. What the cheat sheet made the teacher do is what the
   student has to learn to do on its own.
4. **Train** — `train_sft.py` (Unsloth, bf16 LoRA on every linear, loss on the
   assistant's tokens only, rendered with the model's own chat template).
   `spark_compat.py` makes Spark load under transformers 5 and swaps its eager
   attention for SDPA/FlexAttention (from the RealTimeLLM SparkVL project).
5. **Export** — `merge_export.py` merges on the CPU, converts with llama.cpp's own
   converter and quantises to Q8_0.
6. **Compare** — `compare.mjs` puts conditions side by side (pass rate, calls,
   seconds, the first prompt's size, tokens prefilled), re-checking every run.
   `reverify.mjs` re-checks saved runs after a check changes.
7. **Outside the bank** — `make_outside.py` writes `tasks/outside.jsonl`: 31 requests
   from families the tune never trained on (knowledge and reasoning with no tool, a
   format to the letter, short writing, SVG drawings and web pages, an ambiguous
   request that should get a question back). Run it with `TASKS=…/outside.jsonl`
   for each condition, and compare with the same `TASKS` set: a tune that wins the
   bank and loses here has narrowed the model.

The gym keeps the Mac awake for its own lifetime (`caffeinate -w`): a sleeping
display drops the Mac to a dark wake, and every request to the box then fails
after eight minutes. Each instance's app log is kept in `inst-N/app.log`.

## The box

A Linux machine reached over Tailscale (set `BASE_URL` to its llama-server): RTX 3090 Ti 24 GB, CUDA 12.4, no sudo; everything
lives in `/data/bobble-train` (`llama.cpp` at b11756 built for sm_86, `venv` with
Unsloth, `models`, `work`). The serving command is the app's own server arguments
(`serve-args.json`, from `assembleServerArgs`) with full offload, flash attention and
8 slots, listening on the Tailscale address only.

    BASE_URL=http://<training box>:8080/v1 TASKS=… MODE=… node tools/harness-train/gym.mjs
