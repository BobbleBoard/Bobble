"""What does TRELLIS's background removal leave behind? One BiRefNet cut-out, measured.

    cd <trellis2-apple tree> && .venv/bin/python cutout_mem.py IMAGE cpu|mps

Prints the process footprint before, at the peak, and after the cut-out (and
after emptying the MPS cache on mps). Run it with and without MallocLargeCache=0
in the environment to see whether macOS's large-block cache is what holds the
memory afterwards.
"""

from __future__ import annotations

import ctypes
import gc
import os
import sys
import threading
import time

sys.path.insert(0, os.getcwd())

_libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")


class _R(ctypes.Structure):
    _fields_ = [("u", ctypes.c_uint8 * 16)] + [
        (n, ctypes.c_uint64) for n in "a b c d e f g fp".split()
    ] + [("r", ctypes.c_uint64 * 40)]


def gb() -> float:
    r = _R()
    _libc.proc_pid_rusage(os.getpid(), 4, ctypes.byref(r))
    return r.fp / 1024**3


peak = [0.0]
stop = [False]


def sample() -> None:
    while not stop[0]:
        peak[0] = max(peak[0], gb())
        time.sleep(0.05)


import torch  # noqa: E402
from PIL import Image  # noqa: E402

from trellis2.pipelines.rembg import BiRefNet  # noqa: E402

image_path, device = sys.argv[1], sys.argv[2]
m = BiRefNet("ZhengPeng7/BiRefNet")
m.model.float()
print(f"loaded          {gb():5.2f} GB  (MallocLargeCache={os.environ.get('MallocLargeCache', 'default')})", flush=True)
threading.Thread(target=sample, daemon=True).start()
img = Image.open(image_path).convert("RGB")
t0 = time.time()
m.to(device)
out = m(img)
if device == "mps":
    torch.mps.synchronize()
secs = time.time() - t0
m.cpu()
gc.collect()
after = gb()
if device == "mps":
    torch.mps.empty_cache()
emptied = gb()
stop[0] = True
print(f"{device}: {secs:5.1f} s · peak {peak[0]:5.2f} GB · after {after:5.2f} GB · after empty_cache {emptied:5.2f} GB", flush=True)
