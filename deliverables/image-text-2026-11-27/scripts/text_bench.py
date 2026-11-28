"""Words in the picture: draw each prompt, read it back with Apple Vision, reroll if wrong.

    python text_bench.py RECIPE_JSON PROMPTS_JSON OUT_DIR OCR_HELPER [--reroll N]

RECIPE_JSON: {"name", "bin" (env bin dir), "command", "model", "baseModel", "steps"}.
Every draw runs the mflux command the app's worker builds (1024², --low-ram, the
recipe's steps), with HF_HOME at the app's hub, and is measured for wall time and
the PROCESS TREE's peak physical footprint (proc_pid_rusage: on Apple Silicon it
includes Metal buffers, which RSS does not). The reading is pi-mac's Vision OCR
(accurate, language correction OFF: a check wants what is painted). A phrase
passes when consecutive recognised words spell it exactly (text-check.ts rules).
Writes OUT_DIR/results.jsonl, one line per draw.
"""

from __future__ import annotations

import ctypes
import json
import os
import subprocess
import sys
import threading
import time
import unicodedata
from pathlib import Path

import psutil

_libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")


class _R(ctypes.Structure):
    _fields_ = [("u", ctypes.c_uint8 * 16)] + [
        (n, ctypes.c_uint64) for n in "a b c d e f g fp".split()
    ] + [("r", ctypes.c_uint64 * 40)]


def footprint(pid: int) -> int:
    r = _R()
    return int(r.fp) if _libc.proc_pid_rusage(pid, 4, ctypes.byref(r)) == 0 else 0


def run_measured(cmd: list[str], env: dict) -> tuple[int, float, float, str]:
    t0 = time.time()
    p = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    peak = [0]
    done = [False]

    def sample() -> None:
        proc = psutil.Process(p.pid)
        while not done[0]:
            try:
                tot = footprint(p.pid) + sum(footprint(c.pid) for c in proc.children(recursive=True))
            except psutil.NoSuchProcess:
                break
            peak[0] = max(peak[0], tot)
            time.sleep(0.1)

    th = threading.Thread(target=sample, daemon=True)
    th.start()
    out, _ = p.communicate()
    done[0] = True
    th.join(1)
    return p.returncode, time.time() - t0, peak[0] / 1024**3, out[-1500:]


