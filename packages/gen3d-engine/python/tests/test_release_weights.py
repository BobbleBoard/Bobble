"""TRELLIS on MLX frees its models before the in-process bake; a served worker reloads.

A 512 mug's 4096² bake ran with the models' ~10 GB still resident, climbed
past 16 GB and the memory guard killed it. MLX loads them again in ~6 s.
"""

from __future__ import annotations

import io
import json
import os
import sys
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "workers"))

import trellis_worker as tw  # noqa: E402


def _env(value):
    old = os.environ.get("PI_GEN3D_MLX_WEIGHTS")
    if value is None:
        os.environ.pop("PI_GEN3D_MLX_WEIGHTS", None)
    else:
        os.environ["PI_GEN3D_MLX_WEIGHTS"] = value
    return old


def _restore(old):
    _env(old)


def test_mlx_weights_are_released():
    p = types.SimpleNamespace(models={"a": 1, "b": 2}, image_cond_model=object(), rembg_model=object())
    old = _env("/weights")
    try:
        tw.release_pipeline_weights(p)
    finally:
        _restore(old)
    assert p.models == {}
    assert p.image_cond_model is None and p.rembg_model is None
    assert p.weights_released is True


def test_the_pytorch_pipeline_keeps_its_weights():
    p = types.SimpleNamespace(models={"a": 1}, image_cond_model="dino", rembg_model="birefnet")
    old = _env(None)
    try:
        tw.release_pipeline_weights(p)
    finally:
        _restore(old)
    assert p.models == {"a": 1} and p.image_cond_model == "dino"
    assert not getattr(p, "weights_released", False)


def test_a_served_worker_reloads_after_a_release():
    loads = []
    ran_on = []

    def fake_load():
        p = types.SimpleNamespace(models={"m": len(loads)}, weights_released=False)
        loads.append(p)
        return p

    def fake_run(pipeline, _args):
        ran_on.append(pipeline)
        pipeline.weights_released = True  # every job baked and let go

    saved = (tw.load_pipeline, tw.run_one, tw.emit, sys.stdin)
    tw.load_pipeline, tw.run_one, tw.emit = fake_load, fake_run, lambda **_k: None
    job = json.dumps(["--image", "/x.png", "--out-dir", "/tmp/x"])
    sys.stdin = io.StringIO(f"{job}\n{job}\n")
    try:
        tw._serve(tw._build_parser())
    finally:
        tw.load_pipeline, tw.run_one, tw.emit, sys.stdin = saved
    assert len(loads) == 2  # the startup load, then one reload for the second job
    assert ran_on == loads
