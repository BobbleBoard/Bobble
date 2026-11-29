"""Are model.glb's pieces torn (positions apart) or only split at UV seams (same positions)?

    python weld_check.py MESH.glb [MESH.glb ...]

Welds by POSITION ONLY at several tolerances (fractions of the mesh's largest extent)
and counts the connected parts and open edges left. Seams close at a tiny tolerance;
real tears need a large one or never close.
"""
import sys

import numpy as np
import trimesh

for path in sys.argv[1:]:
    s = trimesh.load(path, process=False)
    m = s.dump(concatenate=True) if isinstance(s, trimesh.Scene) else s
    size = float(m.extents.max())
    for tol in (1e-7, 1e-5, 1e-4, 1e-3, 3e-3):
        q = np.round(m.vertices / (size * tol)).astype(np.int64)
        _, inv = np.unique(q, axis=0, return_inverse=True)
        faces = inv.reshape(-1)[m.faces]
        keep = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
        w = trimesh.Trimesh(vertices=np.zeros((inv.max() + 1, 3)), faces=faces[keep], process=False)
        comps = trimesh.graph.connected_components(w.face_adjacency, nodes=np.arange(len(w.faces)), min_len=1)
        sizes = sorted((len(c) for c in comps), reverse=True)
        e = np.sort(w.edges, axis=1); _, c = np.unique(e, axis=0, return_counts=True)
        print(f"{path.split('/')[-2]:8s} weld at {tol:g}x size: parts {len(sizes):7d}  largest {sizes[0]/len(w.faces):.3f}  open edges {int((c==1).sum()):7d}  faces {len(w.faces)}", flush=True)
