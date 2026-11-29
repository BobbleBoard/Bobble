"""Per-stage mesh health for the chat's 3D jobs: what each saved stage looks like in numbers.

    python stage_stats.py JOB_DIR [JOB_DIR ...]

For geometry-preview.glb, geometry.glb and model.glb: faces, vertices, connected parts
(and the largest part's share), open boundary edges (holes and cracks), non-manifold
edges, zero-area faces, and how many vertices sit at the same position as another
(a mesh split along seams — UV islands — has many).
"""
import sys
from pathlib import Path

import numpy as np
import trimesh


def load(p):
    s = trimesh.load(str(p), process=False)
    meshes = list(s.geometry.values()) if isinstance(s, trimesh.Scene) else [s]
    return meshes


def stats(m: trimesh.Trimesh):
    f = len(m.faces)
    comps = trimesh.graph.connected_components(m.face_adjacency, nodes=np.arange(f), min_len=1)
    sizes = sorted((len(c) for c in comps), reverse=True)
    e = np.sort(m.edges, axis=1)
    _, counts = np.unique(e, axis=0, return_counts=True)
    boundary = int((counts == 1).sum())
    nonman = int((counts > 2).sum())
    area0 = int((m.area_faces < 1e-12).sum())
    v = np.round(m.vertices, 6)
    _, vc = np.unique(v, axis=0, return_counts=True)
    dup = int((vc > 1).sum())
    welded = m.copy(); welded.merge_vertices()
    e2 = np.sort(welded.edges, axis=1); _, c2 = np.unique(e2, axis=0, return_counts=True)
    comps2 = trimesh.graph.connected_components(welded.face_adjacency, nodes=np.arange(len(welded.faces)), min_len=1)
    return dict(faces=f, verts=len(m.vertices), parts=len(sizes), largest=round(sizes[0] / f, 3) if f else 0,
                boundary_edges=boundary, nonmanifold_edges=nonman, zero_area=area0,
                coincident_verts=dup, welded_parts=len(comps2), welded_boundary=int((c2 == 1).sum()),
                extents=[round(x, 3) for x in m.extents])


for jd in map(Path, sys.argv[1:]):
    for name in ("geometry-preview.glb", "geometry.glb", "model.glb"):
        p = jd / name
        if not p.exists():
            continue
        for i, m in enumerate(load(p)):
            print(f"{jd.name:8s} {name:21s} [{i}] {stats(m)}", flush=True)
