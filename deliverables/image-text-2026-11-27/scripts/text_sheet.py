"""Contact sheet for text_bench results: one row per prompt, one column per recipe
(first draw, then any rerolls), each tile captioned with what Apple Vision read.

    python text_sheet.py OUT.png RESULTS_DIR [RESULTS_DIR ...]
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

TILE = 260
CAP = 46


def font(size: int):
    for p in ("/System/Library/Fonts/SFNS.ttf", "/System/Library/Fonts/Helvetica.ttc"):
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


def main() -> None:
    out = sys.argv[1]
    runs = []
    for d in sys.argv[2:]:
        rows = [json.loads(l) for l in (Path(d) / "results.jsonl").read_text().splitlines() if l.strip()]
        # the last row per (id, attempt) wins (a rerun after a kill appends)
        keep = {}
        for r in rows:
            keep[(r["id"], r["attempt"])] = r
        runs.append(keep)
    ids = []
    for keep in runs:
        for (pid, _a) in keep:
            if pid not in ids:
                ids.append(pid)
    cols = []
    for ri, keep in enumerate(runs):
        attempts = sorted({a for (_p, a) in keep})
        for a in attempts:
            cols.append((ri, a))
    W = 200 + TILE * len(cols)
    H = 60 + (TILE + CAP) * len(ids)
    sheet = Image.new("RGB", (W, H), (24, 25, 28))
    d = ImageDraw.Draw(sheet)
    for c, (ri, a) in enumerate(cols):
        name = next(iter(runs[ri].values()))["recipe"]
        d.text((200 + c * TILE + 6, 18), f"{name} · {'first' if a == 0 else f'reroll {a}'}", fill=(200, 200, 205), font=font(15))
    for r, pid in enumerate(ids):
        y = 60 + r * (TILE + CAP)
        wanted = None
        for c, (ri, a) in enumerate(cols):
            row = runs[ri].get((pid, a))
            if row is None:
                continue
            wanted = row["wanted"]
            x = 200 + c * TILE
            try:
                tile = Image.open(row["image"]).convert("RGB").resize((TILE - 6, TILE - 6), Image.LANCZOS)
                sheet.paste(tile, (x + 3, y + 3))
            except (OSError, FileNotFoundError):
                pass
            read = " ".join(" ".join(l) for l in row.get("read") or [])[:34] or "—"
            colour = (120, 220, 140) if row["ok"] else (240, 120, 110)
            d.text((x + 6, y + TILE + 2), ("✓ " if row["ok"] else "✗ ") + read, fill=colour, font=font(14))
            d.text((x + 6, y + TILE + 22), f"{row['seconds']} s · {row['peak_gb']} GB", fill=(150, 150, 158), font=font(13))
        d.text((10, y + 10), pid, fill=(230, 230, 235), font=font(16))
        d.text((10, y + 34), f"wants: {' / '.join(wanted or [])}"[:40], fill=(160, 160, 168), font=font(13))
    sheet.save(out, optimize=True)
    print("wrote", out, sheet.size)


if __name__ == "__main__":
    main()
