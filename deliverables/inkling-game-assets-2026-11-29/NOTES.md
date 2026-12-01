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

## The memory guard stopping a low 3D job, and d1 restarting (later the same day)

**Two findings from the memory-wait run.**

- **The guard stopped the low 3D job twice with Spark 4B loaded.**
  - **Admission:** the job went in on its measured peak (8.4 GB) at a level of 50%, beside the idle 4B. A measured peak gets no reserve, so "fits" meant nothing was left over.
  - **What followed:** its own peak took the level to 17–24% under "warn". The job was paused and resumed every two seconds.
  - **First stop:** "swapping hard (81023 pages/s) with 19% of memory free".
  - **Second stop:** "critical memory pressure".
  - **Control:** the same job with the chat model parked finished.
  - **Verdict:** the guard was right and the admission was wrong.
- **d1-2B restarted around jobs.**
  - A picture's door stopped it, and the reviewer's question on the model's next command started it again seconds later. It came up eight times in the Inkling run's hour, twice while a picture was held for memory.
  - The 3D door never let it go.

**The fixes.**

- **Admission.** A measured peak must now leave the guardian's level above its pause line (25%) at the peak. Otherwise the job waits, and the chat model is parked for it.
- **d1.** It is parked at a job's door until 10 s after the last job ends and the guardian is calm, with a 5-minute cap. Questions meanwhile get "held", and the reviewer's regex rules stand.

**Headed re-runs** (Spark 4B, "a green army tank", low):

| run | admitted on | job | lowest level in the job | stops | d1 starts |
|---|---|---|---|---|---|
| 1 | chat parked; 11.3 GB available, 72% → about 37% at the peak | 4 min 07 s | 42% (calm) | 0 | 1 (10 s after the job) |
| 2 | chat parked; 10.5 GB available, 74% → about 39% at the peak | 4 min 00 s | 36% (brief holds on swap bursts, no pause) | 0 | 0 (no reviewed command) |

- **The worker's own peak** (`phys_footprint_peak`) was 8.58 GB, which matches the 8.4 GB it is admitted on.
- **The tanks** (`park-check/`, five sides plus 2× and 4× zoom) are whole: one piece each, 290K and 296K faces. Small hatch parts crumple at 4×, the 512 limit.
- **Run 1 was killed 12 minutes after its job.** The freeze guard ended it at 74k swap pages/s: a probe from another session started beside it while Spark 4B was reading the 48 MB glb with Python.
- **Run 2's turn was ended 3 s after its job finished.** The harness called `job wait 2` "stuck repeating the same tool call (3×)". The model then said nothing was made, because the job's last output line was still the "Waiting for memory" note.

## The speckled preview: winding, not tearing (2026-11-29 evening, 11-30)

**The report.** The user opened a chat-made tank while its job ran and saw the first
stage, the untextured preview, as a white tank covered in grey triangles. They thought
it was the tearing coming back.

