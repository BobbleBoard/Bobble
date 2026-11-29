"""What does hi3d_worker's seal do to a TRELLIS mesh? Before vs after, measured.

    python seal_check.py WORKERS_DIR OUT_DIR NAME=geometry.glb [NAME=geometry.glb ...]

Runs `make_watertight` exactly as the refine stage does (voxelise at 384 per
side, fill, marching cubes) and writes OUT_DIR/<name>-trellis.glb and
<name>-sealed.glb for rendering, plus OUT_DIR/seal-check.json:

  faces / parts / watertight   before and after
  pitch                        the seal's voxel size (largest extent / 384)
  removed                      share of the ORIGINAL surface farther than 2
                               pitches from the sealed one — surface the seal
                               dropped (inner walls, specks, thin features)
  added                        share of the SEALED surface farther than 2
                               pitches from the original — surface the seal
                               made up (capped holes, bridged gaps, sheet
                               thickness)
  median / p95 offset          of the surface that survives, in pitches
  occupancy64                  the thing Hi3D actually reads: surface voxels on
                               a 64-cell grid, before vs after, and how many
                               differ (Jaccard)

Distances are to the nearest VERTEX of a dense sample of the other surface,
so they read up to ~half a pitch high; that is below the 2-pitch line.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
import trimesh
from scipy.spatial import cKDTree

WORKERS, OUT = sys.argv[1], Path(sys.argv[2])
sys.path.insert(0, WORKERS)
import hi3d_worker as hw  # noqa: E402

OUT.mkdir(parents=True, exist_ok=True)
SAMPLES = 300_000


def parts(m: trimesh.Trimesh) -> tuple[int, float]:
    comps = trimesh.graph.connected_components(m.face_adjacency, nodes=np.arange(len(m.faces)), min_len=1)
    sizes = sorted((len(c) for c in comps), reverse=True)
    return len(sizes), (sizes[0] / max(1, len(m.faces))) if sizes else 0.0


def occupancy(m: trimesh.Trimesh, lo, hi, n: int = 64) -> set:
    pts, _ = trimesh.sample.sample_surface(m, 400_000, seed=1)
    idx = np.floor((pts - lo) / (hi - lo).max() * (n - 1e-6)).astype(int)
    return set(map(tuple, idx))


report = {}
for arg in sys.argv[3:]:
    name, path = arg.split("=", 1)
    coarse = hw.load_mesh(Path(path))
    t0 = time.perf_counter()
    sealed = hw.make_watertight(coarse)
    secs = time.perf_counter() - t0
    coarse.export(OUT / f"{name}-trellis.glb")
    sealed.export(OUT / f"{name}-sealed.glb")
    pitch = float(np.max(coarse.extents)) / hw.WATERTIGHT_RES

    a, _ = trimesh.sample.sample_surface(coarse, SAMPLES, seed=0)
    b, _ = trimesh.sample.sample_surface(sealed, SAMPLES, seed=0)
    d_ab, _ = cKDTree(b).query(a)  # original → sealed
    d_ba, _ = cKDTree(a).query(b)  # sealed → original
    kept = d_ab[d_ab <= 2 * pitch]
    lo = np.minimum(coarse.bounds[0], sealed.bounds[0])
    hi = np.maximum(coarse.bounds[1], sealed.bounds[1])
    oa, ob = occupancy(coarse, lo, hi), occupancy(sealed, lo, hi)
    pa, pb = parts(coarse), parts(sealed)
    r = {
        "seconds": round(secs, 1),
        "faces": [len(coarse.faces), len(sealed.faces)],
        "parts": [pa[0], pb[0]],
        "largest_part_share": [round(pa[1], 3), round(pb[1], 3)],
        "watertight": [bool(coarse.is_watertight), bool(sealed.is_watertight)],
        "pitch": pitch,
        "removed": round(float((d_ab > 2 * pitch).mean()), 4),
        "added": round(float((d_ba > 2 * pitch).mean()), 4),
        "median_offset_pitches": round(float(np.median(kept) / pitch), 2) if len(kept) else None,
        "p95_offset_pitches": round(float(np.percentile(kept, 95) / pitch), 2) if len(kept) else None,
        "max_removed_pitches": round(float(d_ab.max() / pitch), 1),
        "occupancy64": {"before": len(oa), "after": len(ob),
                        "jaccard": round(len(oa & ob) / max(1, len(oa | ob)), 3)},
        "volume_vs_bbox": round(float(sealed.volume / max(coarse.bounding_box.volume, 1e-12)), 3),
    }
    report[name] = r
    print(name, json.dumps(r), flush=True)
    (OUT / "seal-check.json").write_text(json.dumps(report, indent=2) + "\n")
