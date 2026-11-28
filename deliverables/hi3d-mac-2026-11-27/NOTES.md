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

## 512, by object (`low`)

| object | TRELLIS alone | chain (TRELLIS → Hi3D → texture) | Hi3D step | texture path |
|---|---|---|---|---|
| fox | 67.5 s, 15.7 GB | 124.5 s, 14.4 GB | 18 s, 4.5 GB (seal came back hollow → refined the original) | painted from the picture |
| pear | 247.9 s*, 15.8 GB | Hi3D 42 s, 5.5 GB; texture killed (1.5x over budget, before the fallback) | | rerun queued |
| jeep | killed (GPU timeout under a guard pause, then killed) | 458 s*, 16.3 GB | 103 s, 6.5 GB (sealed, watertight) | TRELLIS's colours (5.0x over budget) |
| mug | killed twice in its 4096² bake | geometry + Hi3D ran (98 s, 6.3 GB); texture refused (4.1x) | | rerun queued with the fallback |

\* includes time paused by the memory guard.

## By eye (`sheets/`, clay and textured, seven views incl. 2x and 4x zoom)

- **Pear:** Hi3D clears TRELLIS's specks of tiny pits and keeps the dimpled
  skin — cleaner at 2x/4x. Modest gain.
- **Jeep:** nearly identical; the gun barrel is rounder and cleaner at 4x.
  The fallback texture (TRELLIS's colours on the refined surface) is clean.
- **Fox:** TRELLIS makes this picture as flat sheets at 512; Hi3D cannot fix
  shape and adds ridged striping to the sheets; its texture is smeared. Worse.
- **Mug:** pending the rerun.

At 512 on a 24 GB Mac, Hi3D is a surface cleanup, not a shape fix, for 1.5–3x
the time. 1024 chains: queued.

## TRELLIS flow DiTs at 8 and 4 bits (`PI_GEN3D_DIT_BITS`) — not used

Same fox at 512, traced: live MLX memory after decode 10.21 GB (8-bit) and
10.19 GB (4-bit) against 10.26 GB (bf16) — no saving (why was not traced
further) — and the run took 44.7 s and 42.7 s
against 37.2 s. Nothing gained; left off.

## Pending in this batch

1024 chains (fox, pear), mug and pear reruns, the headed in-app run.
