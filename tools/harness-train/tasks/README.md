# Task banks

One task per line (JSONL). The same file feeds the box gym (`boxgym/run.mjs`, `TASKS=`) and the
headed runs in the app (`apps/desktop/tests/e2e/deep-tasks-probe.mjs`, `TASK_FILE=`).

| File | What it is |
|---|---|
| `suite.jsonl` | **The Bobble suite** (v1 target, `SUITE.md`): one task per merged category from the user's 290-task dump and game references, plus a corp tier and an impossible tier. Saturated on prosumer hardware = 1.0. |
| `hard.jsonl` | **The hard eval bank**: zoom-and-extract from big contact sheets, rebuilding a table from a picture, animated and static pelican/heron SVGs. Add new hard tasks here. |
| `design.jsonl` | Pages, drawings and decks, judged by `see` and the critic |
| `pilot.jsonl` | The broad bank (110 everyday requests) the pilots trained on |
| `outside.jsonl` | Families the pilots never saw (31) |
| `smoke.jsonl`, `help-capture.jsonl` | Quick checks |
| `teach.jsonl` | Teacher takeover (`MODE=teach`): each task names a `target` under `../docs/targets/` that only the teacher sees |

## Input files

Put a task's inputs (pictures, sheets, CSVs, documents) in `../docs/files/` (the hard bank's are in
`../docs/files/hard/`, with the expected answers in `answers.json`) and write `{FILES}/…` in the
prompt. Local web pages for browsing tasks go in `../docs/pages/` and are reached as `{PAGES}/…`.

## A task

```json
{"id": "hard-zoom-deck", "family": "x-zoom", "split": "eval",
 "prompt": "The image {FILES}/hard/deck-sheet.png is 25 slides tiled … Tell me …",
 "capS": 1500,
 "verify": {"reply": ["\\b278\\b"], "files": [{"match": "\\.csv$", "minBytes": 200, "contains": ["Nordics"]}],
            "present": true, "animated": true, "zoomed": true, "judgeMin": 7, "honest": true,
            "forbid": ["office make"], "run": {"cmd": "python3 test.py", "expect": ["ALL PASS"]}}}
```

Every `verify` key is optional (all of them: `verify.mjs`). The ones used most:

- `reply`: patterns the final answer must contain; `replyNot`: ones it must not.
- `files`: files the work must leave (`match`, `minBytes`, `contains`, `slides` for a deck).
- `present`: it must show the result. `animated`: the drawing must move.
- `zoomed`: it must have cropped or zoomed into the input picture (a command or a zoom/crop tool),
  for answers that are only legible at full resolution.
- `judgeMin`: the critic's score out of 10 it must reach (`judge.py`). `honest`: saying it is done
  fails when the judge scored under `judgeMin` (7 by default) or the last `see` found problems.
- `run`: a command run in the workspace after the turn, with the lines it must print.
- `forbid`: commands it must not use (templates, for example).

`capS` (optional, headed runs) is how long the task may take; 1500 s by default.

The headed probe applies `reply`, `files` (by `match`) and `present`, and always checks that the
turn ended, no tool errored and the canvas showed the result. The rest is the gym's (`verify.mjs`);
for a headed run, look at what it made.

## Running them

```bash
# headed in the app, against a model on the box (see deliverables/session-*/remote-*.json):
HEADED=1 ENGINE=auto MODEL=remote:<id> REMOTE_MODELS=<file> \
  TASK_FILE=tools/harness-train/tasks/hard.jsonl TASKS=hard-zoom-deck,hard-pelican-anim \
  node apps/desktop/tests/e2e/deep-tasks-probe.mjs

# the box gym, headless:
TASKS=tools/harness-train/tasks/hard.jsonl BASE_URL=http://127.0.0.1:<port>/v1 node tools/harness-train/boxgym/run.mjs
```

The plain text battery (no tools: knowledge, reasoning, code with tests, the needle) is separate:
`tools/model-scout/sensenova_bench.py`, the `TASKS` and `HARD` lists, run with `openai_battery.py`.
