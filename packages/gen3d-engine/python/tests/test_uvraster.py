"""The vectorised UV rasteriser paints the same texels as the plain per-triangle loop.

The bakers used trellis-mac's per-triangle rasteriser, which lives in a
checkout a Mac without Xcode never has (texturing died at its last step with
"No module named 'backends'"). Its replacement must agree with the obvious
loop texel for texel — on coverage and on the interpolated point — or the
atlas would quietly paint the wrong colours.

Run: python tests/run.py   (from packages/gen3d-engine/python)
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "workers"))

from _uvraster import rasterize_uv_triangles  # noqa: E402


def _reference(vertices, faces, uvs, size):
    """The plain loop: one triangle at a time, same inside test."""
    pos = np.zeros((size, size, vertices.shape[1]), np.float32)
    mask = np.zeros((size, size), bool)
    s = np.float32(size - 1)
    for f in faces:
        uv = uvs[f] * s
        p = vertices[f]
        x0, y0 = np.clip(np.floor(uv.min(0)).astype(int), 0, size - 1)
        x1, y1 = np.clip(np.ceil(uv.max(0)).astype(int), 0, size - 1)
        d00, d01 = uv[1, 0] - uv[0, 0], uv[2, 0] - uv[0, 0]
        d10, d11 = uv[1, 1] - uv[0, 1], uv[2, 1] - uv[0, 1]
        den = d00 * d11 - d01 * d10
        if abs(den) < 1e-10:
            continue
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                dx, dy = x - uv[0, 0], y - uv[0, 1]
                u = (dx * d11 - d01 * dy) / den
                v = (d00 * dy - dx * d10) / den
                w = 1 - u - v
                if u >= -0.001 and v >= -0.001 and w >= -0.001:
                    pos[y, x] = w * p[0] + u * p[1] + v * p[2]
                    mask[y, x] = True
    return pos, mask


def _atlas(n_tris: int, seed: int):
    """Disjoint triangles of mixed sizes scattered over the atlas (no overlaps)."""
    rng = np.random.default_rng(seed)
    cells = int(np.ceil(np.sqrt(n_tris)))
    verts, uvs, faces = [], [], []
    for i in range(n_tris):
        cx, cy = (i % cells) / cells, (i // cells) / cells
        span = (0.25 + 0.7 * rng.random()) / cells
        corners = np.array([[cx, cy], [cx + span, cy + 0.3 * span], [cx + 0.2 * span, cy + span]])
        uvs.append(corners)
        verts.append(rng.random((3, 3)).astype(np.float32))
        faces.append([3 * i, 3 * i + 1, 3 * i + 2])
    return (
        np.concatenate(verts).astype(np.float32),
        np.asarray(faces),
        np.concatenate(uvs).astype(np.float32),
    )


def test_matches_the_per_triangle_loop() -> None:
    for size, n in ((64, 30), (128, 200)):
        v, f, uv = _atlas(n, seed=size)
        ref_pos, ref_mask = _reference(v, f, uv, size)
        pos, mask = rasterize_uv_triangles(v, f, uv, size)
        assert np.array_equal(mask, ref_mask), (size, int((mask != ref_mask).sum()))
        assert np.allclose(pos[mask], ref_pos[ref_mask], atol=1e-5)


def test_empty_and_degenerate_triangles_paint_nothing() -> None:
    v = np.zeros((3, 3), np.float32)
    uv = np.array([[0.1, 0.1], [0.1, 0.1], [0.1, 0.1]], np.float32)
    pos, mask = rasterize_uv_triangles(v, np.array([[0, 1, 2]]), uv, 32)
    assert not mask.any()
    pos, mask = rasterize_uv_triangles(v, np.zeros((0, 3), int), uv, 32)
    assert not mask.any() and pos.shape == (32, 32, 3)
