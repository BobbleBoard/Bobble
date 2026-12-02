"""Unlimited-SVG on MPS, one picture at a time, in segments.

    python usvg_seg.py PYTHON MODEL_DIR OUT_DIR IMAGE... [--temp T] [--max-segments N]

MEASURED 2026-11-30: under torch 2.6 on MPS the process footprint grows ~4 MB
per generated token whatever the allocator cache does (14 -> 19 GB over 1,217
tokens), and it is not given back between pictures (the next picture started at
21 GB). It looks like a compiled graph kept for every new KV length. So each
picture gets fresh processes: one generates until its memory guard stops it
(`mem`), saves the token ids, and the next reads the picture and those ids back
and goes on (greedy, so the continuation is the same). A process exit is the
only thing that returns the memory.

Writes the worker's rows (one per segment) to OUT_DIR/results.jsonl and one
row per picture to OUT_DIR/summary.jsonl: tokens, segments, wall seconds
(loads and re-reads included), decode tok/s, peak footprint, stop.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent


def last_row(out: Path, name: str) -> dict:
    rows = [json.loads(x) for x in (out / "results.jsonl").read_text().splitlines() if x.strip()]
    return [r for r in rows if r["name"] == name][-1]


def main() -> None:
    args = sys.argv[1:]
    extra: list[str] = []
    max_seg = 8
    if "--temp" in args:
        i = args.index("--temp"); extra += ["--temp", args[i + 1]]; del args[i : i + 2]
    if "--max-segments" in args:
        i = args.index("--max-segments"); max_seg = int(args[i + 1]); del args[i : i + 2]
    py, model, out, images = args[0], args[1], Path(args[2]), args[3:]
    out.mkdir(parents=True, exist_ok=True)
    for img in images:
        name = Path(img).stem
        ids_file = out / f"{name}.ids.json"
        if ids_file.exists():
            ids_file.unlink()
        wall, decode, segs, peak = 0.0, 0.0, 0, 0.0
        row: dict = {}
        while segs < max_seg:
            t0 = time.time()
            cmd = [py, str(HERE / "usvg_mps.py"), model, str(out), img, "--cap-s", "900"] + extra
            if segs > 0:
                cmd.append("--resume")
            with (out / "log.txt").open("a") as log:
                subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT)
            wall += time.time() - t0
            segs += 1
            row = last_row(out, name)
            decode += row.get("decode_s", 0.0)
            peak = max(peak, row.get("peak_gb", 0.0))
            if not str(row.get("stop", "")).startswith("mem") or row.get("segment_tokens", 0) <= 1:
                break
        summary = {"image": Path(img).name, "name": name, "quant": "BF16", "device": "mps", "tokens": row.get("tokens"),
                   "segments": segs, "total_s": round(wall, 1), "decode_s": round(decode, 1),
                   "tok_s": round(row.get("tokens", 0) / decode, 1) if decode else 0.0, "peak_gb": round(peak, 2),
                   "stop": row.get("stop"), "svg_complete": row.get("svg_complete"), "xml_valid": row.get("xml_valid")}
        with (out / "summary.jsonl").open("a") as f:
            f.write(json.dumps(summary) + "\n")
        print(json.dumps(summary), flush=True)


if __name__ == "__main__":
    main()
