"""Which decimation keeps a TRELLIS mesh in one piece? Same input, same 300k target.

    python decimate_ab.py GEOMETRY.glb [TARGET]

Reports parts (welded by position), the largest part's share, open and
non-manifold edges and seconds for each method, and writes <method>.glb beside
the input's folder under decimate-ab/.
"""
import sys
import time
from pathlib import Path

import fast_simplification as fs
import numpy as np
import trimesh

src = Path(sys.argv[1]); target = int(sys.argv[2]) if len(sys.argv) > 2 else 300_000
out = src.parent / "decimate-ab"; out.mkdir(exist_ok=True)
s = trimesh.load(str(src), process=False)
m = s.dump(concatenate=True) if isinstance(s, trimesh.Scene) else s
V = np.asarray(m.vertices, dtype=np.float32); F = np.asarray(m.faces, dtype=np.int32)


def health(v, f):
    size = float(np.ptp(v, axis=0).max())
    q = np.round(v / (size * 1e-6)).astype(np.int64)
    _, inv = np.unique(q, axis=0, return_inverse=True)
    ff = inv.reshape(-1)[f]
    keep = (ff[:, 0] != ff[:, 1]) & (ff[:, 1] != ff[:, 2]) & (ff[:, 0] != ff[:, 2])
    ff = ff[keep]
    w = trimesh.Trimesh(vertices=np.zeros((inv.max() + 1, 3)), faces=ff, process=False)
    comps = trimesh.graph.connected_components(w.face_adjacency, nodes=np.arange(len(ff)), min_len=1)
    sizes = sorted((len(c) for c in comps), reverse=True)
    e = np.sort(w.edges, axis=1); _, c = np.unique(e, axis=0, return_counts=True)
    return dict(faces=len(f), parts=len(sizes), largest=round(sizes[0] / len(ff), 3),
                open=int((c == 1).sum()), nonmanifold=int((c > 2).sum()))


def cleaned(v, f):
    t = trimesh.Trimesh(v, f, process=False)
    t.merge_vertices()
    t.update_faces(t.nondegenerate_faces())
    t.update_faces(t.unique_faces())
    t.remove_unreferenced_vertices()
    return np.asarray(t.vertices, np.float32), np.asarray(t.faces, np.int32)


print("input", health(V, F), flush=True)
runs = {
    "fs-agg7 (today)": lambda v, f: fs.simplify(v, f, 1 - target / len(f)),
    "fs-agg2": lambda v, f: fs.simplify(v, f, 1 - target / len(f), agg=2),
    "clean+fs-agg7": lambda v, f: fs.simplify(*cleaned(v, f), 1 - target / len(cleaned(v, f)[1])),
    "fs-lossless": lambda v, f: fs.simplify(v, f, 1 - target / len(f), lossless=True),
}
for name, fn in runs.items():
    t0 = time.perf_counter()
    try:
        v2, f2 = fn(V, F)
    except Exception as err:  # noqa: BLE001
        print(name, "failed", err, flush=True); continue
    secs = time.perf_counter() - t0
    print(f"{name:18s} {secs:5.1f}s {health(v2, f2)}", flush=True)
    trimesh.Trimesh(v2, f2, process=False).export(str(out / (name.split(' ')[0] + ".glb")))
