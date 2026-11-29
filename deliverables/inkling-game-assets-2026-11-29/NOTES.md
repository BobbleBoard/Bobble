# Inkling builds a game's assets, and why the 3D came out torn (2026-11-29)

The user's idea: give Inkling a generated gameplay screenshot
(tools/harness-train/docs/files/suite/urbanbattlegame.png). It should pull out the
assets, model each one in 3D and put them together in one scene. The user also wanted
a close look at every 3D stage. Then, watching the run: "3d generate pipeline took >10
minutes … in each of the models there's something going seriously wrong, they seem like
they've been torn apart … possibly retopo", and "something's wrong with trellis it
should be better than that".

## The run

- **Setup:** Inkling 2 Mini (UD-Q4_K_XL, served by maya on the Linux box's 3090 Ti,
  184K context), headed in the app on the Mac. TRELLIS.2 ran locally (MLX, bf16).
- **Outcome:** the turn hit its 60-minute cap after 78 tool calls.
  - Inkling made five models: soldier, tank, armoured car, infantry fighting vehicle and
    helicopter.
  - It wrote a three.js scene page, served it, checked it by screenshot and patched it
    twice.
  - It never presented the scene.
- **First model:** refused for memory. The installed Bobble had been opened with
  SenseNova 9B, which left 3.9 GB of the 8.4 GB the job needs.
- **Armoured car:** its picture waited 10 minutes "for memory" (memoryAvailable 22–33%).
  - For five minutes, the previous model's warm TRELLIS worker (~3 GB plus GPU buffers)
    held the room until its 300-second idle timer.
  - After that, GPU memory held by the app's own browser rendering Inkling's scene kept
    the room short.

## No retopo, three real causes

**The steps.** The chain is: picture → cut-out → TRELLIS geometry (`geometry.glb`) →
bake (one quadric decimation to 300K faces → UV unwrap → texture) → `model.glb`. No
retopo step runs. The sheets in `stages/` show each step from five sides plus 2× and 4×
zoom.

**1. The chat made everything at 512.** `generate_3d` defaulted to "low" (TRELLIS 512)
in the chat since 2026-09-18. 512 has about a quarter of 1024's surface. The soldier
came out at 780K faces; from the same cut-out and seed, 1024 gives:

- 3,230,368 faces on the Mac (MLX, bf16);
- 3,494,654 faces on CUDA (the box, the reference code).

At 512 the rifle barrel floats free (`versus/sheet-soldier.png`).

**2. TRELLIS.2's own hole fill never runs on the Mac.**

- The reference decode calls `fill_holes` through cumesh. The Mac has no cumesh (its
  Metal port needs a full Xcode to build).
- The fallback is `trimesh.repair.fill_holes` on an unwelded mesh, which fills nothing.
- `geometry.glb` carries thousands of hole loops: 3,484 on the soldier, 15,794 on the tank
  and 6,961 on the armoured car. About 95% are under the reference's 0.03 fill size.
- They show as black pinholes at 4× zoom.

**3. The bake's decimation shattered the mesh.** One quadric pass straight to 300K faces,
on a surface with open holes and non-manifold edges, gave these pieces (welded by
position):

| asset | TRELLIS's own surface | after the old bake decimation |
|---|---|---|
| tank | 4 | 14,020 |
| soldier | 12 | 1,505 |
| armoured car | 4 | 2,706 |

On the tank every triangle was also its own UV island (the unwrap fell back to a
per-triangle atlas).

**The MLX port itself is faithful.** It decodes the same number of faces as CUDA
(`scripts/stage_counts.py`).

## Fixes

- **The reference clean-up, on the CPU** (`workers/_meshclean.py`, in every bake path).
  The order follows TRELLIS.2's `to_glb`:
  1. Fill holes under a 0.03 perimeter. Where holes touch at a vertex, the vertex is split
     per face fan first so the hole can be traced.
  2. Decimate to 3× the target.
  3. Tidy: drop duplicate faces, mend non-manifold edges, drop specks, fill holes again.
  4. Decimate to the target.
  5. Tidy again.

  Measured on the same TRELLIS surfaces (`clean-ab2/`):

  | asset | pieces before | pieces after | largest piece's share after | holes mended |
  |---|---|---|---|---|
  | soldier | 1,505 | 273 | 99.5% | 1.9K |
  | tank | 14,020 | 1,247 | — | 6.6K |
  | armoured car | 2,706 | 274 | — | — |
  | fighting vehicle | 5,158 | 363 | 99.5% | — |
  | helicopter | 3,078 | 656 | 89.8% (was 59.8%) | — |

  Non-manifold edges drop to 9 or fewer. Mended holes range from 1.9K to 6.6K per asset.
  It costs 7–12 s of CPU per model.
