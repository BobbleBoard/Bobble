"""Contact sheet: one row per mesh, one column per view/zoom from render_views.py.

    python compose_sheet.py OUT.png TITLE  "row label=DIR/name" ["row label=DIR/name" ...]

Columns: front, q34, side, back, top, z2, z4 (a missing render is left blank).
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

VIEWS = ("front", "q34", "side", "back", "top", "z2", "z4")
HEAD = {"front": "front", "q34": "three-quarter", "side": "side", "back": "back",
        "top": "top", "z2": "zoom 2x", "z4": "zoom 4x (upper third)"}
CELL = 300
LABEL_W = 230
TOP = 70


def font(size: int):
    for path in ("/System/Library/Fonts/SFNS.ttf", "/System/Library/Fonts/Helvetica.ttc"):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def main() -> None:
    out, title, rows = sys.argv[1], sys.argv[2], sys.argv[3:]
    sheet = Image.new("RGB", (LABEL_W + CELL * len(VIEWS), TOP + CELL * len(rows)), (24, 25, 28))
    draw = ImageDraw.Draw(sheet)
    draw.text((14, 12), title, fill=(235, 235, 240), font=font(26))
    for c, view in enumerate(VIEWS):
        draw.text((LABEL_W + c * CELL + 10, TOP - 26), HEAD[view], fill=(170, 172, 180), font=font(17))
    for r, spec in enumerate(rows):
        label, stem = spec.split("=", 1)
        y = TOP + r * CELL
        lines = label.split("|")
        for i, line in enumerate(lines):
            draw.text((14, y + 14 + i * 24), line, fill=(225, 225, 230) if i == 0 else (160, 162, 170),
                      font=font(19 if i == 0 else 15))
        for c, view in enumerate(VIEWS):
            path = Path(f"{stem}-{view}.png")
            if not path.exists():
                continue
            tile = Image.open(path).convert("RGB").resize((CELL - 4, CELL - 4), Image.LANCZOS)
            sheet.paste(tile, (LABEL_W + c * CELL + 2, y + 2))
    sheet.save(out, optimize=True)
    print("wrote", out, sheet.size)


if __name__ == "__main__":
    main()
