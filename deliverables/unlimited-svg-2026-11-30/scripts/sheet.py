"""Contact sheets and fidelity numbers.

    python sheet.py CONFIG.json

CONFIG: {"inputs": dir of <name>.png, "rows": [names], "per_sheet": 5, "out": "prefix",
         "columns": [{"key", "label", "renders": dir of <name>.png, "results": [jsonl, ...]}]}

A row per picture: the input, then each column's SVG as Chrome drew it
(render.mjs), with two numbers against the input (both fitted into the same
white square): SSIM on grey levels and the mean colour error (0-255), plus
tokens, seconds and how it stopped, from the column's results files (later
files win). The numbers back the eye; they do not replace it. Writes
<out>-1.png, <out>-2.png … and <out>-scores.json.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from skimage.metrics import structural_similarity

CELL = 340
FONT = "/System/Library/Fonts/Helvetica.ttc"


def fit(img: Image.Image, px: int) -> Image.Image:
    img = img.convert("RGBA")
    bg = Image.new("RGBA", img.size, (255, 255, 255, 255))
    img = Image.alpha_composite(bg, img).convert("RGB")
    img.thumbnail((px, px), Image.Resampling.LANCZOS)
    out = Image.new("RGB", (px, px), (255, 255, 255))
    out.paste(img, ((px - img.width) // 2, (px - img.height) // 2))
    return out


def scores(a: Image.Image, b: Image.Image) -> tuple[float, float]:
    x = np.asarray(fit(a, 512), dtype=np.float32)
    y = np.asarray(fit(b, 512), dtype=np.float32)
    return float(structural_similarity(x.mean(axis=2), y.mean(axis=2), data_range=255)), float(np.abs(x - y).mean())


def rows_of(files: list[str]) -> dict:
    out: dict = {}
    for f in files:
        p = Path(f)
        if p.exists():
            for line in p.read_text().splitlines():
                if line.strip():
                    r = json.loads(line)
                    out[str(r.get("name", "")).split(".")[0]] = r
    return out


def main() -> None:
    cfg = json.loads(Path(sys.argv[1]).read_text())
    inputs, names, cols = Path(cfg["inputs"]), cfg["rows"], cfg["columns"]
    per = cfg.get("per_sheet", 5)
    results = {c["key"]: rows_of(c.get("results", [])) for c in cols}
    font, small = ImageFont.truetype(FONT, 17), ImageFont.truetype(FONT, 14)
    pad, head, foot = 8, 52, 44
    table = []
    for n in range(math.ceil(len(names) / per)):
        chunk = names[n * per : (n + 1) * per]
        w = pad + (1 + len(cols)) * (CELL + pad)
        sheet = Image.new("RGB", (w, head + len(chunk) * (CELL + foot + pad) + pad), (236, 236, 236))
        d = ImageDraw.Draw(sheet)
        for c, label in enumerate(["Input"] + [col["label"] for col in cols]):
            for k, line in enumerate(label.split("\n")[:2]):
                d.text((pad + c * (CELL + pad) + 4, 6 + k * 20), line, fill=(20, 20, 20), font=font if k == 0 else small)
        for r, name in enumerate(chunk):
            y = head + r * (CELL + foot + pad)
            src = Image.open(inputs / f"{name}.png")
            sheet.paste(fit(src, CELL), (pad, y))
            d.text((pad + 4, y + CELL + 6), name, fill=(20, 20, 20), font=small)
            for c, col in enumerate(cols, 1):
                x = pad + c * (CELL + pad)
                png = Path(col["renders"]) / f"{name}.png"
                row = results[col["key"]].get(name, {})
                if png.exists():
                    im = Image.open(png)
                    sheet.paste(fit(im, CELL), (x, y))
                    ssim, err = scores(src, im)
                else:
                    d.rectangle([x, y, x + CELL, y + CELL], fill=(205, 205, 205))
                    for k, line in enumerate(col.get("missing_text", "no SVG").split("\n")):
                        d.text((x + 12, y + CELL // 2 - 10 + k * 22), line, fill=(80, 80, 80), font=font)
                    ssim, err = float("nan"), float("nan")
                tok = row.get("tokens", row.get("kept_tokens"))
                secs = row.get("total_s")
                stop = str(row.get("stop", row.get("kept_stop", "")))[:14]
                d.text((x + 4, y + CELL + 4), f"SSIM {ssim:.2f}  err {err:.0f}", fill=(20, 20, 20), font=small)
                d.text((x + 4, y + CELL + 22), f"{tok if tok is not None else '?'} tok  {secs if secs is not None else '?'} s  {stop}",
                       fill=(70, 70, 70), font=small)
                table.append({"picture": name, "column": col["key"], "ssim": None if math.isnan(ssim) else round(ssim, 3),
                              "mean_err": None if math.isnan(err) else round(err, 1), "tokens": tok, "seconds": secs, "stop": stop})
        sheet.save(f"{cfg['out']}-{n + 1}.png", optimize=True)
    Path(f"{cfg['out']}-scores.json").write_text(json.dumps(table, indent=1))
    print(f"{len(table)} cells")


if __name__ == "__main__":
    main()
