"""Winding census of a GLB, and (with --fix OUT) the same file with its faces
wound alike and facing out (_meshclean.unify_orientations), textures kept.

  python orient_check.py file.glb [--fix out.glb]

A textured GLB is split at every UV seam, so adjacency is taken on positions
(welded) and the flips are applied to the file's own faces.
"""
import sys
import time
from pathlib import Path

import numpy as np
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "packages/gen3d-engine/python/workers"))
import _meshclean as mc  # noqa: E402


def census(v, f):
    he = mc._edges(f)
    key = np.sort(he, axis=1)
    o = np.lexsort((key[:, 1], key[:, 0]))
    ks = key[o]
    same = np.all(ks[1:] == ks[:-1], axis=1)
    i, j = o[:-1][same], o[1:][same]
    bad = he[i, 0] == he[j, 0]
    return int(bad.sum()), int(len(i))


src = sys.argv[1]
scene = trimesh.load(src)
name, g = next(iter(scene.geometry.items()))
v = np.asarray(g.vertices, float)
f = np.asarray(g.faces, np.int64)
wv, wf = mc.weld(v, f) if len(v) > len(f) else (v, f)
# weld() may drop degenerate faces; keep the map simple: weld by position without dropping.
q = np.round(v / max(float(np.ptp(v, axis=0).max()), 1e-12) * 1e7).astype(np.int64)
_, inv = np.unique(q, axis=0, return_inverse=True)
pos_f = inv.reshape(-1)[f]
pos_v = np.zeros((inv.max() + 1, 3))
pos_v[inv.reshape(-1)] = v
bad, pairs = census(pos_v, pos_f)
print(f"{Path(src).name}: {len(f):,} faces; {bad:,} of {pairs:,} shared edges run the same way ({100 * bad / max(pairs, 1):.2f}%)")
if "--fix" in sys.argv:
    out = sys.argv[sys.argv.index("--fix") + 1]
    t = time.time()
    fixed_pos = mc.unify_orientations(pos_v, pos_f)
    dt = time.time() - t
    turned = np.any(fixed_pos != pos_f, axis=1)
    f2 = f.copy()
    f2[turned] = f2[turned][:, [0, 2, 1]]
    bad2, pairs2 = census(pos_v, fixed_pos)
    print(f"  unify: {dt:.1f}s, {int(turned.sum()):,} faces turned; after: {bad2:,} of {pairs2:,} ({100 * bad2 / max(pairs2, 1):.2f}%)")
    g.faces = f2
    g.vertex_normals  # recomputed from the new winding on export
    scene.export(out)
    print("  wrote", out)
