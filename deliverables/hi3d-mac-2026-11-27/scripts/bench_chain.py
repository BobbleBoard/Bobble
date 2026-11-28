"""Run ONE generation through the engine's real job runner and measure each stage.

    python bench_chain.py ENGINE_PY REGISTRY_JSON OUT_JSON IMAGE RES TEXTURE REFINE

ENGINE_PY is packages/gen3d-engine/python. RES is low|medium. TEXTURE and REFINE
are 0|1. The chain is exactly what the app runs (engine/jobs.py JobManager, the
same workers and arguments); this only adds a clock and a memory sampler.

Peak memory is the PROCESS TREE's physical footprint (proc_pid_rusage, the
figure Activity Monitor shows; on Apple Silicon it includes Metal buffers,
which RSS does not), sampled at 10 Hz and attributed to whichever stage the
job last reported. Workers run cold (PI_GEN3D_WARM=0): the first generation of
a session, which is the honest number.
"""

from __future__ import annotations

import ctypes
import json
import os
import sys
import threading
import time
from pathlib import Path

os.environ["PI_GEN3D_WARM"] = "0"
# The sidecar pins this before huggingface_hub is imported (server.py); the
# installed-checks read the engine's hub through it.
os.environ["HF_HOME"] = str(Path.home() / ".cache" / "bobble" / "gen3d" / "hf")

ENGINE_PY, REGISTRY, OUT, IMAGE, RES, TEXTURE, REFINE = sys.argv[1:8]
sys.path.insert(0, ENGINE_PY)

import psutil  # noqa: E402

from engine.jobs import JobManager  # noqa: E402
from engine.registry import Registry  # noqa: E402

_libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")


class _Rusage(ctypes.Structure):
    _fields_ = [("ri_uuid", ctypes.c_uint8 * 16)] + [
        (n, ctypes.c_uint64)
        for n in (
            "ri_user_time ri_system_time ri_pkg_idle_wkups ri_interrupt_wkups ri_pageins "
            "ri_wired_size ri_resident_size ri_phys_footprint"
        ).split()
    ] + [("_rest", ctypes.c_uint64 * 40)]


def footprint(pid: int) -> int:
    info = _Rusage()
    if _libc.proc_pid_rusage(pid, 4, ctypes.byref(info)) != 0:
        return 0
    return int(info.ri_phys_footprint)


class Bus:
    def __init__(self) -> None:
        self.events: list[dict] = []
        self.stage = "start"
        self.last_msg = ""
        self.done = threading.Event()

    def publish(self, ev: dict) -> None:
        ev = {**ev, "t": time.time()}
        self.events.append(ev)
        if ev.get("type") == "job":
            self.stage = ev.get("stage") or self.stage
            msg = ev.get("message") or ""
            # Every new message, as it happens (a guard kill leaves no summary):
            # the trace says which step was running when the memory moved.
            if msg and msg != self.last_msg:
                self.last_msg = msg
                print(f"[{time.strftime('%H:%M:%S')}] {self.stage}: {msg[:160]}", flush=True)
            if ev.get("stageDone") or ev.get("artifact") or ev.get("error"):
                print(f"[{time.strftime('%H:%M:%S')}] {self.stage}: {msg} {ev.get('artifact') or ''} "
                      f"{ev.get('error') or ''}", flush=True)
            if ev.get("done"):
                self.done.set()


cache = Path.home() / ".cache" / "bobble" / "gen3d"
registry = Registry.load(Path(REGISTRY), cache)
bus = Bus()
sandbox = Path(OUT).parent / "jobs"
sandbox.mkdir(parents=True, exist_ok=True)
manager = JobManager(registry, bus, sandbox)

peaks: dict[str, int] = {}
me = psutil.Process()


def sample() -> None:
    while not bus.done.is_set():
        total = 0
        for child in me.children(recursive=True):
            total += footprint(child.pid)
        stage = bus.stage
        if total > peaks.get(stage, 0) + 512 * 1024**2 or (total > peaks.get(stage, 0) and total > 12 * 1024**3):
            print(f"[{time.strftime('%H:%M:%S')}] MEM {total / 1024**3:.2f} GB in {stage} after: {bus.last_msg[:120]}", flush=True)
        peaks[stage] = max(peaks.get(stage, 0), total)
        time.sleep(0.1)


t0 = time.time()
res = manager.start_generate({
    "kind": "image",
    "imagePaths": [IMAGE],
    "resolution": RES,
    "texture": TEXTURE == "1",
    "refine": REFINE == "1",
    "finish": "pbr",
})
print("start:", res, flush=True)
if not res.get("ok"):
    sys.exit(1)
threading.Thread(target=sample, daemon=True).start()
bus.done.wait()
total_s = time.time() - t0

# Stage seconds: from the stage's first event to the next stage's first event.
firsts: list[tuple[str, float]] = []
for ev in bus.events:
    if ev.get("type") != "job":
        continue
    if not firsts or firsts[-1][0] != ev["stage"]:
        firsts.append((ev["stage"], ev["t"]))
stages = []
for i, (stage, start) in enumerate(firsts):
    end = firsts[i + 1][1] if i + 1 < len(firsts) else bus.events[-1]["t"]
    stages.append({"stage": stage, "seconds": round(end - start, 1),
                   "peak_gb": round(peaks.get(stage, 0) / 1024**3, 2)})
artifacts = [ev["artifact"] for ev in bus.events if ev.get("artifact")]
errors = [ev.get("error") for ev in bus.events if ev.get("error")]
result = {"image": IMAGE, "resolution": RES, "texture": TEXTURE == "1", "refine": REFINE == "1",
          "total_seconds": round(total_s, 1), "stages": stages, "artifacts": artifacts,
          "errors": errors, "job_id": res.get("jobId")}
Path(OUT).write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps(result, indent=2), flush=True)
# A job that reported errors is a failed run, whatever the event bus did.
if errors or not artifacts:
    sys.exit(3)
