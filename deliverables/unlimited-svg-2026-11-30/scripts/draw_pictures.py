"""Draw the test pictures with the app's own image model (Qwen-Image 2.1 Turbo te8).

    python draw_pictures.py PICTURES_JSON OUT_DIR

The same mflux command the app's worker builds for Turbo (catalog: command
mflux-generate-qwen-2.1, --base-model qwen-image-2.1-turbo, 8 steps, 1024²,
--low-ram), from the app's env, offline, with the process tree's peak physical
footprint (proc_pid_rusage, which counts Metal buffers) and wall time.
"""
from __future__ import annotations

import ctypes, json, os, subprocess, sys, threading, time
from pathlib import Path

_libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")


class _R(ctypes.Structure):
    _fields_ = [("u", ctypes.c_uint8 * 16)] + [(n, ctypes.c_uint64) for n in "a b c d e f g fp".split()] + [("r", ctypes.c_uint64 * 40)]


def footprint(pid: int) -> int:
    r = _R()
    return int(r.fp) if _libc.proc_pid_rusage(pid, 4, ctypes.byref(r)) == 0 else 0


def children(pid: int) -> list[int]:
    out = subprocess.run(["pgrep", "-P", str(pid)], capture_output=True, text=True).stdout.split()
    kids = [int(x) for x in out]
    return kids + [g for k in kids for g in children(k)]


def run_measured(cmd: list[str], env: dict) -> tuple[int, float, float, str]:
    t0 = time.time()
    p = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    peak, done = [0], [False]

    def sample() -> None:
        while not done[0]:
            peak[0] = max(peak[0], footprint(p.pid) + sum(footprint(c) for c in children(p.pid)))
            time.sleep(0.2)

    th = threading.Thread(target=sample, daemon=True)
    th.start()
    out, _ = p.communicate()
    done[0] = True
    th.join(1)
    return p.returncode, time.time() - t0, peak[0] / 1024**3, out[-1200:]


def main() -> None:
    items = json.loads(Path(sys.argv[1]).read_text())
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    home = Path.home()
    envbin = home / ".cache/bobble/gen/envs/image-qwen21/bin"
    model = home / "Bobble/Models/Image/Generation/qwen-image-2.1-turbo-mflux-4bit-te8"
    env = dict(os.environ, HF_HOME=str(home / ".cache/bobble/gen3d/hf"), HF_HUB_OFFLINE="1")
    env["PATH"] = str(envbin) + os.pathsep + env.get("PATH", "")
    log = out / "draws.jsonl"
    for it in items:
        png = out / f"{it['id']}.png"
        if png.exists():
            continue
        cmd = [str(envbin / "mflux-generate-qwen-2.1"), "--model", str(model), "--base-model", "qwen-image-2.1-turbo",
               "--prompt", it["prompt"], "--width", "1024", "--height", "1024", "--steps", "8",
               "--seed", str(it["seed"]), "--low-ram", "--output", str(png)]
        code, secs, peak, tail = run_measured(cmd, env)
        row = {"id": it["id"], "exit": code, "seconds": round(secs, 1), "peak_gb": round(peak, 2)}
        if code != 0:
            row["error"] = tail
        with log.open("a") as f:
            f.write(json.dumps(row) + "\n")
        print(json.dumps(row), flush=True)


if __name__ == "__main__":
    main()
