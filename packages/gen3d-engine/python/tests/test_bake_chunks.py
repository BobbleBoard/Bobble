"""The texture bake samples its texels in chunks and paints the same atlas.

A 4096² atlas covers ~10M texels; sampling them in one pass held ~7 GB of
neighbour arrays at once and the memory guard killed the texture stage.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "workers"))


def _need():
    for name in ("numpy", "scipy", "trimesh"):
        try:
            __import__(name)
        except ImportError as err:
            from _skip import Skip

            raise Skip(f"needs {name} — run from the Hi3D or trellis venv") from err


def test_chunked_bake_paints_the_same_atlas():
    _need()
    import numpy as np

    import trellis_worker as tw

    # Two triangles filling the unit square in UV, lying in the z = 0 plane.
    verts = np.array([[-0.4, -0.4, 0.0], [0.4, -0.4, 0.0], [0.4, 0.4, 0.0], [-0.4, 0.4, 0.0]], np.float32)
    faces = np.array([[0, 1, 2], [0, 2, 3]], np.int64)
    uvs = np.array([[0.02, 0.02], [0.98, 0.02], [0.98, 0.98], [0.02, 0.98]], np.float32)
    res = 64
    voxel = 1.0 / res
    g = np.arange(res)
    xx, yy = np.meshgrid(g, g, indexing="ij")
    coords = np.stack([xx.ravel(), yy.ravel(), np.full(xx.size, res // 2)], axis=1)
    rng = np.random.default_rng(0)
    attrs = rng.random((len(coords), 5)).astype(np.float32)
    origin = np.array([-0.5, -0.5, -0.5], np.float32)

    old = tw.BAKE_CHUNK_TEXELS
    try:
        tw.BAKE_CHUNK_TEXELS = 10**9
        one = tw.bake_atlas_front_facing(verts, faces, uvs, coords, attrs, origin, voxel, 128)
        tw.BAKE_CHUNK_TEXELS = 1000
        chunked = tw.bake_atlas_front_facing(verts, faces, uvs, coords, attrs, origin, voxel, 128)
    finally:
        tw.BAKE_CHUNK_TEXELS = old
    assert one[2].sum() > 10_000  # the square covers most of the atlas
    for a, b in zip(one, chunked):
        assert np.array_equal(a, b)
