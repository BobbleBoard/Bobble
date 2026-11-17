"""The bake reads vertex colours (a mesh made from a splat has no atlas).

A fine sphere coloured red on +x and blue on -x is the source; a coarse sphere
is the target, as retopology would hand over. The baked atlas must carry the
two halves across: texels on the +x side red, on the -x side blue.
"""

from __future__ import annotations

from _skip import Skip

try:
    import numpy as np
    import trimesh
    import xatlas  # noqa: F401
    import scipy  # noqa: F401
except ImportError as e:  # pragma: no cover
    raise Skip(f"needs the meshtools venv ({e})")

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "workers"))
from _texbake import bake, vertex_colour_source  # noqa: E402


def test_vertex_coloured_source_bakes_onto_a_new_atlas():
    src = trimesh.creation.icosphere(subdivisions=5, radius=1.0)
    shown = np.where((src.vertices[:, 0] > 0)[:, None], [220, 40, 30], [30, 60, 220]) / 255.0
    # COLOR_0 is linear (glTF); the bake must hand back the display colours.
    lin = np.where(shown <= 0.04045, shown / 12.92, ((shown + 0.055) / 1.055) ** 2.4)
    rgba = np.c_[np.round(lin * 255), np.full(len(lin), 255)].astype(np.uint8)
    src.visual = trimesh.visual.ColorVisuals(mesh=src, vertex_colors=rgba)
    assert vertex_colour_source(src) is not None
    dst = trimesh.creation.icosphere(subdivisions=3, radius=1.0)
    painted = bake(src, dst, size=512)
    assert painted is not None
    img = np.asarray(painted.visual.material.baseColorTexture.convert("RGB")).astype(int)
    uv = np.asarray(painted.visual.uv)
    h, w = img.shape[:2]
    px = img[np.clip(((1 - uv[:, 1]) * (h - 1)).astype(int), 0, h - 1), np.clip((uv[:, 0] * (w - 1)).astype(int), 0, w - 1)]
    right = painted.vertices[:, 0] > 0.2
    left = painted.vertices[:, 0] < -0.2
    assert px[right, 0].mean() > 170 and px[right, 2].mean() < 90
    assert px[left, 2].mean() > 170 and px[left, 0].mean() < 90


def test_a_mesh_with_no_colour_is_not_a_vertex_colour_source():
    assert vertex_colour_source(trimesh.creation.box()) is None
