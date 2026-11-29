"""Roughly how many tokens TRELLIS's 1024 shape stage will have: the cells of a
64^3 grid (1024/16) over the unit cube that the surface passes through.

    python token_estimate.py MESH.glb [MESH.glb ...]
"""
import sys

import numpy as np
import trimesh

for path in sys.argv[1:]:
    s = trimesh.load(path, process=False)
    m = s.dump(concatenate=True) if isinstance(s, trimesh.Scene) else s
    pts, _ = trimesh.sample.sample_surface(m, 3_000_000, seed=0)
    pts = (pts - m.bounds.mean(axis=0)) / m.extents.max()  # unit cube, centred
    for n in (64, 56, 48, 40):
        cells = np.unique(np.floor((pts + 0.5) * n).clip(0, n - 1).astype(np.int32), axis=0)
        print(f"{path.split('/')[-2]:10s} grid {n:3d} (res {n*16:4d}): {len(cells):6,d} cells", flush=True)
