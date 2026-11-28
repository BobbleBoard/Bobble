# Hi3D on the Mac — TRELLIS.2 → Hi3D refine → texture (2026-11-28)

M5 Pro, 24 GB. Hi3D v1.0 MLX (devin-lai), **w8a8** on M5 (int8 on M1–M4),
picked by chip. TRELLIS.2 on MLX (bf16 flow models). Every run goes through
the engine's real job runner (`scripts/bench_chain.py`), cold workers, the
memory guard on. Peak = the process tree's physical footprint (Activity
Monitor's figure), sampled at 10 Hz, per stage.

## Memory — what had to change before any chain finished

The first runs were all killed by the memory guard. Traced per step
(`scripts/trellis_memtrace.py`, `scripts/cutout_mem.py`):

| where | before | after | change |
|---|---|---|---|
| TRELLIS cut-out (BiRefNet) | CPU fp32, 7.1 s, 8.3 GB held after | MPS, 1.3 s, 2.2 GB held | same matte (max alpha diff 1/255) |
| TRELLIS geometry 512 (fox) | 19.3 GB, 63–92 s | ~13.5–14.3 GB, 37 s | MLX cache emptied per step; decoders under a 1 GB cache |
| texture from the picture | killed at 21.4 GB | 14.35 GB | pipeline released before the bake; bake sampled in 1M-texel chunks |
| plain TRELLIS bake (mug) | killed past 16 GB | (rerun queued) | MLX models released before the bake |
| surface over the paint budget | refused / swapped and killed | TRELLIS's own colours baked onto the refined surface | `--keep-colours` + fallback |

Not the cause: the unused 1024 flow models (MLX loads lazily; a commit that
dropped them changed nothing and was reverted). A whole-run MLX cache limit
was measured and slows the samplers (sparse structure 24 s → 41 s at 0 GB).

## Runs, after the memory work (cold workers, model loads included)

| object | size | TRELLIS alone | chain: TRELLIS → Hi3D → texture | Hi3D step | texture path |
|---|---|---|---|---|---|
| fox | 512 | 67.5 s, 15.7 GB* | 124.5 s, 14.4 GB* | 18 s, 4.5 GB (seal came back hollow → refined as made) | painted from the picture |
| pear | 512 | 247.9 s†, 15.8 GB* | 183.2 s, geometry 8.4 GB, texture 11.4 GB | 47 s, 5.5 GB | TRELLIS's colours (1.5x over budget) |
| jeep | 512 | killed (GPU timeout under a guard pause)* | 458 s†, 16.3 GB* | 103 s, 6.5 GB (sealed) | TRELLIS's colours (5.0x) |
| mug | 512 | 121.8 s, geometry 8.4 GB, texture 4.7 GB | 362.7 s, 11.4 GB | 93 s, 6.4 GB (sealed) | TRELLIS's colours (4.1x); unwrap hit the 120 s limit → per-triangle atlas |
| fox | 1024 cascade | — | 291.5 s, 21.8 GB* | 47 s, 5.5 GB | TRELLIS's colours (1.5x) |
| pear | 1024 cascade | — | 523.0 s, geometry 15.2 GB | 233 s, 6.5 GB (two passes) | TRELLIS's colours (6.0x) |

\* measured before the later memory fixes (model drops, cascade cap); the
pear and mug rows are after them. † includes time paused by the memory guard.

## By eye (`sheets/`, clay and textured, seven views incl. 2x and 4x zoom)

- **Pear (512, 1024):** Hi3D clears TRELLIS's specks of tiny pits and keeps
  the dimpled skin. A small gain.
- **Jeep:** nearly identical; the gun barrel rounder at 4x.
- **Fox (512, 1024):** TRELLIS makes this picture as flat sheets on the Mac at
  both sizes; Hi3D adds ridged striping to the sheets. Worse.
- **Mug:** ruined — the sealed surface comes back covered in contour-line
  ridges (wood grain), and the texture follows them. TRELLIS alone is a clean
  blue mug.

**Verdict:** a surface cleanup on smooth organic shapes, neutral on hard
surfaces, harmful on thin and hollow ones, for 1.5–3x the time (and at 1024
the picture almost never fits the paint budget, so the chain falls back to
TRELLIS's colours anyway). **Refine is therefore opt-in (off by default)** in
the 3D workspace and in the main process; one click turns it on per model.

## TRELLIS flow DiTs at 8 and 4 bits (`PI_GEN3D_DIT_BITS`) — not used

Same fox at 512, traced: live MLX memory after decode 10.21 GB (8-bit) and
10.19 GB (4-bit) against 10.26 GB (bf16) — no saving (why was not traced
further) — and the run took 44.7 s and 42.7 s
against 37.2 s. Nothing gained; left off.

## Memory, the later fixes

- Every MLX model is dropped once its step is done (flow models, the image
  encoder after conditioning, everything after `run`); a served worker
  reloads them (~6 s). Pear at 1024: 20.4 GB → step peaks of 11.8 GB.
- The 1024 shape cascade runs under a 2 GB MLX cache (it reached 17.5 GB
  inside the step): pear 1024 geometry peak 15.2 GB, end to end.
- The unwrap runs under a 120 s limit, then a per-triangle atlas (the refined
  mug hung xatlas for 17 minutes).

## In the app (headed, 2026-11-28)

`apps/desktop/tests/e2e/gen-models-headed-probe.mjs`, the real cache, the
window shown and never focused. The Bobble 3D workspace took the pear at its
defaults (1024, PBR, Refine) and the app's memory admission refused to start
it: "needs about 19.4 GB and only 11.3 GB is available (keeping 4 GB for
you)". With nothing of this batch running the Mac had ~12 GB free plus 3.7 GB
inactive, and the app itself had started its chat model. The engine's
estimate for medium (16 GB plus the margin) matches the measured 1024 peak
(15.2 GB), so the estimate is right and the chain needs a quieter machine —
or a looser reserve, which is the user's policy, not changed here. The same
run's image (Qwen-Image 2.1 Turbo, the BOBBLE sign, 45 s) and speech (the
built-in voice) passed.
