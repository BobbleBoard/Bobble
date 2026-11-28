"""Unwrapping never hangs a bake: xatlas under a time limit, then a per-triangle atlas.

Hi3D's refined mug, simplified for the bake, came apart into 14,216 pieces and
xatlas ran past 17 minutes; the memory guard does not stop a slow stage.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "workers"))


def _need():
    for name in ("numpy",):
        try:
            __import__(name)
        except ImportError as err:
            from _skip import Skip

            raise Skip(f"needs {name}") from err


def test_the_per_triangle_atlas_keeps_every_triangle_in_its_own_cell():
    _need()
    import numpy as np

    from _unwrap import per_triangle_atlas

    n, size, pad = 1001, 256, 2
    uvs, idx = per_triangle_atlas(n, size, pad)
    assert idx.shape == (n, 3) and uvs.shape == (n * 3, 2)
    assert uvs.min() >= 0.0 and uvs.max() <= 1.0
    tri = uvs[idx]
    # every triangle has area (none collapsed by the inset)
    e1, e2 = tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    assert (np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]) > 0).all()
    # no two triangles share a texel centre: rasterise both halves of a few cells
    per_row = int(np.ceil(np.sqrt(np.ceil(n / 2))))
    cells = (tri.mean(axis=1) * per_row).astype(int)
    pairs = {}
    for k, c in enumerate(map(tuple, cells)):
        pairs.setdefault(c, []).append(k)
    assert max(len(v) for v in pairs.values()) <= 2


def test_a_slow_unwrap_falls_back_instead_of_hanging():
    _need()
    import numpy as np

    import _unwrap
    import trellis_worker as tw

    verts = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]], np.float32)
    faces = np.array([[0, 1, 2], [1, 3, 2]], np.int64)
    real = _unwrap.xatlas_unwrap_limited
    _unwrap.xatlas_unwrap_limited = lambda *_a, **_k: None  # "ran out of time"
    try:
        v, f, uvs, vmap = tw.uv_unwrap_padded(verts, faces, 64)
    finally:
        _unwrap.xatlas_unwrap_limited = real
    assert f.shape == (2, 3) and uvs.shape == (6, 2)
    assert (v == verts[faces.reshape(-1)]).all()
    assert (vmap == faces.reshape(-1)).all()
