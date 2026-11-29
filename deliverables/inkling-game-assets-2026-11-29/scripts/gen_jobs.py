"""Generate through the app's own 3D job runner (engine.jobs.JobManager), as the chat
does, at a chosen resolution — the "after" for a fix to the 3D pipeline.

    python gen_jobs.py ENGINE_PY REGISTRY_JSON OUT RESOLUTION FINISH name=image.png ...

Copies each job's cutout.png, geometry.glb, geometry-preview.glb and model.glb into
OUT/<name>/ and writes OUT/summary.json (seconds per job, the progress lines).
"""
import json
import os
import shutil
import sys
import threading
import time
from pathlib import Path

ENGINE_PY, REGISTRY, OUT, RES, FINISH = sys.argv[1:6]
os.environ["HF_HOME"] = str(Path.home() / ".cache" / "bobble" / "gen3d" / "hf")
sys.path.insert(0, ENGINE_PY)
from engine.jobs import JobManager  # noqa: E402
from engine.registry import Registry  # noqa: E402

out = Path(OUT); out.mkdir(parents=True, exist_ok=True)
registry = Registry.load(Path(REGISTRY), Path.home() / ".cache" / "bobble" / "gen3d")


class Bus:
    def __init__(self):
        self.done = threading.Event(); self.error = None; self.lines = []

    def publish(self, ev):
        if ev.get("type") != "job":
            return
        msg = ev.get("message") or ""
        if msg and (not self.lines or self.lines[-1] != msg):
            self.lines.append(msg)
            print(f"[{time.strftime('%H:%M:%S')}] {ev.get('stage')}: {msg[:150]}", flush=True)
        if ev.get("error"):
            self.error = str(ev["error"])
        if ev.get("done"):
            self.done.set()


summary = {}
sandbox = out / "_jobs"; sandbox.mkdir(exist_ok=True)
bus = Bus()
manager = JobManager(registry, bus, sandbox)
for arg in sys.argv[6:]:
    name, image = arg.split("=", 1)
    bus.done.clear(); bus.error = None; bus.lines = []
    t0 = time.time()
    res = manager.start_generate({"kind": "image", "imagePaths": [image], "resolution": RES,
                                  "texture": FINISH != "grey", "refine": False, "finish": FINISH})
    if not res.get("ok"):
        summary[name] = {"error": str(res)}; continue
    bus.done.wait()
    job_dir = sandbox / res["jobId"]
    dest = out / name; dest.mkdir(exist_ok=True)
    for f in ("cutout.png", "geometry.glb", "geometry-preview.glb", "model.glb"):
        if (job_dir / f).exists():
            shutil.copy2(job_dir / f, dest / f)
    summary[name] = {"seconds": round(time.time() - t0, 1), "error": bus.error, "lines": bus.lines}
    (out / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
manager.release_warm("done")
print("GEN-JOBS-DONE", flush=True)
