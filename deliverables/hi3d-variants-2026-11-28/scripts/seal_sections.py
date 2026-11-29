"""Cross-sections of a mesh before and after the seal, drawn on top of each other.

    python seal_sections.py OUT.png NAME=DIR [NAME=DIR ...]

DIR holds <NAME>-trellis.glb and <NAME>-sealed.glb (seal_check.py). Each row is
one mesh: two cuts through its centre (a vertical plane facing the camera, and
a horizontal one), the TRELLIS surface in dark grey and the sealed hull in red.
A filled seal shows ONE red outline hugging the grey; a fill that leaked shows
a red DOUBLE wall (outer and inner skin a voxel apart) — a hollow shell.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFont

CELL = 520
PAD = 30


def font(size: int):
    for p in ("/System/Library/Fonts/SFNS.ttf", "/System/Library/Fonts/Helvetica.ttc"):
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


def load(path: Path) -> trimesh.Trimesh:
    m = trimesh.load(str(path), process=False)
    if isinstance(m, trimesh.Scene):
        m = m.dump(concatenate=True)
    return m


def segments(mesh: trimesh.Trimesh, origin, normal):
    lines, _ = trimesh.intersections.mesh_plane(mesh, plane_normal=normal, plane_origin=origin, return_faces=True)
    return np.asarray(lines)


out = Path(sys.argv[1])
rows = [a.split("=", 1) for a in sys.argv[2:]]
f_big, f_small = font(26), font(18)
img = Image.new("RGB", (PAD + 2 * CELL + 160, PAD * 2 + len(rows) * (CELL + PAD)), (24, 25, 28))
d = ImageDraw.Draw(img)
d.text((PAD, 8), "Cross-sections — grey: TRELLIS surface, red: the sealed hull Hi3D is given", fill=(230, 230, 230), font=f_big)
# Y-up glTF: a vertical cut facing the camera is the plane z = centre (normal +z);
# the horizontal cut is y = centre (normal +y).
cuts = [("vertical cut (front)", np.array([0.0, 0.0, 1.0]), (0, 1)),
        ("horizontal cut (top)", np.array([0.0, 1.0, 0.0]), (0, 2))]
for r, (name, folder) in enumerate(rows):
    a = load(Path(folder) / f"{name}-trellis.glb")
    b = load(Path(folder) / f"{name}-sealed.glb")
    centre = a.bounds.mean(axis=0)
    y0 = PAD * 2 + r * (CELL + PAD)
    d.text((PAD + 2 * CELL + 20, y0 + 10), name, fill=(230, 230, 230), font=f_big)
    for c, (label, normal, axes) in enumerate(cuts):
        x0 = PAD + c * CELL
        d.rectangle([x0, y0, x0 + CELL - 10, y0 + CELL - 10], fill=(245, 245, 245))
        d.text((x0 + 8, y0 + 6), label, fill=(60, 60, 60), font=f_small)
        segs_a = segments(a, centre, normal)
        segs_b = segments(b, centre, normal)
        pts = np.concatenate([s.reshape(-1, 3) for s in (segs_a, segs_b) if len(s)] or [np.zeros((1, 3))])
        lo = pts[:, list(axes)].min(axis=0)
        hi = pts[:, list(axes)].max(axis=0)
        span = float((hi - lo).max()) or 1.0
        scale = (CELL - 60) / span

        def xy(p, lo=lo, scale=scale, x0=x0, y0=y0, axes=axes):
            u = (p[axes[0]] - lo[0]) * scale + x0 + 25
            v = y0 + CELL - 35 - (p[axes[1]] - lo[1]) * scale
            return (float(u), float(v))

        for seg in segs_b:
            d.line([xy(seg[0]), xy(seg[1])], fill=(220, 40, 40), width=2)
        for seg in segs_a:
            d.line([xy(seg[0]), xy(seg[1])], fill=(40, 40, 40), width=1)
img.save(out)
print("wrote", out)