def normalise(s: str) -> str:
    s = unicodedata.normalize("NFKD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).upper()
    return "".join(ch for ch in s if ch.isalnum())


def fold(s: str) -> str:
    """O and 0, I and 1 are one painted letter (the app's rule, text-check.ts)."""
    return s.replace("O", "0").replace("I", "1")


def missing(wanted: list[str], lines: list[list[str]]) -> list[str]:
    words = [fold(normalise(w)) for line in lines for w in line]
    words = [w for w in words if w]
    out = []
    for phrase in wanted:
        target = fold(normalise(phrase))
        found = False
        for i in range(len(words)):
            run = ""
            for j in range(i, len(words)):
                run += words[j]
                if run == target:
                    found = True
                    break
                if len(run) >= len(target):
                    break
            if found:
                break
        if not found:
            # Out of reading order (the app's rule, text-check.ts): a title over
            # several lines can come back line-shuffled; every word of the
            # phrase painted exactly, each matched once, is the same answer.
            parts = [fold(normalise(w)) for w in phrase.split()]
            parts = [w for w in parts if w]
            if len(parts) > 1:
                pool = list(words)
                ok = True
                for part in parts:
                    if part in pool:
                        pool.remove(part)
                    else:
                        ok = False
                        break
                found = ok
        if not found:
            out.append(phrase)
    return out


def _edits(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, row[0] = row[0], i
        for j in range(1, len(b) + 1):
            here = row[j]
            row[j] = min(here + 1, row[j - 1] + 1, prev + (a[i - 1] != b[j - 1]))
            prev = here
    return row[len(b)]


def unreadable(wanted: list[str], lines: list[list[str]]) -> bool:
    """The app's rule (text-check.ts): Latin words asked for, another script read
    back, and no Latin word read close to a missing one (that would be a misspelling)."""
    if not all(all(0x20 <= ord(c) <= 0x7E for c in w) for w in wanted):
        return False

    def foreign(w: str) -> bool:
        return any(ch.isalpha() and "LATIN" not in unicodedata.name(ch, "") for ch in w)

    read = [w for line in lines for w in line]
    if not any(foreign(w) for w in read):
        return False
    latin = [fold(normalise(w)) for w in read if not foreign(w)]
    latin = [w for w in latin if w]
    for phrase in missing(wanted, lines):
        for part in (fold(normalise(w)) for w in phrase.split()):
            if not part or part in latin:
                continue
            near = max(1, len(part) // 4)
            if any(_edits(w, part) <= near for w in latin):
                return False
    return True


def ocr(helper: str, image: str) -> tuple[list[list[str]], float]:
    t0 = time.time()
    params = json.dumps({"image": image, "level": "accurate", "correction": False, "words": True})
    res = subprocess.run([helper, "--vision", "ocr", params], capture_output=True, text=True, timeout=180)
    secs = time.time() - t0
    data = json.loads(res.stdout or "{}")
    lines = []
    for line in (data.get("result") or {}).get("lines") or []:
        words = [w.get("text", "") for w in line.get("words") or []] or [line.get("text", "")]
        lines.append(words)
    return lines, secs


def retry_seed(base: int, attempt: int) -> int:
    return (base + attempt * 7_919_311) % 1_000_000_000


def main() -> None:
    recipe = json.loads(Path(sys.argv[1]).read_text())
    prompts = json.loads(Path(sys.argv[2]).read_text())
    out_dir = Path(sys.argv[3])
    helper = sys.argv[4]
    reroll = int(sys.argv[sys.argv.index("--reroll") + 1]) if "--reroll" in sys.argv else 0
    out_dir.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ)
    env["HF_HOME"] = str(Path.home() / ".cache" / "bobble" / "gen3d" / "hf")
    env["PATH"] = recipe["bin"] + os.pathsep + env.get("PATH", "")
    env["HF_HUB_OFFLINE"] = "1"
    results = out_dir / "results.jsonl"
    # A rerun after the guards killed one picks up where it stopped: a prompt
    # whose last row passed, or used every attempt, is done.
    finished = set()
    if results.exists():
        for line in results.read_text().splitlines():
            row = json.loads(line)
            if row["ok"] or row.get("unreadable") or row["attempt"] >= reroll:
                finished.add(row["id"])
    for item in prompts:
        if item["id"] in finished:
            continue
        wanted = item["words"]
        for attempt in range(reroll + 1):
            seed = retry_seed(item["seed"], attempt)
            png = out_dir / f"{item['id']}-a{attempt}-s{seed}.png"
            cmd = [
                os.path.join(recipe["bin"], recipe["command"]),
                "--model", recipe["model"],
                "--base-model", recipe["baseModel"],
                "--prompt", item["prompt"],
                "--width", "1024", "--height", "1024",
                "--steps", str(recipe["steps"]),
                "--seed", str(seed),
                "--low-ram",
                "--output", str(png),
            ]
            code, secs, peak, tail = run_measured(cmd, env)
            lines, ocr_secs = ([], 0.0)
            miss = wanted
            if code == 0 and png.exists():
                lines, ocr_secs = ocr(helper, str(png))
                miss = missing(wanted, lines)
            row = {
                "recipe": recipe["name"], "id": item["id"], "attempt": attempt, "seed": seed,
                "exit": code, "seconds": round(secs, 1), "peak_gb": round(peak, 2),
                "ocr_seconds": round(ocr_secs, 2), "wanted": wanted, "read": lines,
                "missing": miss, "ok": code == 0 and not miss, "image": str(png),
                "unreadable": bool(miss) and unreadable(wanted, lines),
            }
            if code != 0:
                row["error"] = tail
            with results.open("a") as f:
                f.write(json.dumps(row) + "\n")
            print(json.dumps({k: row[k] for k in ("recipe", "id", "attempt", "seconds", "peak_gb", "ok", "missing")}), flush=True)
            # the app keeps a picture its reader could not read (no redraw)
            if row["ok"] or row["unreadable"] or code != 0:
                break


if __name__ == "__main__":
    main()
