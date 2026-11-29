"""Hi3D on the Mac: which part of the chain makes the ring artifacts?

    python variant_study.py ENGINE_PY REGISTRY_JSON OUT_DIR VARIANT_DIRS_JSON IMAGE [IMAGE ...]

For every picture: TRELLIS.2 geometry at 512 through the engine's real job
runner (no texture, no refine), then Hi3D at 512 straight through
hi3d_worker.py on that same geometry, once per configuration:

    w8a8      the app's choice on an M5 (sealed hand-off)
    w8a8-raw  the same on TRELLIS's own surface (--seal off): the seal A/B
    int8      affine 8-bit weights, fp16 compute (sealed)
    fp16      the port's reference configuration (sealed)
    fp16-raw  fp16 on TRELLIS's own surface (--seal off)

and the sealed hull Hi3D is handed, saved as sealed.glb, so a render shows
what the seal itself does. Same cut-out, same seed (0) for every run.

VARIANT_DIRS_JSON maps a configuration name to its assembled --model-dir.
Writes OUT_DIR/<name>/{geometry.glb,cutout.png,sealed.glb,<config>/refined.glb}
and OUT_DIR/summary.json (seconds and faces per run).
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

ENGINE_PY, REGISTRY, OUT_DIR, VARIANT_DIRS = sys.argv[1:5]
IMAGES = sys.argv[5:]
os.environ["HF_HOME"] = str(Path.home() / ".cache" / "bobble" / "gen3d" / "hf")
sys.path.insert(0, ENGINE_PY)

from engine.jobs import JobManager  # noqa: E402
from engine.registry import Registry  # noqa: E402

out = Path(OUT_DIR)
out.mkdir(parents=True, exist_ok=True)
variants: dict[str, str] = json.loads(Path(VARIANT_DIRS).read_text())
cache = Path.home() / ".cache" / "bobble" / "gen3d"
registry = Registry.load(Path(REGISTRY), cache)
hi3d_py = str(registry.hi3d_python())
hi3d_cwd = str(registry.hi3d_dir())
worker = str(Path(ENGINE_PY) / "workers" / "hi3d_worker.py")


class Bus:
    def __init__(self) -> None:
        self.done = threading.Event()
        self.error: str | None = None
        self.last = ""

    def publish(self, ev: dict) -> None:
        if ev.get("type") != "job":
            return
        msg = ev.get("message") or ""
        if msg and msg != self.last:
            self.last = msg
            print(f"[{time.strftime('%H:%M:%S')}] {ev.get('stage')}: {msg[:140]}", flush=True)
        if ev.get("error"):
            self.error = str(ev.get("error"))
        if ev.get("done"):
            self.done.set()


summary: dict[str, dict] = {}
summary_path = out / "summary.json"
if summary_path.exists():
    summary = json.loads(summary_path.read_text())


def save() -> None:
    summary_path.write_text(json.dumps(summary, indent=2) + "\n")


# ── 1. geometry for every picture, one job runner ─────────────────────────────
sandbox = out / "_jobs"
sandbox.mkdir(exist_ok=True)
for image in IMAGES:
    name = Path(image).stem
    dest = out / name
    if (dest / "geometry.glb").exists():
        continue
    bus = Bus()
    manager = JobManager(registry, bus, sandbox)
    t0 = time.time()
    res = manager.start_generate(
        {"kind": "image", "imagePaths": [image], "resolution": "low", "texture": False,
         "refine": False, "finish": "pbr"}
    )
    print(f"{name}: start {res}", flush=True)
    if not res.get("ok"):
        summary.setdefault(name, {})["geometry_error"] = str(res)
        save()
        continue
    bus.done.wait()
    manager.release_warm("study: geometry done")
    job_dir = sandbox / res["jobId"]
    dest.mkdir(exist_ok=True)
    for f in ("geometry.glb", "cutout.png"):
        if (job_dir / f).exists():
            shutil.copy2(job_dir / f, dest / f)
    summary.setdefault(name, {})["geometry_s"] = round(time.time() - t0, 1)
    if bus.error:
        summary[name]["geometry_error"] = bus.error
    save()

# ── 2. the sealed hull Hi3D is handed, saved to look at ───────────────────────
SEAL = """
import sys, time
sys.path.insert(0, sys.argv[1])
import hi3d_worker as hw
coarse = hw.load_mesh(__import__('pathlib').Path(sys.argv[2]))
t = time.perf_counter()
closed = hw.make_watertight(coarse)
closed.export(sys.argv[3])
print(f"sealed {len(coarse.faces)} -> {len(closed.faces)} faces in {time.perf_counter()-t:.0f}s, "
      f"watertight={closed.is_watertight}, volume ratio={closed.volume/max(coarse.bounding_box.volume,1e-12):.3f}")
