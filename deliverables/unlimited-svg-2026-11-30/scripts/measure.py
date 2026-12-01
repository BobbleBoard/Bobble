"""Run a command and record its process tree's peak physical footprint and wall time.

    python measure.py OUT_JSON -- CMD ARGS...

proc_pid_rusage's phys_footprint counts Metal buffers (RSS does not), so a
llama-server child or an MLX process is measured with its GPU memory.
"""
from __future__ import annotations

import ctypes
import json
import subprocess
import sys
import threading
import time

_libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")


class _R(ctypes.Structure):
    _fields_ = [("u", ctypes.c_uint8 * 16)] + [(n, ctypes.c_uint64) for n in "a b c d e f g fp".split()] + [
        ("r", ctypes.c_uint64 * 40)
    ]


def footprint(pid: int) -> int:
    r = _R()
    return int(r.fp) if _libc.proc_pid_rusage(pid, 4, ctypes.byref(r)) == 0 else 0


def tree(pid: int) -> list[int]:
    out = subprocess.run(["pgrep", "-P", str(pid)], capture_output=True, text=True).stdout.split()
    kids = [int(x) for x in out]
    return [pid] + [g for k in kids for g in tree(k)]


def main() -> None:
    out_json = sys.argv[1]
    cmd = sys.argv[sys.argv.index("--") + 1 :]
    t0 = time.time()
    p = subprocess.Popen(cmd)
    peak, done = [0], [False]

    def sample() -> None:
        while not done[0]:
            peak[0] = max(peak[0], sum(footprint(x) for x in tree(p.pid)))
            time.sleep(0.25)

    threading.Thread(target=sample, daemon=True).start()
    code = p.wait()
    done[0] = True
    row = {"cmd": cmd[:2], "exit": code, "seconds": round(time.time() - t0, 1), "peak_tree_gb": round(peak[0] / 1024**3, 2)}
    with open(out_json, "w") as f:
        json.dump(row, f)
    print(json.dumps(row), flush=True)
    sys.exit(code)


if __name__ == "__main__":
    main()
