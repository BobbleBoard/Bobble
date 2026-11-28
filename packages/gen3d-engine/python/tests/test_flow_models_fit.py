"""A TRELLIS job holds only the flow models its pipeline type uses.

Each flow model is a 1.3B bf16 DiT (~2.6 GB). A 512 job that also held the two
1024 ones peaked at 19.4 GB of the process tree on a 24 GB Mac and the memory
guard killed it. A served worker swaps the 1024 pair in for a 1024 job and out
again for the next 512 job.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "workers"))

import trellis_worker as tw  # noqa: E402

NAMES = (
    "sparse_structure_flow_model",
    "sparse_structure_decoder",
    "shape_slat_flow_model_512",
    "shape_slat_flow_model_1024",
    "tex_slat_flow_model_512",
    "tex_slat_flow_model_1024",
    "shape_slat_decoder",
    "tex_slat_decoder",
)


class _Pipeline:
    def __init__(self, names):
        self.models = {n: f"model:{n}" for n in names}


def _fit(pipeline, kind):
    loaded = []

    def load(name):
        loaded.append(name)
        return f"model:{name}"

    old = os.environ.get("PI_GEN3D_MLX_WEIGHTS")
    os.environ["PI_GEN3D_MLX_WEIGHTS"] = "/weights"
    try:
        tw.fit_models_to_job(pipeline, kind, load_model=load, all_names=NAMES)
    finally:
        if old is None:
            os.environ.pop("PI_GEN3D_MLX_WEIGHTS", None)
        else:
            os.environ["PI_GEN3D_MLX_WEIGHTS"] = old
    return loaded


def test_a_512_job_drops_the_1024_flow_models():
    p = _Pipeline(NAMES)
    assert _fit(p, "512") == []
    assert "shape_slat_flow_model_1024" not in p.models
    assert "tex_slat_flow_model_1024" not in p.models
    assert "shape_slat_flow_model_512" in p.models
    assert "sparse_structure_flow_model" in p.models


def test_a_1024_job_after_a_512_one_loads_them_back():
    p = _Pipeline(NAMES)
    _fit(p, "512")
    loaded = _fit(p, "1024_cascade")
    assert sorted(loaded) == ["shape_slat_flow_model_1024", "tex_slat_flow_model_1024"]
    # the cascade still runs the 512 shape model; only the 512 texture one goes
    assert "shape_slat_flow_model_512" in p.models
    assert "tex_slat_flow_model_512" not in p.models


def test_every_type_keeps_what_upstream_run_reads():
    # what Trellis2ImageTo3DPipeline.run indexes per type
    used = {
        "512": {"shape_slat_flow_model_512", "tex_slat_flow_model_512"},
        "1024": {"shape_slat_flow_model_1024", "tex_slat_flow_model_1024"},
        "1024_cascade": {
            "shape_slat_flow_model_512",
            "shape_slat_flow_model_1024",
            "tex_slat_flow_model_1024",
        },
        "1536_cascade": {
            "shape_slat_flow_model_512",
            "shape_slat_flow_model_1024",
            "tex_slat_flow_model_1024",
        },
    }
    for kind, needs in used.items():
        assert not needs & set(tw.UNUSED_FLOW_MODELS[kind]), kind


def test_the_pytorch_pipeline_is_left_alone():
    p = _Pipeline(NAMES)
    old = os.environ.pop("PI_GEN3D_MLX_WEIGHTS", None)
    try:
        tw.fit_models_to_job(p, "512", load_model=lambda n: n, all_names=NAMES)
    finally:
        if old is not None:
            os.environ["PI_GEN3D_MLX_WEIGHTS"] = old
    assert set(p.models) == set(NAMES)
