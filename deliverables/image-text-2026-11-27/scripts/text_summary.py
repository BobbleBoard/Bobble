"""Summarise text_bench results per recipe: first-draw accuracy, rerolls, time.

    python text_summary.py RESULTS_DIR [RESULTS_DIR ...]

For each recipe: how many prompts the first draw spelled right; of the wrong
ones, how many a reroll fixed and after how many; seconds per draw (median);
the peak process-tree footprint; and the time a prompt took including its
rerolls and OCR, against one draw of the default (when its results are given).
"""

from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path


def load(d: str) -> dict:
    keep = {}
    for line in (Path(d) / "results.jsonl").read_text().splitlines():
        if line.strip():
            r = json.loads(line)
            keep[(r["id"], r["attempt"])] = r
    return keep


def main() -> None:
    runs = {}
    for d in sys.argv[1:]:
        rows = load(d)
        if rows:
            runs[next(iter(rows.values()))["recipe"]] = rows
    default_draw = None
    if "default-24" in runs:
        default_draw = statistics.median(r["seconds"] for r in runs["default-24"].values() if r["exit"] == 0)
    for name, rows in runs.items():
        ids = sorted({p for (p, _a) in rows})
        first_ok = [p for p in ids if rows.get((p, 0), {}).get("ok")]
        # a reading in another script is kept unjudged (the app's rule); its
        # pictures are judged by eye in the report, not counted here
        unread = [p for p in ids if (p, 0) in rows and rows[(p, 0)].get("unreadable")]
        wrong = [p for p in ids if (p, 0) in rows and not rows[(p, 0)]["ok"] and p not in unread]
        fixed = {p: a for p in wrong for a in (1, 2) if rows.get((p, a), {}).get("ok")}
        draws = [r["seconds"] for r in rows.values() if r["exit"] == 0]
        ocr = [r["ocr_seconds"] for r in rows.values() if r["exit"] == 0]
        peak = max((r["peak_gb"] for r in rows.values()), default=0)
        per_prompt = []
        for p in ids:
            att = [rows[(p, a)] for a in (0, 1, 2) if (p, a) in rows]
            per_prompt.append(sum(r["seconds"] + r["ocr_seconds"] for r in att))
        print(f"== {name}")
        print(f"  prompts {len(ids)} · first draw right {len(first_ok)}/{len(ids)}")
        if unread:
            print(f"  unreadable first (kept, judge by eye): {', '.join(unread)}")
        if wrong:
            print(f"  wrong first: {', '.join(wrong)}")
            print(f"  fixed by a reroll: {len(fixed)}/{len(wrong)} {fixed}")
        print(f"  draw median {statistics.median(draws):.1f} s · OCR median {statistics.median(ocr):.2f} s · peak {peak:.2f} GB")
        print(f"  per prompt incl. rerolls+OCR: median {statistics.median(per_prompt):.1f} s, max {max(per_prompt):.1f} s, mean {statistics.mean(per_prompt):.1f} s")
        if default_draw is not None and name != "default-24":
            print(f"  vs one default draw ({default_draw:.1f} s): mean {statistics.mean(per_prompt) / default_draw:.2f}×, worst {max(per_prompt) / default_draw:.2f}×")


if __name__ == "__main__":
    main()
