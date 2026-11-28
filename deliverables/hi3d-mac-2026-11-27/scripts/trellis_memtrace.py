"""Where does a TRELLIS geometry run spend its memory? A diagnostic wrapper.

    cd <geometry tool dir> && PI_GEN3D_MLX_WEIGHTS=... python trellis_memtrace.py WORKERS_DIR [worker args...]

Runs trellis_worker.main() unchanged, with each pipeline step wrapped to print,
before and after: the process's physical footprint, MLX's live (active) memory,
its buffer cache, and its peak since the last line. MEMTRACE_CACHE_LIMIT_GB set:
mx.set_cache_limit is applied first (the question being whether the cache, not
live tensors, makes the peak). Lines start with "MEMTRACE" on stderr.
"""

from __future__ import annotations

import ctypes
import os
import sys
import time

WORKERS = sys.argv[1]
sys.argv = [os.path.join(WORKERS, "trellis_worker.py"), *sys.argv[2:]]
sys.path.insert(0, WORKERS)

_libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")


class _R(ctypes.Structure):
    _fields_ = [("u", ctypes.c_uint8 * 16)] + [
        (n, ctypes.c_uint64) for n in "a b c d e f g fp".split()
    ] + [("r", ctypes.c_uint64 * 40)]


def footprint_gb() -> float:
    r = _R()
    _libc.proc_pid_rusage(os.getpid(), 4, ctypes.byref(r))
    return r.fp / 1024**3


import mlx.core as mx  # noqa: E402

limit = os.environ.get("MEMTRACE_CACHE_LIMIT_GB")
if limit is not None:
    mx.set_cache_limit(int(float(limit) * 1024**3))

T0 = time.time()


def line(tag: str) -> None:
    print(
        f"MEMTRACE {time.time() - T0:6.1f}s {tag:<34} footprint {footprint_gb():5.2f} GB · "
        f"mlx active {mx.get_active_memory() / 1024**3:5.2f} cache {mx.get_cache_memory() / 1024**3:5.2f} "
        f"peak {mx.get_peak_memory() / 1024**3:5.2f} GB",
        file=sys.stderr,
        flush=True,
    )
    mx.reset_peak_memory()


def wrap(owner, name: str) -> None:
    fn = getattr(owner, name, None)
    if fn is None:
        return

    def traced(*a, **k):
        line(f"> {name}")
        try:
            return fn(*a, **k)
        finally:
            line(f"< {name}")

    setattr(owner, name, traced)


import trellis_worker as tw  # noqa: E402  (sets up the import path for trellis2)
from trellis2.pipelines.trellis2_image_to_3d import Trellis2ImageTo3DPipeline as P  # noqa: E402

for n in (
    "preprocess_image",
    "get_cond",
    "sample_sparse_structure",
    "sample_shape_slat",
    "sample_tex_slat",
    "decode_shape_slat",
    "decode_tex_slat",
    "decode_latent",
):
    wrap(P, n)

for n in ("cut_out", "weld_and_clean", "export_untextured_glb", "export_preview_glb", "save_voxels"):
    wrap(tw, n)

line("start")
tw.main()
line("end")
