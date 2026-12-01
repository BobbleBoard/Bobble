"""A tuning round as one sheet: rows = subjects, columns = style lines.

    python round_sheet.py ROUND_JSON IMAGES_DIR OUT_PNG

Under each picture, a flatness number to back the eye: how many colours
(quantised to 32 levels a channel) it takes to cover 95% of the pixels — a
vector-style picture needs few, a painted or shaded one many — and how much of
the picture is near-white ground.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

CELL = 300
FONT = "/System/Library/Fonts/Helvetica.ttc"


def flatness(im: Image.Image) -> tuple[int, float]:
    a = np.asarray(im.convert("RGB").resize((256, 256)), dtype=np.uint8) // 8
    keys = a[..., 0].astype(np.int32) * 1024 + a[..., 1].astype(np.int32) * 32 + a[..., 2]
    counts = np.sort(np.bincount(keys.ravel()))[::-1]
    covered = np.cumsum(counts) / counts.sum()
    n95 = int(np.searchsorted(covered, 0.95) + 1)
    white = float((a.min(axis=2) >= 30).mean())
    return n95, white


def main() -> None:
    rows = json.loads(Path(sys.argv[1]).read_text())
    images, out = Path(sys.argv[2]), Path(sys.argv[3])
    subjects = list(dict.fromkeys(r["id"].rsplit("-", 1)[0] for r in rows))
    keys = list(dict.fromkeys(r["id"].rsplit("-", 1)[1] for r in rows))
    font = ImageFont.truetype(FONT, 18)
    small = ImageFont.truetype(FONT, 14)
    pad, head, foot = 8, 32, 24
    sheet = Image.new("RGB", (pad + len(keys) * (CELL + pad), head + len(subjects) * (CELL + foot + pad)), (236, 236, 236))
    d = ImageDraw.Draw(sheet)
    stats = []
    for c, k in enumerate(keys):
        d.text((pad + c * (CELL + pad) + 4, 8), f"style {k}", fill=(20, 20, 20), font=font)
    for r, s in enumerate(subjects):
        y = head + r * (CELL + foot + pad)
        for c, k in enumerate(keys):
            x = pad + c * (CELL + pad)
            p = images / f"{s}-{k}.png"
            if not p.exists():
                d.rectangle([x, y, x + CELL, y + CELL], fill=(210, 210, 210))
                continue
            im = Image.open(p).convert("RGB")
            n95, white = flatness(im)
            stats.append({"id": f"{s}-{k}", "colours95": n95, "white": round(white, 2)})
            sheet.paste(im.resize((CELL, CELL), Image.Resampling.LANCZOS), (x, y))
            d.text((x + 4, y + CELL + 4), f"{s}  colours95 {n95}  white {white:.0%}", fill=(40, 40, 40), font=small)
    sheet.save(out, optimize=True)
    out.with_suffix(".json").write_text(json.dumps(stats, indent=1))
    print(json.dumps(stats))


if __name__ == "__main__":
    main()
