"""Copies of pictures with near-white ground snapped to pure white (every channel >= 240 -> 255).

    python whiten.py OUT_DIR IMAGE...

A check on OmniSVG, not part of any engine: it traced the pure-white inputs and
drew empty canvases for the image model's near-white ones (252, 254, 255).
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
for p in sys.argv[2:]:
    a = np.asarray(Image.open(p).convert("RGB")).copy()
    a[(a >= 240).all(axis=2)] = 255
    Image.fromarray(a).save(out / Path(p).name)
    print(Path(p).name)
