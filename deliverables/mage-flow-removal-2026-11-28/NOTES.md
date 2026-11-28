# Mage-Flow removed; pictures on Qwen-Image 2.1 (2026-11-28)

Code: commit 0e96fc9a (and eadd0c94 before the rebase). The 3D Image panel,
the text→3D picture hop and the harness's fallback image tools draw with
Qwen-Image 2.1 Turbo; edits use Qwen-Image 2.1. Mage-Flow's catalogue rows,
recommended family, recommender preference, labels, gates, migration cases,
its env provisioning and its wheel are gone.

## Side by side (`sheet-generate-edit.png`)

M5 Pro, 24 GB, 1024², seed 7, `--low-ram`, model load included. Peak = the
process tree's physical footprint.

| job | model | quant | seconds | peak |
|---|---|---|---|---|
| generate | Mage-Flow Turbo (removed) | 8-bit (`-q 8`) | 14.9 | 14.5 GB |
| generate | Qwen-Image 2.1 Turbo (the app's row, OsaurusAI) | 4-bit | 38.6 | 5.8 GB |
| generate | Qwen-Image 2.1 Turbo te8 (built here) | DiT 4-bit, encoder 8-bit | 37.6 | 5.9 GB |
| edit "make the robot body bright blue" | Mage-Flow-Edit Turbo (removed) | 8-bit | 60.1 | 14.9 GB |
| edit, same | Qwen-Image 2.1 | DiT 4-bit, encoder 8-bit, 24 steps | 121.3 | 11.8 GB |

By eye: all three generations are clean, on-brief toy robots. Both edits keep
the robot exactly and change only the body; Qwen-Image 2.1's blue is the
brighter, closer to "bright blue". Mage-Flow was 2.6x faster to generate and
2x faster to edit, at ~2.5x the memory.

## Text → 3D (`sheet-text-to-3d.png`)

Each robot picture through TRELLIS.2 at 512, textured, seven views:

| picture from | total | geometry | texture |
|---|---|---|---|
| Mage-Flow Turbo | 81.5 s | 58.8 s, 14.9 GB | 22.5 s, 3.8 GB |
| Qwen-Image 2.1 Turbo | 88.2 s | 65.9 s, 15.1 GB | 22.2 s, 4.0 GB |

By eye both are clean, complete models from every side; the Qwen robot keeps
its jointed limbs and visor. Both share two faults that are not the picture's:
the yellow body bakes salmon, and dark specks show at 4x — a colour shift and
speckle in the bake (a follow-up, not this change).

## Left on disk — for deletion only on the user's yes

| path | size |
|---|---|
| `~/Bobble/Models/Image/Generation/microsoft__mage-flow-turbo` | 16 GB |
| `~/Bobble/Models/Image/Editing/microsoft__mage-flow-edit-turbo` | 16 GB |
| `~/.cache/bobble/gen3d/src/mflux` (Mage-Flow's env) | 1.1 GB |

The hub entries `models--microsoft--Mage-Flow-Turbo` and
`models--microsoft--Mage-Flow-Edit-Turbo` are links into the two folders
above (0 bytes of their own). About 33 GB in all.
