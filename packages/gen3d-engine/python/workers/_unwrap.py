"""UV unwrapping with a time limit, and an atlas that always finishes.

xatlas can take effectively forever on a shattered surface. MEASURED
2026-11-28: Hi3D's refined mug (1M faces, 45 pieces) simplified to the bake's
300k faces came apart into 14,216 pieces, and xatlas's chart computation ran
past 17 minutes (and past 4 minutes with one iteration, and on the 34 pieces
that remain after dropping specks) — the texture stage hung, and the memory
guard does not stop a stage that is merely slow.

So xatlas runs in a child process (spawned: this module imports only numpy
and xatlas, so the child starts light) under a time limit, and when it runs
out every triangle gets a cell of its own in a grid — no shared seams, so no
chart computation at all. A colour field is low-frequency, so a per-triangle
atlas bakes the same colours, only less compactly.
"""

from __future__ import annotations

import math
import multiprocessing as mp

import numpy as np


def xatlas_unwrap(vertices, faces, size: int, padding: int):
    """xatlas with a gutter between charts and each chart's area capped.

    Returns (vmapping, indices, uvs) as xatlas does.
    """
    import xatlas

    atlas = xatlas.Atlas()
    atlas.add_mesh(
        np.ascontiguousarray(vertices.astype(np.float32)),
        np.ascontiguousarray(faces.astype(np.uint32)),
    )
    pack = xatlas.PackOptions()
    pack.padding = padding
    pack.resolution = int(size)
    pack.bilinear = True
    # CAP EACH CHART'S AREA (see uv_unwrap_padded in trellis_worker.py).
    tri = vertices[faces]
    area = float(np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1).sum()) / 2
    chart = xatlas.ChartOptions()
    if area > 0:
        chart.max_chart_area = area / 300.0
    atlas.generate(chart_options=chart, pack_options=pack)
    vmapping, indices, uvs = atlas[0]
    return np.asarray(vmapping), np.asarray(indices), np.asarray(uvs)


def _child(conn, vertices, faces, size, padding) -> None:
    try:
        conn.send(("ok", xatlas_unwrap(vertices, faces, size, padding)))
    except Exception as err:  # noqa: BLE001 — reported to the parent
        conn.send(("error", repr(err)))
    finally:
        conn.close()


def xatlas_unwrap_limited(vertices, faces, size: int, padding: int, seconds: float):
    """xatlas in a spawned child; None when it does not finish in `seconds`."""
    ctx = mp.get_context("spawn")
    parent, child = ctx.Pipe(duplex=False)
    proc = ctx.Process(target=_child, args=(child, vertices, faces, size, padding), daemon=True)
    proc.start()
    child.close()
    try:
        if not parent.poll(seconds):
            return None
        status, payload = parent.recv()
    except EOFError:
        return None
    finally:
        if proc.is_alive():
            proc.kill()
        proc.join(5)
        parent.close()
    return payload if status == "ok" else None


def per_triangle_atlas(n_faces: int, size: int, padding: int):
    """UVs for an atlas where each triangle owns half of a square cell.

    Two triangles share a cell along its diagonal (one in each half), each
    inset by `padding` texels from the cell's edges and diagonal so the bake's
    dilation cannot bleed one into the next. Returns (uvs, indices) with three
    fresh vertices per face (vmapping is the face's own corners).
    """
    cells = max(1, math.ceil(n_faces / 2))
    per_row = max(1, math.ceil(math.sqrt(cells)))
    cell = size / per_row  # texels per cell edge
    inset = min(padding, cell / 4) / size  # in UV units
    step = 1.0 / per_row
    k = np.arange(n_faces)
    c = k // 2
    col = (c % per_row).astype(np.float64)
    row = (c // per_row).astype(np.float64)
    u0, v0 = col * step, row * step
    u1, v1 = u0 + step, v0 + step
    lower = (k % 2) == 0
    uvs = np.empty((n_faces, 3, 2), dtype=np.float64)
    # lower-left triangle: (u0,v0) (u1,v0) (u0,v1), inset towards its centroid
    uvs[lower, 0] = np.stack([u0[lower] + inset, v0[lower] + inset], -1)
    uvs[lower, 1] = np.stack([u1[lower] - 2 * inset, v0[lower] + inset], -1)
    uvs[lower, 2] = np.stack([u0[lower] + inset, v1[lower] - 2 * inset], -1)
    up = ~lower
    # upper-right triangle: (u1,v1) (u0,v1) (u1,v0)
    uvs[up, 0] = np.stack([u1[up] - inset, v1[up] - inset], -1)
    uvs[up, 1] = np.stack([u0[up] + 2 * inset, v1[up] - inset], -1)
    uvs[up, 2] = np.stack([u1[up] - inset, v0[up] + 2 * inset], -1)
    return uvs.reshape(-1, 2).astype(np.float32), np.arange(n_faces * 3).reshape(-1, 3)
