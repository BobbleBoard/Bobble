# The 6-bit fast defaults, made by the app itself (2026-11-30)

The user asked on 2026-11-29: "yes 6 bit default". Spark-X2.6 4B and Nanbeige 4.2 3B now
default to a Q6_K that the Mac makes from the verified Q8 (catalog `madeFrom`), because
the publishers ship no such file.

## The digests, and why they name a build

| file | bytes | sha256 | made by |
|---|---|---|---|
| Spark-X2.6-4B-Q6_K.gguf | 3,379,172,864 | `1b534c60…dffb94` | upstream-b11756 (Spark's engine variant) |
| Nanbeige_Nanbeige4.2-3B-Q6_K.gguf | 3,424,947,360 | `3de9b992…c6a51e` | upstream-b11756 (its catalog `engineVariant`; the pinned b10603 makes the same bytes) |

What a make comes to depends on the quantizer's build. The weights don't change, but the
metadata does: the 2026-10-23 bench makes were 320 and 64 bytes bigger. So the catalog
records each digest under `madeFrom.made: { by, sha256 }` and gives the file no top-level
`sha256`. With a top-level one, the model manager's Verify would call a later engine's
make corrupt.

- **Same build:** a make has to match the recorded digest, or it is refused and nothing
  is kept.
- **Different build:** a make is taken unchecked. The source is sha-verified, and the
  build is pinned by its archive's digest.

## Run in the real app (headed, real library, `tests/e2e/made-quant-probe.mjs`)

Each 6-bit file was set aside first. The app's own Download (`llm:download-model`) then
made it again from the Q8 beside it, after which the model was started on its default
quant and timed by the server itself.

- **Spark-X2.6 4B:**
  - Made in 14.2 s, by `upstream-b11756`, so the recorded digest was checked. The new
    file was byte-identical to the one set aside.
  - Started on Q6_K in 3.1 s, from the made file, decoding 62.0 tok/s over 256 tokens.
    The bench on 2026-10-23 measured 64.5.
- **Nanbeige 4.2 3B, first run:**
  - Made byte-identical to the one set aside.
  - The Download step took 37 minutes, because the app's Download also fetched
    Nanbeige's missing MLX twin (`mlx-community/Nanbeige4.2-3B-OptiQ-4bit`, 3.1 GB) and
    its MLX DSpark drafter (1.6 GB) into the library. That is what the Download button
    does for this model; the probe didn't plan for it. Both are still in the library.
  - Its load was killed: at 01:20:34Z free memory fell from 71% to 9% within about 4 s.
    The freeze guard killed every model server, worker and probe script running. This
    was Nanbeige's own launch (see below), though another session's probe and a
    generation worker were running too.
- **Nanbeige 4.2 3B, re-runs:**
  - Made by the app in 12.7 s and 11.5 s with `upstream-b11756`, so the recorded digest
    was checked. Byte-identical each time; nothing fetched, since the MLX extras were
    already in place.
  - **The launch takes the Mac down every time.** At 01:27:59Z it went from 77% free to
    2% and the guard killed it. With the probe's app orphaned, the supervisor relaunched
    it three times, each down to 5–6%.
  - A capped diagnostic run recorded what is launched: llama.cpp b11756, the Q6_K,
    `-c 98304`, DSpark. The app's plan logged "88 KiB/token over 22 full layers → window
    98304, fits up to 98304; 14.7 GB free now". It reached 32% free in 2.3 s.
  - The probe's own cap (kill this app's servers under 40% free, then tell the app to
    stop) recorded the failure but couldn't undo the allocation: 8–12% free for a moment.

## Why Nanbeige over-asks (a bug in the context plan, for every quant)

Nanbeige's GGUF says `nanbeige.num_loops 2`: its 22 blocks run twice. A cache per pass
means 44 layers of KV. `kv-cost.ts` costs loops only in Dory's layout
(`layer_pattern` plus input/recurrent/output counts). A bare `num_loops` falls through to
the plain path, which counts the 22 layers once: 88 KiB a token where it is 176. At the
chosen 98,304-token window that is about 16.5 GB of KV, not 8.25, on top of 3.4 GB of
weights. This matches what the Mac saw.

The 8-bit file is planned the same way, so this predates the 6-bit change. Nanbeige is
not a tier pick (Spark is the fast default), but anyone who picks it gets this.

**Follow-up:** multiply by `<arch>.num_loops` when a looped model gives no layer pattern,
and re-run this probe with `ONLY=nanbeige4.2-3b`.

The first run's typed chat turn is dropped. The app routed it to the Balanced pick
("Getting ready") rather than the model just started, and the probe's wait returned
before any reply.