**The cause.** TRELLIS's surface comes out with neighbouring faces wound opposite ways,
and our port of its `to_glb` skipped the last step, `unify_face_orientations`. Both 3D
viewers (the chat's card and large view, and the studio) draw both sides and light each
triangle with its vertex normals. A triangle whose winding fights those normals shades
dark, wherever the camera is. On a file with no normals of its own (the preview and
`geometry.glb`), three.js averages them per vertex, so every flipped face darkens.

**The fix** (eaa452fe). `_meshclean.unify_orientations`: one parity per edge that exactly
two faces share, a spanning tree over each piece, each piece turned to face out. It runs
at the end of every clean-up and after the preview's decimation. It takes 0.3 s on 300K
faces and 7.6 s on 3.1M.

**Before and after, the same files** (`scripts/orient_check.py --fix` applies the fix to
the run's own files):

| stage | faces | shared edge pairs wound the same way, before → after | surface shaded against its winding, before → after |
|---|---|---|---|
| preview (`geometry-preview.glb`) | 200,050 | 17.80% → 4.60% | 4.84% → 1.87% |
| model (`model.glb`, textured) | 289,795 | 14.99% → 3.09% | 0% → 0% |
| geometry (`geometry.glb`) | 3,146,836 | 9.42% → 2.38% | 4.32% → 0.67% |

- **Pairs** counts every pair of faces on a shared edge, including edges three or more
  faces meet on (any of those has a wrong pair whatever is done). Over edges exactly
  two faces share, the preview goes 16.0% → 1.8%.
- **Against** is what the viewer actually shades dark (`apps/desktop/tests/e2e/glb-shading.mjs`).
- **The model never speckled.** Its file gives every triangle its own three vertices
  (869K vertices for 290K faces) and its own normals, so no normal is shared across a
  flipped edge. It looks the same before and after, in Grey, Clay and Textured.

**Pictures** (`speckle/`): every stage before | after in each viewer:

- `card-before-after.png`: the chat card in Grey (preview, model, geometry) and the
  preview in Color.
- `large-view-before-after.png`: the card's large view in Grey.
- `studio-before-after.png`: the studio in Clay (where the user's screenshot was taken)
  and the model Textured.

**What I see.** The preview and the geometry are speckled all over before. After, they
are smooth: the barrel and the turret dome are clean. Two things remain:

- **Seams.** A few thin dark lines are left on the glacis, around the turret ring and
  along the track covers. They run where pieces meet across edges three or more faces
  share, or round a knot that cannot be wound one way. That is the 1.87% left on the
  preview. The seam split below, measured on the raw preview unified again (1.71%),
  leaves 0.35%.
- **A real hole.** There is one at the left front fender, the same in every picture.

**The preview's Color view hid it.** The preview has no material, so the viewer uses
glTF's default: white, fully metallic. Lit by reflections only, it looked clean before
the fix, and the seams show more after it. The user saw the studio's Clay.

**The seams, split (554c1f04; pictures 11-30).** A vertex on a seam that no winding
closes gets one normal from faces that face opposite ways, and that normal fights half
of them. `_meshclean.split_shading_seams` gives each side of such a seam its own copy
of the vertex. It walks each vertex's fan of faces and crosses only edges that exactly
two faces share and that agree in direction. The preview is the only file that gets
it: `geometry.glb` stays welded for the stages after it. A mesh under the preview
budget used to get no preview at all, so the viewer showed `geometry.glb`, seams and
all. It now gets a split copy too.

| tank preview, 200,050 faces | vertices | surface shaded against its winding | faces with any corner against |
|---|---|---|---|
| unified only | 97,336 | 1.71% | 3.92% |
| unified + seam split | 125,750 (+28,414) | 0.35% | 1.17% |

Open edges (5.5%), edges on 3+ faces (3.26%) and pieces (28) do not change: the split
moves no surface. The pictures (`speckle/`):

- `seam-split-studio.png`: the studio's Clay, whole tank and 2x on the glacis and
  turret.
- `seam-split-card-large.png`: the chat card in Grey on the light theme, and its large
  view.

**What I see.** The grey cracks across the glacis, round the turret ring and over the
dome are gone in every viewer. Where a seam was cut, a faint crease is left at 2x, a
step in shade rather than a dark line. The hole at the left front fender is real
geometry, the same before and after. The rough patches on the turret roof and along
the track covers are the surface itself.

**The card's ground (11-30).** On the light theme in Grey, the card showed the
near-white clay on a white card: "white on white with a pale grid". The studio shows
the same clay under the same lights on a tinted backdrop, with the key light casting
a soft shadow on a catcher. The card now has both:

- `.pd-media-model` carries the studio viewport's radial backdrop.
- `ModelSurface` adds the key's shadow on a `ShadowMaterial` disc at opacity 0.28 (the
  studio's is 0.3). The shadow map is drawn when the model lands and while Explode
  moves the parts, not every frame.

See `card-ground-before-after.png`, the same file before and after. The tank now sits
on a shadow against a grey field instead of floating on white. The clay is still a
light object; it reads by its outline and its shadow, as it does in the studio.

**The stage probe's speckle score was wrong.** It scored
0.32 speckled and 0.30 fixed on the light card, so it could not tell them apart. Its
calibration (0.24 vs 0.05–0.12) came from dark cards. Grid lines, panel lines and the
leftover seams all jump pixel to pixel too. Its verdict now comes from the file.
`deep-tasks-probe.mjs` with `STAGES=1` reads every 3D stage's `.glb` through
`judgeModelFile`:

- **Speckled:** more than 3% of the surface is shaded against its winding. Every file
  made before the fix read 4.3–10.1%, and the same files after it read 0–1.87%.
- **Torn**, finished models only: more than 0.5% of a model's edges have three or more
  faces on them. The pieces are joined across edges exactly two faces share, as
  trimesh's `face_adjacency` joins them, and are welded at one step in a million of
  the model's size. That reproduces this file's own counts:

  | asset | torn bake (old decimation): edges on 3+ faces, pieces | cleaned: edges on 3+ faces, pieces |
  |---|---|---|
  | tank | 8.07%, 14,020 | 0%, 1,247 |
  | soldier | 1.35%, 1,505 | 0%, 273 |
  | armoured car | 1.50%, 2,706 | 0%, 274 |
  | helicopter | 3.04%, 3,078 | 0%, 656 |
  | fighting vehicle | 2.79%, 5,158 | 0%, 363 |

  Every finished model since reads 0%: this tank, the 768 tank and the 1024 soldier.
  - Piece counts alone overlap. The 768 tank's model has 2,274 pieces, more than the
    torn soldier's 1,505.
  - Open edges run the wrong way. The cleaned tank has 9.30% and the torn one 4.72%.
  - The preview is not judged torn. It is TRELLIS's raw surface by design, at
    0.5–4.5% on 3+-face edges with 4–58 pieces.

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