"""
for image in IMAGES:
    name = Path(image).stem
    dest = out / name
    if not (dest / "geometry.glb").exists() or (dest / "sealed.glb").exists():
        continue
    r = subprocess.run(
        [hi3d_py, "-c", SEAL, str(Path(worker).parent), str(dest / "geometry.glb"),
         str(dest / "sealed.glb")],
        capture_output=True, text=True, cwd=hi3d_cwd,
    )
    print(f"{name}: {r.stdout.strip()} {r.stderr.strip()[-300:]}", flush=True)
    summary.setdefault(name, {})["seal"] = r.stdout.strip()
    save()

# ── 3. Hi3D per configuration on the same geometry and cut-out ─────────────────
RUN_TIMEOUT_S = 900
CONFIGS = [("w8a8", "on"), ("w8a8-raw", "off"), ("int8", "on"), ("fp16", "on"), ("fp16-raw", "off")]
for image in IMAGES:
    name = Path(image).stem
    dest = out / name
    if not (dest / "geometry.glb").exists():
        continue
    for config, seal in CONFIGS:
        weights = variants.get(config.removesuffix("-raw"))
        run_dir = dest / config
        if weights is None or (run_dir / "refined.glb").exists():
            continue
        run_dir.mkdir(exist_ok=True)
        t0 = time.time()
        # A run that hangs is recorded and the study moves on (SEEN: the
        # soldier on w8a8 with the seal off ran 76 min before it was killed).
        try:
            r = subprocess.run(
                [hi3d_py, worker, "--mesh", str(dest / "geometry.glb"),
                 "--image", str(dest / "cutout.png"), "--out-dir", str(run_dir),
                 "--model-dir", weights, "--resolution", "512", "--seed", "0", "--seal", seal],
                capture_output=True, text=True, cwd=hi3d_cwd, timeout=RUN_TIMEOUT_S,
            )
        except subprocess.TimeoutExpired as err:
            out = (err.stdout or b"").decode() if isinstance(err.stdout, bytes) else (err.stdout or "")
            last = [ln for ln in out.splitlines() if ln.strip()][-3:]
            print(f"{name} {config}: TIMEOUT after {RUN_TIMEOUT_S}s; last lines {last}", flush=True)
            entry = summary.setdefault(name, {}).setdefault("hi3d", {})
            entry[config] = {"exit": "timeout", "seconds": RUN_TIMEOUT_S, "log": last}
            save()
            continue
        secs = round(time.time() - t0, 1)
        tail = [ln for ln in r.stdout.splitlines() if "error" in ln.lower() or "Refined" in ln][-2:]
        print(f"{name} {config}: exit {r.returncode} in {secs}s {tail}", flush=True)
        entry = summary.setdefault(name, {}).setdefault("hi3d", {})
        entry[config] = {"exit": r.returncode, "seconds": secs, "log": tail}
        metrics = run_dir / "refine.metrics.json"
        if metrics.exists():
            m = json.loads(metrics.read_text())
            entry[config]["variant"] = m.get("variant")
            entry[config]["faces"] = m.get("faces")
        save()
print("STUDY-DONE", flush=True)