- **The chat defaults to medium where there is room for it**: 32 GB or more. On a
  24 GB Mac it stays low, now cleaned as above.
  - **Medium's own peak:** 12.05 GB, its process tree measured each second (the soldier,
    1024, 5,361 tokens).
  - **The app's guard refused medium** in a headed chat with the usual apps open: "needs
    about 15.2 GB and only 7.8 GB is available".
  - **Run outside the app:** the freeze guard killed two of four 1024 runs at macOS's
    memory warning. The soldier at 10:24 and the tank at 768 finished; the tank at 1024
    and the soldier at 11:08 were killed.
  - **So 1024 on 24 GB needs a smaller footprint first.** The next thing to test is the
    flow models at 8 bit (`PI_GEN3D_DIT_BITS=8`), which halves ~5 GB of weights.
- **A token budget for the 1024 cascade.** Upstream never lowers 1024 for a big subject.
  On this 24 GB Mac:
  - the soldier (5,361 tokens) ran at full 1024 with memory at 23% available;
  - the tank (about 12.4K tokens) took it to 15%, swapped at 78K pages/s and was killed
    by the memory guard.

  Over a budget of 8,000 tokens (24 GB, measured; other sizes scaled, not measured), the
  cascade now steps down to 896 → 768 → 640. The tank ran at 768 (6,823 tokens): 5.6M
  faces of geometry, about 4 minutes in all, 16% available at the low point, no swap. The
  soldier stays at full 1024: 3.2M faces, 170 s.
- **A held picture no longer waits behind an idle warm 3D worker.** Before a heavy
  picture, the app asks the engine to release it (`/release-warm`, idle only). On MLX the
  reload costs seconds.
- **Right-drag pans the card.** The orbit centre is leashed to the model's box
  (`card-pan/pan-strip.png`).
- **A chat model served by another computer** is no longer asked to park every 5 s while
  a job is held.

## Result

`versus/sheet-soldier.png`, same cut-out, same seed:

- **Chat today (512):** torn rifle and pinholes.
- **Fixed pipeline (1024):** the soldier is whole, with sunglasses, straps and pouches. It
  matches the CUDA reference demo export.
- **Colour:** our green is a shade lighter. We baked "color" and the demo bakes PBR, so
  that is not a like-for-like colour comparison.

## Not done

- Hi3D before/after on the new 1024 outputs (`scripts/chat_jobs_hi3d.sh` is ready).
- A headed re-run on the new build ran with a local Spark 4B. It showed the chat model
  being paused for the picture and the 3D job, and medium being refused for memory (as
  above). It was stopped there, before the low-default change.
- 1024 on 24 GB: the 8-bit flow-model test (quality at 2x/4x zoom, process-tree peak).
- Smaller findings in the harness:
  - a job "waiting for memory" says so on its card, but not to the model;
  - a deliberate `sleep 120` is moved to the background as "may be stuck";
  - `pwd` answers ".";
  - a "NO TOOLS" warning is logged at launch for a pi that the model switch replaced
    straight away.

## Scripts

All in `scripts/`:

- `stage_stats.py`, `weld_check.py`, `hole_census.py`: mesh health per stage.
- `decimate_ab.py`, `clean_ab.py`: decimation A/B.
- `token_estimate.py`: 1024 tokens from a mesh, within 2% of measured.
- `stage_counts.py`, `box_trellis_compare.py`: Mac vs CUDA per stage.
- `gen_jobs.py`: generate through the app's own job runner.
- `chat_jobs_hi3d.sh`: Hi3D on the chat's jobs.

Clay and textured renders come from `deliverables/hi3d-mac-2026-11-27/scripts/`. The
meshes themselves (~1.2 GB) are kept out of git.
