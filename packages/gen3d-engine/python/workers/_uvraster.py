"""Rasterise a mesh's triangles into its UV atlas: per texel, the 3D point it shows.

The bakers need, for every texel of the atlas, which surface point it paints
(barycentric interpolation of the triangle covering it). This was borrowed
from trellis-mac's `backends/texture_baker.py`, which had two problems:

- It lives in the PyTorch-MPS checkout, which a Mac without Xcode never gets.
  The MLX tree runs everything else, so texturing died at the very end of the
  stage with "No module named 'backends'" (MEASURED 2026-11-27: after a
  10-minute unwrap of a Hi3D-refined fox).
- It walks the triangles one at a time in Python — 300,000 iterations of
  numpy setup per channel, twice per bake (positions, then normals).

This is the same contract, vectorised: triangles are grouped by the size of
their texel bounding box and each group is rasterised as one array operation
over a fixed candidate grid. Same inside test (barycentrics >= -0.001). Where
two triangles claim a texel they share the edge through it, so either one
interpolates the same point and the order they are drawn in does not matter.
"""

from __future__ import annotations

import numpy as np

#: Candidate texels materialised per chunk (triangles x box texels).
_CHUNK_TEXELS = 4_000_000


def rasterize_uv_triangles(vertices, faces, uvs, texture_size: int):
    """(positions [H, W, C], mask [H, W]) for `vertices` interpolated over the atlas.

    `vertices` may carry any number of channels (positions, normals); `uvs` are
    per-vertex in [0, 1] with v running down the image rows (the bakers'
    convention).
    """
    size = int(texture_size)
    verts = np.asarray(vertices, dtype=np.float32)
    faces = np.asarray(faces, dtype=np.int64)
    channels = verts.shape[1]
    positions = np.zeros((size, size, channels), dtype=np.float32)
    mask = np.zeros((size, size), dtype=bool)
    if len(faces) == 0:
        return positions, mask

    scale = np.float32(size - 1)
    tri_uv = np.asarray(uvs, dtype=np.float32)[faces] * scale  # [F, 3, 2]
    tri_p = verts[faces]  # [F, 3, C]
    lo = np.floor(tri_uv.min(axis=1)).astype(np.int64)
    hi = np.ceil(tri_uv.max(axis=1)).astype(np.int64)
    lo = np.clip(lo, 0, size - 1)
    hi = np.clip(hi, 0, size - 1)
    width = hi[:, 0] - lo[:, 0] + 1
    height = hi[:, 1] - lo[:, 1] + 1

    uv0 = tri_uv[:, 0]
    d00 = tri_uv[:, 1, 0] - uv0[:, 0]
    d01 = tri_uv[:, 2, 0] - uv0[:, 0]
    d10 = tri_uv[:, 1, 1] - uv0[:, 1]
    d11 = tri_uv[:, 2, 1] - uv0[:, 1]
    denom = d00 * d11 - d01 * d10
    ok = (np.abs(denom) >= 1e-10) & (width > 0) & (height > 0)
    inv = np.zeros_like(denom)
    inv[ok] = 1.0 / denom[ok]

    # Bucket by the box's larger side, rounded up to a power of two, so one
    # candidate grid serves every triangle in the bucket.
    side = np.maximum(width, height)
    bucket = np.ones_like(side)
    while True:
        small = bucket < side
        if not small.any():
            break
        bucket[small] *= 2

    order = np.arange(len(faces))
    for b in np.unique(bucket[ok]):
        idx = order[ok & (bucket == b)]
        oy, ox = np.meshgrid(np.arange(b), np.arange(b), indexing="ij")
        oy = oy.ravel()
        ox = ox.ravel()
        per = max(1, _CHUNK_TEXELS // int(b * b))
        for start in range(0, len(idx), per):
            f = idx[start : start + per]
            px = lo[f, 0][:, None] + ox[None, :]  # [n, b*b]
            py = lo[f, 1][:, None] + oy[None, :]
            in_box = (px <= hi[f, 0][:, None]) & (py <= hi[f, 1][:, None])
            dx = px.astype(np.float32) - uv0[f, 0][:, None]
            dy = py.astype(np.float32) - uv0[f, 1][:, None]
            u = (dx * d11[f][:, None] - d01[f][:, None] * dy) * inv[f][:, None]
            v = (d00[f][:, None] * dy - dx * d10[f][:, None]) * inv[f][:, None]
            w = 1.0 - u - v
            inside = in_box & (u >= -0.001) & (v >= -0.001) & (w >= -0.001)
            tri, cell = np.nonzero(inside)
            if len(tri) == 0:
                continue
            fi = f[tri]
            value = (
                w[tri, cell][:, None] * tri_p[fi, 0]
                + u[tri, cell][:, None] * tri_p[fi, 1]
                + v[tri, cell][:, None] * tri_p[fi, 2]
            )
            ys = py[tri, cell]
            xs = px[tri, cell]
            positions[ys, xs] = value
            mask[ys, xs] = True
    return positions, mask
