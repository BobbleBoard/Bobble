"""A splat (.ply) to the studio's mesh (.glb): Idol's mesher.

The user (2026-11-17), on Idol's retopologised mug: "doesn't look to be usable at all
unless something is still wrong". Something was: ComfyUI's SplatToMesh gives a noisy,
holey shell of 3–5M triangles, and quad retopology keeps that noise (crumpled quads,
563 s, 11.5 GB). MEASURED on the training box, Idol full on a mug, a pear and a fox:
this mesher (_splatmesh, closed, no opening, no decimation) gives one closed piece in
2–4 s, and QuadriFlow turns it into 2,700–3,800 clean quads in 10–21 s, colour kept.

    python splatmesh_worker.py --ply splat.ply --out model.glb

Prints one JSON line: {"ok": true, "faces": N, "watertight": true, "seconds": S}.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _splatmesh import clean, read_3dgs_ply, splat_to_mesh  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--ply', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--resolution', type=int, default=224)
    a = ap.parse_args()
    t0 = time.time()
    try:
        mesh = splat_to_mesh(clean(read_3dgs_ply(a.ply)), resolution=a.resolution)
        mesh.export(a.out)
    except Exception as e:  # noqa: BLE001 — the caller falls back to ComfyUI's mesh
        print(json.dumps({'ok': False, 'error': str(e)[:300]}), flush=True)
        sys.exit(1)
    print(json.dumps({'ok': True, 'faces': int(len(mesh.faces)), 'watertight': bool(mesh.is_watertight),
                      'seconds': round(time.time() - t0, 1)}), flush=True)


if __name__ == '__main__':
    main()
