# Engine bake-off — Qwen-Image 2.1 and LTX-2.5 (2026-11-28)

M5 Pro, 24 GB. Rule (the user): speed over a slight quality loss, unless the
loss is detrimental; the engine must work across Apple Silicon (M4/M5), run
locally, and a GPL engine only as a separate process. Peak = the process tree's
physical footprint (Activity Monitor's figure), sampled at 10 Hz.

## Qwen-Image 2.1

Baseline (the app today): mflux 0.24, DiT 4-bit + Qwen3-VL encoder 8-bit,
`--low-ram`, 1024×1024.

| engine | build / quant | steps | seconds per 1024² | peak | install | licence | verdict |
|---|---|---|---|---|---|---|---|
| mflux (baseline, default) | DiT 4-bit, encoder 8-bit | 24 | 111.6 (median of 13, load included) | 8.0 GB | in the app | MIT (engine), Qwen research licence (weights) | keep |
| mflux (baseline, Turbo) | 4-bit (te8: encoder 8-bit) | 8 | 38–41 (median of 13, load included) | 6.0–6.5 GB | in the app | as above | keep |
| stable-diffusion.cpp 3b0426f (Metal) | DiT Q4_K / Turbo Q4_K_M, encoder Qwen3-VL-8B Q8_0 | 24 / 8 | sampling alone 276 s (24 steps) / 98 s (8 steps); + ~13 s load | ran the Mac to 5% free; 4 of 6 runs failed allocating the encoder's workspace | 40 MB binary + 17 GB GGUFs | MIT | slower, heavier — no |
| Draw Things CLI / gRPCServerCLI | community Turbo 8-bit only | — | not run | — | separate download | GPL-3 + "no deep integration" | ruled out |
| toxicdog/Qwen-Image-2.1-MLX | DiT q4 + encoder q4 (MLX) | — | not run | — | 10.7 GB | Qwen research | see below |
| devin-lai/Qwen-Image-2.1-Coreml | fp16 only | 40 | 221–250 s (their M5 32 GB figure) | — | 14.7 GB, no encoder | Qwen research | ruled out |
| rapid-mlx `/v1/images` | — | — | not run | — | | Apache-2.0 | not checked |

Why not run:
- **Draw Things.** Its README forbids a client from bundling the server or
  "facilitating the automatic download of the server" — Bobble's one-click
  engine install is exactly that. Its catalogue has only a community 8-bit
  Turbo for 2.1 (no base, no 4-bit, no LTX-2.5).
- **Core ML.** fp16 only (14.1 GB transformer), 1024² only, 64 prompt tokens,
  no editing, and its own published M5 figure is 5.4–6.0 s per step — slower
  than the baseline's ~4 s per step at 4-bit.
- **rapid-mlx.** Its video side serves LTX-2.3 and Wan, not LTX-2.5; whether its
  image side serves Qwen-Image 2.1 was not established (the part of its README
  that lists image models was not read). Not run.
- **toxicdog MLX.** The same MLX kernels as mflux with a 4-bit encoder (mflux's
  4-bit-encoder builds spelled worse in the words test, which is why the app
  keeps the encoder at 8 bits).

## LTX-2.5

Baseline (the app today): ComfyUI, Q2_K GGUF + int8 Gemma-4-12B encoder,
195 s for 640×352×49, ~16 GB peak.

Not measured tonight: LTX-2.5 is not on this Mac (only LTX-Video 0.9.6), and
the disk has 47 GB free. The baseline weights plus dgrauet/ltx-2-mlx's 4-bit
pack (47 GB) need the 30 GB Turbo staging copy and the 32 GB of Mage-Flow
cleared first — both wait on the user's yes.

- stable-diffusion.cpp supports LTX-2.5 (`-M vid_gen`); its Gemma encoder
  has no pre-quantised file (convert with `sd-cli -M convert --type q8_0`).
- rapid-mlx serves LTX-2.3 and Wan 2.x, not LTX-2.5.
- mlx-community/ltx-2.5-mlx and dgrauet/ltx-2-mlx: MLX packs, 47 GB+ at 4-bit.

## stable-diffusion.cpp, by eye (`sdcpp-vs-mflux.png`)

Same prompts and seeds (the engines' random numbers differ, so the pictures
do too). Turbo: the sign reads BOBBLE (plus a stray "COBBLE" sign in a
window). Default: the cover reads "QUIET THE FOREST" — the words out of
order. Comparable quality; nothing that pays for 2.5x the time.

## Recommendations

- **Qwen-Image 2.1: keep mflux.** stable-diffusion.cpp is ~2.5x slower per
  picture (Turbo sampling alone 98 s against mflux's whole 38–41 s draw;
  default 276 s against 112 s) and heavier: with every part on the GPU at
  1024² it ran a 24 GB Mac out of memory. Draw Things is ruled out by its
  terms, Core ML by its own published speed (fp16 only, ~5.7 s/step on an M5).
- **LTX-2.5: not measured.** No LTX-2.5 weights on this Mac and 47 GB of disk
  free. Its candidates (stable-diffusion.cpp `vid_gen`, the MLX packs) need the
  Turbo staging copy (30 GB) and Mage-Flow (33 GB) cleared first — on the
  user's yes. rapid-mlx does not serve LTX-2.5.
