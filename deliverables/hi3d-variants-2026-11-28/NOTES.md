# Hi3D on the Mac: where the artifacts came from (2026-11-28/29)

The user saw a lot of artifacts in Hi3D's output and asked for characters, vehicles and
complex objects, a close look at before → after, and whether anything remeshes the
mesh between TRELLIS and Hi3D.

## Answer

Something did: `hi3d_worker.make_watertight`, the "seal" that runs on TRELLIS's mesh
before Hi3D sees it. It was broken, and it caused the ring artifacts. It is rewritten
(packages/gen3d-engine/python/workers/hi3d_worker.py).

- **The old seal never filled anything.** It voxelised the mesh at 384 per side, ran
  `fill()` and then marching cubes on the binary grid. TRELLIS's surfaces have small
  openings, the fill leaked through them, and every surface came back as a hollow skin
  one voxel thick (seal-check/). Measured with rays through the middle:
  - a solid pear: 2 surface crossings before the seal, 4 after (0, 2, 205.5, 207 voxels);
  - a mug's wall, about 15 voxels thick: 8 crossings after, i.e. two separate skins with
    a gap between;
  - volume as a share of the bounding box: pear 1.3%, mug 2.1%, jeep 4.9%. The worker's
    "came back hollow" fallback only caught results under 2%, so the mug and jeep went
    to Hi3D as skins.
- **Hi3D drew the rings from that inner skin.** Round 1 (sheets/round1-mug.png): every
  sealed run has wood-grain rings over the mug, whatever the weights. The seal-off runs
  are clean. My first guess, that Hi3D reads only coarse occupancy so the seal could not
  matter, was wrong.
- **No seal at all is not the answer either.** Without one, thin open surfaces shred:
  - the jet's nose, canopy and fins (sheets/round1-jet.png);
  - the helicopter's rotor blades, which come out as combs (sheets/board-tank-heli.png).

  The CUDA box saw the same on 2026-11-22: holes punched through an unsealed pear.
- **The weights do not matter.** w8a8 (the app's choice on M5), int8 and fp16 are
  indistinguishable on all 8 subjects at 2× and 4× zoom. The port marks w8a8
  "experimental", but nothing here shows a cost. Times at 512 per subject: w8a8 19–124 s,
  int8 22–119 s, fp16 21–113 s. Peaks: w8a8 4.5–6.4 GB, int8 5.0–5.2 GB, fp16 6.1–6.8 GB.

## The new seal

The steps:

1. Voxelise the surface (384 per side).
2. Dilate it one voxel, which bridges TRELLIS's cracks.
3. Flood the outside from the grid's border (6-connected).
4. Take everything the flood did not reach as solid.
5. Run marching cubes over a lightly blurred copy of the solid (σ 0.7, level 0.5), so the
   surface has no voxel terraces.

Nothing is eroded back, so a thin sheet keeps about three voxels of thickness. The
surface sits about 1.5 voxels outside TRELLIS's (median); Hi3D's output is fitted back
onto the coarse bounding box anyway.

Measured on the same meshes (seal-check-v2/):

| subject | volume / bbox, old seal | volume / bbox, new seal |
|---|---|---|
| pear | 1.3% | 40% |
| mug | 2.1% | 26% (solid wall, cup open) |
| jeep | 4.9% | 16% (inner partitions gone) |
| jet | — | 4.4% (thin wings kept) |

Seal time: 1–13 s on CPU.

Round 2 (sheets/round2-*.png, sheets/board-seal2-six.png): Hi3D 512, w8a8, seed 0,
comparing the old seal, no seal and the new seal.

- **Mug:** the new seal is clean and smooth, like no seal; the rings are gone.
- **Jet:** the new seal is clean, with no shredding. The canopy and nose are a little
  lumpier than with the old seal.
- **Helicopter:** the rotor blades are solid with the new seal (slightly fattened). The
  old seal and no seal both made combs.
- **Tank:** no seal is sharpest. The new seal is slightly lumpy on the front of the
  turret, and the old seal dented it.
- **Soldier, watchtower, armoured car, destroyer:** the three settings look alike at this
  size. Hi3D's gain over TRELLIS is large on the soldier (TRELLIS's is a blob, Hi3D's has
  a helmet, vest pockets and a readable rifle) and on the watchtower roof.

Tests: tests/test_hi3d_handoff.py.

- A box with a one-voxel crack comes back solid. The old seal gave 0.0325 of 0.35 on the
  same crack.
- A zero-thickness sheet survives as a slab.
- An open-topped box keeps its cavity open.

## Inputs

Seven crops from tools/harness-train/docs/files/suite/urbanbattlegame.png and boatgame.png:
soldier, tank, jet, watchtower, helicopter, armoured car and destroyer
(sheets/game-crops.png). The 2026-11-22 mug is the control. TRELLIS.2 runs on MLX
(bf16) at 512.

The soldier's cut-out kept the street under it, so TRELLIS built a ground slab. That is
an input matter, not Hi3D's.

## Not done

- **Inkling full-pipeline test:** Inkling reads a gameplay screenshot, extracts the
  assets and builds them in 3D. It was blocked: the box was unreachable (Tailscale stopped
  on the Mac), and Strata had to stay up for other sessions until then.
- **Chat-made 3D:** `generate_3d` has no refine option, so the chat never runs Hi3D
  today. Chat jobs also default to 1024.

## Scripts

- scripts/variant_study.py + study.sh: round 1, all weights, seal on and off.
- scripts/seal2_round.sh: round 2.
- scripts/seal_check.py and seal_sections.py: before/after measurements and
  cross-sections.

Renders come from deliverables/hi3d-mac-2026-11-27/scripts/render_views.py (five sides,
plus 2× and 4× zoom).
