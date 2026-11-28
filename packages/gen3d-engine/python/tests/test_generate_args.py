"""The generate path builds its worker args WITHOUT running any model.

This exists because of a bug that reached the user: `faceBudget` was read in
`start_generate` and used in `_run_generate`, which is a different method
reached across a thread boundary with positional args. It typechecked, it
imported, it passed all 767 TS tests, and it died at runtime with
`name 'face_budget' is not defined` — after the pipeline had loaded, so the
first sign of it was a failed generation rather than a failed start.

Nothing in the vitest suite can see a Python scope error and the workers had no
tests of their own, so the arg-building is exercised here directly: stub the
worker spawn, run every generate shape, and assert on what WOULD have been
spawned. Milliseconds, no weights.

Run: python tests/run.py   (from packages/gen3d-engine/python)
"""

from __future__ import annotations

import sys
from pathlib import Path
from unittest.mock import MagicMock

ENGINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ENGINE))

from engine.jobs import JobManager  # noqa: E402


class _Stop(Exception):
    """Raised by the stubbed spawn to end the run at the first worker."""


class _Job:
    job_id = "test"
    plan = ["geometry", "texture"]
    stage = "geometry"

    def __init__(self) -> None:
        self.cancelled = MagicMock()
        self.cancelled.is_set.return_value = False


def _manager() -> tuple[JobManager, list[list[str]]]:
    """A JobManager whose spawns are stubs; returns it plus the captured argv."""
    calls: list[list[str]] = []
    m = JobManager.__new__(JobManager)  # bypass __init__: no cache dir, no threads
    m.registry = MagicMock()
    m.registry.pipeline_type.return_value = "512"
    m.registry.geometry_python.return_value = Path("/nonexistent/python")
    m.registry.geometry_tool_dir.return_value = Path("/nonexistent")
    m._publish = MagicMock()
    m._job_dir = MagicMock(return_value=Path("/tmp/pi-gen3d-test"))

    def capture(job, venv, script, args, **kw):
        calls.append(list(args))
        raise _Stop()

    m._run_worker = capture
    return m, calls


def _spawned(**kw) -> list[str]:
    """Run one generate and return the argv of the first worker it spawns."""
    m, calls = _manager()
    args: dict = {
        "job": _Job(),
        "prompt": "",
        "image_paths": ["/tmp/in.png"],
        "resolution": "low",
        "texture": True,
    }
    args.update(kw)
    try:
        m._run_generate(**args)
    except _Stop:
        pass
    assert calls, f"no worker was spawned for {kw}"
    return calls[0]


def test_face_budget_reaches_the_worker() -> None:
    """THE REGRESSION: a UI face limit must arrive as --bake-faces."""
    argv = _spawned(face_budget=30_000)
    assert "--bake-faces" in argv, argv
    assert argv[argv.index("--bake-faces") + 1] == "30000", argv


def test_adaptive_sends_no_cap() -> None:
    """0 is Adaptive — the worker picks its own, so the flag must be absent."""
    assert "--bake-faces" not in _spawned(face_budget=0)


def test_every_generate_shape_builds() -> None:
    """Each shape reaches a spawn. A Python scope error fails right here."""
    for kw in (
        {},
        {"texture": False},
        {"texture_size": 4096},
        {"face_budget": 99_000, "texture_size": 2048},
    ):
        _spawned(**kw)  # raises on a NameError, asserts if nothing spawned


def test_the_finish_reaches_the_bake() -> None:
    """Grey/Color/PBR: the bake is told what to write, and PBR is the default."""
    argv = _spawned(finish="color")
    assert argv[argv.index("--finish") + 1] == "color", argv
    assert _spawned()[_spawned().index("--finish") + 1] == "pbr"


def _all_spawned(pipeline_type: str = "512", **kw) -> list[tuple[str, list[str]]]:
    """Run one generate to the END and return (script name, argv) of every worker."""
    m, _ = _manager()
    m.registry.pipeline_type.return_value = pipeline_type
    m.registry.hi3d_python.return_value = Path("/nonexistent/hi3d-python")
    m.registry.hi3d_dir.return_value = Path("/nonexistent")
    m.registry.model_dir.return_value = Path("/nonexistent/assembled/hi3d")
    calls: list[tuple[str, list[str]]] = []

    def record(job, venv, script, args, **_kw):
        calls.append((Path(script).name, list(args)))

    m._run_worker = record
    args: dict = {
        "job": _Job(),
        "prompt": "",
        "image_paths": ["/tmp/in.png"],
        "resolution": "low",
        "texture": True,
    }
    args.update(kw)
    real_exists = Path.exists
    Path.exists = lambda p: True if str(p).startswith("/tmp/pi-gen3d-test") else real_exists(p)
    try:
        m._run_generate(**args)
    finally:
        Path.exists = real_exists
    return calls


def test_refine_runs_hi3d_between_geometry_and_texture() -> None:
    """The default chain: TRELLIS (no bake) → Hi3D → paint the REFINED mesh."""
    calls = _all_spawned(refine=True, face_budget=50_000)
    assert [c[0] for c in calls] == ["trellis_worker.py", "hi3d_worker.py", "trellis_worker.py"]
    geometry, hi3d, paint = (c[1] for c in calls)
    # TRELLIS's own bake would be thrown away, so it is skipped.
    assert "--no-texture" in geometry and "--texture" not in geometry, geometry
    # Hi3D refines the geometry stage's mesh from its saved cut-out.
    assert hi3d[hi3d.index("--mesh") + 1].endswith("geometry.glb"), hi3d
    assert hi3d[hi3d.index("--image") + 1].endswith("cutout.png"), hi3d
    assert hi3d[hi3d.index("--resolution") + 1] == "512", hi3d
    # The texture pass paints the refined mesh from the original picture,
    # with the same face budget the UI asked for.
    assert "--texture-from-image" in paint, paint
    assert paint[paint.index("--mesh") + 1].endswith("refined.glb"), paint
    assert paint[paint.index("--image") + 1] == "/tmp/in.png", paint
    assert paint[paint.index("--bake-faces") + 1] == "50000", paint
    # TRELLIS's colours are kept unbaked, and the paint pass is pointed at them
    # for a surface too big to paint from the picture.
    assert "--keep-colours" in geometry, geometry
    assert paint[paint.index("--voxels") + 1].endswith("voxels.npz"), paint


def test_refine_without_texture_stops_after_hi3d() -> None:
    calls = _all_spawned(refine=True, texture=False)
    assert [c[0] for c in calls] == ["trellis_worker.py", "hi3d_worker.py"]
    # a grey model keeps no colours
    assert "--keep-colours" not in calls[0][1]


def test_no_refine_is_the_old_single_pass() -> None:
    calls = _all_spawned(refine=False)
    assert [c[0] for c in calls] == ["trellis_worker.py"]
    assert "--texture" in calls[0][1]


def test_refine_at_1024_for_finer_geometry() -> None:
    """A 1024 model is refined at 1024, not thrown back down to 512."""
    calls = _all_spawned(pipeline_type="1024_cascade", refine=True, resolution="medium")
    hi3d = calls[1][1]
    assert hi3d[hi3d.index("--resolution") + 1] == "1024", hi3d


def test_text_is_drawn_by_the_app_not_the_engine() -> None:
    """The engine has no image model: a text request is refused with the reason,
    since the app draws the picture (Qwen-Image 2.1) and sends kind 'image'."""
    m, _ = _manager()
    m.registry.is_installed.return_value = True
    res = m.start_generate({"kind": "text", "prompt": "a jeep"})
    assert res["ok"] is False and "kind 'image'" in res["error"], res
