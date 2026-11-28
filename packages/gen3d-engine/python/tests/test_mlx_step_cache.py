"""TRELLIS on MLX empties MLX's buffer cache after every pipeline step.

Across steps the buffer shapes change, so the cache only grows: a 512 geometry
run peaked at 19.3 GB with 10.3 GB of live arrays and the memory guard killed
it. A hard cache limit slowed every step; clearing at step boundaries does not.
"""

from __future__ import annotations

import sys
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "workers"))

import trellis_worker as tw  # noqa: E402


class _Pipeline:
    def __init__(self):
        self.calls = []

    def get_cond(self, *_a):
        self.calls.append("get_cond")
        return "cond"

    def sample_sparse_structure(self, *_a):
        self.calls.append("ss")
        raise RuntimeError("boom")

    def decode_latent(self):
        # upstream calls the decoders through self, so the instance wrappers apply
        return self.decode_shape_slat(), self.decode_tex_slat()

    def decode_shape_slat(self):
        self.calls.append("shape")
        return "mesh"

    def decode_tex_slat(self):
        self.calls.append("tex")
        return "attrs"


def _with_fake_mlx(fn):
    cleared = []
    limits = [0]
    core = types.ModuleType("mlx.core")
    core.clear_cache = lambda: cleared.append(1)

    def set_cache_limit(n):
        before = limits[-1]
        limits.append(n)
        return before

    core.set_cache_limit = set_cache_limit
    core.limits = limits
    pkg = types.ModuleType("mlx")
    pkg.core = core
    saved = {k: sys.modules.get(k) for k in ("mlx", "mlx.core")}
    sys.modules["mlx"], sys.modules["mlx.core"] = pkg, core
    try:
        fn()
    finally:
        for k, v in saved.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v
    return cleared


def test_each_step_clears_the_cache_and_keeps_its_result():
    p = _Pipeline()
    out = {}
    seen_limits = []

    def run():
        tw.free_mlx_cache_between_steps(p)
        out["cond"] = p.get_cond("img")
        out["decoded"] = p.decode_latent()
        seen_limits.extend(sys.modules["mlx.core"].limits)

    cleared = _with_fake_mlx(run)
    assert out == {"cond": "cond", "decoded": ("mesh", "attrs")}
    assert p.calls == ["get_cond", "shape", "tex"]
    assert len(cleared) == 3
    # the decoders run under a small cache and hand the old limit back
    assert seen_limits == [0, tw.MLX_DECODE_CACHE_BYTES, 0, tw.MLX_DECODE_CACHE_BYTES, 0]


def test_a_failing_step_still_clears_and_raises():
    p = _Pipeline()
    raised = []

    def run():
        tw.free_mlx_cache_between_steps(p)
        try:
            p.sample_sparse_structure()
        except RuntimeError as err:
            raised.append(str(err))

    cleared = _with_fake_mlx(run)
    assert raised == ["boom"]
    assert len(cleared) == 1


class _Run:
    """A pipeline shaped like upstream's: models dict, an image encoder, steps."""

    def __init__(self):
        self.models = {
            n: object()
            for n in (
                "sparse_structure_flow_model",
                "sparse_structure_decoder",
                "shape_slat_flow_model_512",
                "shape_slat_flow_model_1024",
                "tex_slat_flow_model_1024",
                "shape_slat_decoder",
                "tex_slat_decoder",
            )
        }
        self.image_cond_model = object()

    def sample_sparse_structure(self):
        return "coords"

    def sample_shape_slat_cascade(self):
        return "shape"

    def sample_tex_slat(self):
        return "tex"

    def decode_shape_slat(self):
        assert "shape_slat_decoder" in self.models
        return "mesh"


def test_each_model_goes_once_its_step_is_done_and_the_decoders_stay():
    p = _Run()

    def run():
        tw.free_mlx_cache_between_steps(p)
        p.sample_sparse_structure()
        assert "sparse_structure_flow_model" not in p.models
        assert "sparse_structure_decoder" not in p.models
        assert p.image_cond_model is None
        assert "shape_slat_flow_model_1024" in p.models  # not used yet
        p.sample_shape_slat_cascade()
        assert "shape_slat_flow_model_512" not in p.models
        assert "shape_slat_flow_model_1024" not in p.models
        p.sample_tex_slat()
        assert "tex_slat_flow_model_1024" not in p.models
        assert p.decode_shape_slat() == "mesh"

    _with_fake_mlx(run)
    assert set(p.models) == {"shape_slat_decoder", "tex_slat_decoder"}
    # a served worker sees it must reload before its next job
    assert p.weights_released is True


def test_a_failed_step_drops_nothing():
    p = _Run()

    def boom():
        raise RuntimeError("boom")

    p.sample_sparse_structure = boom

    def run():
        tw.free_mlx_cache_between_steps(p)
        try:
            p.sample_sparse_structure()
        except RuntimeError:
            pass

    _with_fake_mlx(run)
    assert "sparse_structure_flow_model" in p.models
    assert not getattr(p, "weights_released", False)


def test_the_shape_cascade_runs_under_its_own_cache_cap():
    p = _Run()
    seen = []

    def run():
        tw.free_mlx_cache_between_steps(p)
        p.sample_shape_slat_cascade()
        seen.extend(sys.modules["mlx.core"].limits)

    _with_fake_mlx(run)
    # set to the cascade's cap for the step, then handed back
    assert seen == [0, tw.MLX_CAPPED_STEPS["sample_shape_slat_cascade"], 0]
    assert tw.MLX_CAPPED_STEPS["sample_shape_slat_cascade"] == 2 << 30
