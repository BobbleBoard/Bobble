"""Re-read a text_bench run's pictures under the app's current rule, without redrawing.

    python text_rescore.py IN_DIR OUT_DIR PI_MAC_HELPER

The run in IN_DIR was scored (and its rerolls driven) by an older rule. Each
prompt's pictures are read again with text_bench's matcher; the
rows kept stop at the first picture that now reads right, which is what the app
would have shown (a reroll it would not have drawn is dropped, with its time).
A picture whose reading is `unreadable` (Latin words asked for, another script
read back) is kept as the app keeps it.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import text_bench as tb  # noqa: E402


def main() -> None:
    src, dst, helper = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
    rows = {}
    for line in (src / "results.jsonl").read_text().splitlines():
        if line.strip():
            r = json.loads(line)
            rows[(r["id"], r["attempt"])] = r
    dst.mkdir(parents=True, exist_ok=True)
    out = []
    for pid in dict.fromkeys(p for (p, _a) in rows):
        attempts = sorted(a for (p, a) in rows if p == pid)
        for a in attempts:
            r = dict(rows[(pid, a)])
            if r["exit"] == 0 and Path(r["image"]).exists():
                lines, secs = tb.ocr(helper, r["image"])
                miss = tb.missing(r["wanted"], lines)
                r.update(read=lines, ocr_seconds=round(secs, 2), missing=miss, ok=not miss,
                         unreadable=bool(miss) and tb.unreadable(r["wanted"], lines),
                         rescored_from=rows[(pid, a)]["ok"])
            out.append(r)
            print(json.dumps({k: r.get(k) for k in ("id", "attempt", "ok", "rescored_from", "missing")}), flush=True)
            if r["ok"] or r.get("unreadable"):
                break
    (dst / "results.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out))


if __name__ == "__main__":
    main()
