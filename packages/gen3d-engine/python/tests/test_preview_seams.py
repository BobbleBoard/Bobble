"""The untextured preview the viewer shows: wound alike, and split along the seams no
winding can close, so no per-vertex normal straddles one.

MEASURED 2026-11-30 on the user's tank: after unify_orientations the preview still
drew thin dark lines across the glacis and round the turret ring. A mesh under the
preview budget used to get no preview at all, so the viewer showed geometry.glb,
seams included.
"""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

from _skip import Skip

try:
    import numpy as np
    import scipy  # noqa: F401
    import trimesh
except ImportError as why:
    raise Skip(f"needs numpy, scipy and trimesh ({why})") from why

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "workers"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import trellis_worker as tw  # noqa: E402
from test_meshclean import _heavy_sided_seam, _shaded_against  # noqa: E402


def test_a_small_mesh_still_gets_a_split_preview():
    v, f = _heavy_sided_seam()
    assert _shaded_against(v, f) > 0
    with tempfile.TemporaryDirectory() as d:
        out = Path(d) / "geometry-preview.glb"
        got = tw.export_preview_glb(v, f, out, len(f))
        assert got == out and out.exists()
        m = trimesh.load(str(out), force="mesh", process=False)
        v2, f2 = np.asarray(m.vertices, float), np.asarray(m.faces, np.int64)
        assert len(f2) == len(f)
        assert len(v2) > len(v)  # the seam's vertices were copied
        assert _shaded_against(v2, f2) == 0
