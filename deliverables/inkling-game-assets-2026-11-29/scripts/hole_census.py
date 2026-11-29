"""How big are the holes in a TRELLIS mesh? Boundary edges grouped into connected
loops; each loop's edge count and perimeter (the mesh sits in a unit cube, the
scale TRELLIS.2's to_glb fills at: max_hole_perimeter 0.03).

    python hole_census.py MESH.glb [MESH.glb ...]
"""
import sys

import numpy as np
import scipy.sparse as sp
import trimesh
from scipy.sparse.csgraph import connected_components

for path in sys.argv[1:]:
    s = trimesh.load(path, process=False)
    m = s.dump(concatenate=True) if isinstance(s, trimesh.Scene) else s
    m.merge_vertices()
    v = m.vertices / m.extents.max()
    e = np.sort(m.edges, axis=1)
    u, c = np.unique(e, axis=0, return_counts=True)
    b = u[c == 1]
    nm = int((c > 2).sum())
    n = len(v)
    g = sp.coo_matrix((np.ones(len(b)), (b[:, 0], b[:, 1])), shape=(n, n))
    k, lab = connected_components(g, directed=False)
    el = lab[b[:, 0]]
    lens = np.linalg.norm(v[b[:, 0]] - v[b[:, 1]], axis=1)
    per = np.bincount(el, weights=lens, minlength=k)
    cnt = np.bincount(el, minlength=k)
    holes = cnt > 0
    per, cnt = per[holes], cnt[holes]
    small = per < 0.03
    print(f"{path.split('/')[-2]:8s} faces {len(m.faces):,} boundary edges {len(b):,} non-manifold {nm:,} | loops {holes.sum():,}: "
          f"3-4 edges {(cnt <= 4).sum():,}, 5-12 {((cnt > 4) & (cnt <= 12)).sum():,}, >12 {(cnt > 12).sum():,} | "
          f"perimeter<0.03 {small.sum():,} loops ({cnt[small].sum():,} edges), largest loop {cnt.max():,} edges / {per.max():.3f}", flush=True)
