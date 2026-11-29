"""The Hi3D stage's hand-off: which weights it picks, and that the refined mesh
comes back in the coarse mesh's frame.

Hi3D returns its mesh centred on its own vertex mean and scaled to unit radius.
The texture stage paints in the COARSE mesh's frame, so a result left in Hi3D's
frame would be painted from the wrong place (or, at unit radius, at the wrong
size). `fit_to_frame` puts it back on the coarse bounding box.

The variant choice matters on two axes: w8a8 runs only on the M5 family (the
runtime refuses others), and the assembled folder holds exactly one variant.

Run: python tests/run.py   (from packages/gen3d-engine/python)
"""

from __future__ import annotations

import importlib.util
import sys
import tempfile
from pathlib import Path

WORKERS = Path(__file__).resolve().parents[1] / "workers"


def skip_unless(*modules: str) -> None:
    """Skip (not fail) where the Hi3D venv's packages are not importable."""
    import importlib

    for name in modules:
        try:
            importlib.import_module(name)
        except ImportError as err:
            from _skip import Skip

            raise Skip(f"needs {name} — run from the Hi3D venv") from err


def _worker():
    sys.path.insert(0, str(WORKERS))
    spec = importlib.util.spec_from_file_location("hi3d_worker", WORKERS / "hi3d_worker.py")
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


def _folder(*variants: str) -> Path:
    root = Path(tempfile.mkdtemp(prefix="hi3d-test-"))
    for v in variants:
        d = root / "models" / v
        d.mkdir(parents=True)
        (d / "transformer_512.safetensors").write_bytes(b"x")
    return root


def test_m5_takes_w8a8_when_the_folder_has_it() -> None:
    w = _worker()
    assert w.pick_variant(_folder("w8a8"), "Apple M5 Pro") == "w8a8"


def test_other_chips_never_get_w8a8() -> None:
    """An int8 folder on an M4 is int8; a w8a8-only folder on an M4 is an error."""
    w = _worker()
    assert w.pick_variant(_folder("int8"), "Apple M4 Max") == "int8"
    try:
        w.pick_variant(_folder("w8a8"), "Apple M4 Max")
    except w.WorkerFailure:
        return
    raise AssertionError("w8a8 weights must not be run on a chip the runtime refuses")


def test_refined_mesh_lands_on_the_coarse_bounding_box() -> None:
    skip_unless("trimesh")
    import numpy as np
    import trimesh

    w = _worker()
    coarse = trimesh.creation.box(extents=(0.4, 1.0, 0.6))
    coarse.apply_translation((0.3, -0.2, 0.1))
    # Hi3D's frame: centred on the vertex mean, unit max radius, same shape.
    refined = trimesh.creation.box(extents=(0.4, 1.0, 0.6))
    v = refined.vertices - refined.vertices.mean(axis=0)
    refined.vertices = v / np.linalg.norm(v, axis=1).max()
    fitted = w.fit_to_frame(refined, coarse)
    assert np.allclose(fitted.bounds, coarse.bounds, atol=1e-9), (fitted.bounds, coarse.bounds)


def test_watertight_handoff_keeps_units_and_closes_the_surface() -> None:
    """The voxel round trip must not move the mesh into grid-index space (the
    retopo bug, test_retopo_scale) and must come back closed."""
    skip_unless("trimesh", "skimage")
    import numpy as np
    import trimesh

    w = _worker()
    open_box = trimesh.creation.box(extents=(0.5, 1.0, 0.7))
    open_box.update_faces(np.arange(len(open_box.faces)) != 0)  # punch one triangle out
    closed = w.make_watertight(open_box, resolution=64)
    assert closed.is_watertight
    assert np.allclose(closed.extents, open_box.extents, atol=0.05), closed.extents


def test_seal_fills_a_solid_through_a_gap() -> None:
    """MEASURED 2026-11-28: the old seal leaked through TRELLIS's openings and
    handed Hi3D a hollow one-voxel skin (a solid pear: 1.3% of its bounding
    box); Hi3D drew wood-grain rings from the inner skin. A box with a hole
    must come back SOLID — about the box's own volume, not a skin."""
    skip_unless("trimesh", "skimage", "scipy")
    import numpy as np
    import trimesh

    w = _worker()
    box = trimesh.creation.box(extents=(0.5, 1.0, 0.7))
    for _ in range(5):
        box = box.subdivide()
    keep = np.ones(len(box.faces), dtype=bool)
    keep[:2] = False  # a crack about a voxel wide, as TRELLIS's surfaces have
    box.update_faces(keep)
    closed = w.make_watertight(box, resolution=96)
    assert closed.is_watertight
    solid = 0.5 * 1.0 * 0.7
    assert 0.9 * solid < closed.volume < 1.3 * solid, (closed.volume, solid)


def test_seal_keeps_a_thin_sheet() -> None:
    """A zero-thickness sheet (a jet's wing, a rotor blade) survives as a thin
    closed slab — without a seal Hi3D shreds such sheets, and a blur without
    the dilation would dissolve them."""
    skip_unless("trimesh", "skimage", "scipy")
    import numpy as np
    import trimesh

    w = _worker()
    sheet = trimesh.Trimesh(
        vertices=[[0, 0, 0], [1, 0, 0], [1, 0.3, 0], [0, 0.3, 0]],
        faces=[[0, 1, 2], [0, 2, 3]],
    ).subdivide().subdivide().subdivide()
    closed = w.make_watertight(sheet, resolution=128)
    assert closed.is_watertight and len(closed.faces) > 0
    assert closed.extents[0] > 0.95 and closed.extents[1] > 0.28, closed.extents
    assert closed.extents[2] < 0.06, closed.extents  # a slab, not a block


def test_seal_leaves_an_open_cavity_open() -> None:
    """An open-topped box (a mug's cup) keeps its inside empty: the flood
    reaches it through the opening, so only the walls become solid."""
    skip_unless("trimesh", "skimage", "scipy")
    import numpy as np
    import trimesh

    w = _worker()
    box = trimesh.creation.box(extents=(1.0, 1.0, 1.0)).subdivide().subdivide()
    top = box.triangles_center[:, 2] > 0.49
    box.update_faces(~top)  # no lid
    closed = w.make_watertight(box, resolution=96)
    assert closed.is_watertight
    assert closed.volume < 0.3, closed.volume  # walls only, not a filled cube
