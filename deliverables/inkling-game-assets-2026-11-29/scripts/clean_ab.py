"""Today's bake decimation vs the reference clean-up order (_meshclean), same input.

    python clean_ab.py WORKERS_DIR OUT_DIR NAME=geometry.glb [...]
"""
import sys
import time
from pathlib import Path

import fast_simplification as fs
import numpy as np
import trimesh

sys.path.insert(0, sys.argv[1])
import _meshclean as mc  # noqa: E402

out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
TARGET = 300_000


def health(v, f):
    v, f = mc.weld(np.asarray(v, float), np.asarray(f, np.int64))
    w = trimesh.Trimesh(vertices=v, faces=f, process=False)
    comps = trimesh.graph.connected_components(w.face_adjacency, nodes=np.arange(len(f)), min_len=1)
    sizes = sorted((len(c) for c in comps), reverse=True)
    e = np.sort(w.edges, axis=1); _, c = np.unique(e, axis=0, return_counts=True)
    return dict(faces=len(f), parts=len(sizes), largest=round(sizes[0] / len(f), 3), open=int((c == 1).sum()), nonmanifold=int((c > 2).sum()))


for arg in sys.argv[3:]:
    name, path = arg.split("=", 1)
    s = trimesh.load(path, process=False)
    m = s.dump(concatenate=True) if isinstance(s, trimesh.Scene) else s
    V, F = np.asarray(m.vertices, np.float32), np.asarray(m.faces, np.int32)
    print(name, "TRELLIS", health(V, F), flush=True)
    t0 = time.perf_counter(); v1, f1 = fs.simplify(V, F, 1 - TARGET / len(F)); t1 = time.perf_counter() - t0
    print(name, f"today    {t1:5.1f}s", health(v1, f1), flush=True)
    t0 = time.perf_counter(); v2, f2 = mc.clean_decimate(V, F, TARGET, lambda s: print("  ", s)); t2 = time.perf_counter() - t0
    print(name, f"cleaned  {t2:5.1f}s", health(v2, f2), flush=True)
    trimesh.Trimesh(v1, f1, process=False).export(str(out / f"{name}-today.glb"))
    trimesh.Trimesh(v2, f2, process=False).export(str(out / f"{name}-cleaned.glb"))
