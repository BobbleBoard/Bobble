"""Hi3D worker — refine a TRELLIS mesh's SURFACE from the same picture (MLX).

Runs in the Hi3D venv (Python 3.12, MLX 0.32.4; engine/envs.py
`_provision_hi3d`), as its own process between the geometry and texture
stages, so TRELLIS's weights are out of memory before these load.

What it does, in order:

1. **Watertight hand-off.** TRELLIS meshes are not closed, and Hi3D reads a
   mesh's inside from its outside: on the 3090 Ti box (2026-11-22) a perfect
   TRELLIS pear came back from Hi3D with holes PUNCHED through it, and the
   same pear made watertight first came back whole and finer (on the Mac, a
   jet's wings shred the same way). So the coarse mesh is voxelised at 384
   per side, its outside flooded from the border, and the solid re-surfaced
   smoothly before Hi3D sees it (`make_watertight`). Lossy, but Hi3D
   replaces the surface anyway.
2. **Hi3D v1.0** (devin-lai's MLX port) at 512 or 1024, from the cut-out
   picture the geometry stage saved. The weights are whatever variant this
   Mac was given: w8a8 (native int8 GEMMs) on the M5 family, affine int8 on
   M1–M4 (the catalog picks; the assembled folder holds exactly one).
3. **Back into TRELLIS's frame.** Hi3D returns its mesh centred on its own
   vertex mean and scaled to unit radius; the texture stage paints in the
   coarse mesh's frame, so the result is put back on the coarse mesh's
   bounding box (centre and largest extent).

Hi3D refines surfaces; it does not repair shape or topology (MEASURED on the
box: a blocky mug became melted lumps). That is the user's call to make per
model, which is why the stage can be switched off.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from _progress import artifact, emit, progress, stage_done  # noqa: E402

STAGE = "refine"
#: Voxels per side for the watertight hand-off (the box's measured setting).
WATERTIGHT_RES = 384
#: The viewer's triangle budget (same as the geometry stage's preview).
PREVIEW_FACE_BUDGET = 240_000
#: Weight variants in order of preference, by what the assembled folder holds.
VARIANTS = ("w8a8", "int8", "fp16")


class WorkerFailure(Exception):
    """Already reported on stdout; the caller only needs a non-zero exit."""


def fail(message: str) -> None:
    emit(event="error", message=message)
    raise WorkerFailure(message)


def chip_name() -> str:
    import subprocess

    try:
        return subprocess.check_output(
            ["sysctl", "-n", "machdep.cpu.brand_string"], text=True
        ).strip()
    except Exception:  # noqa: BLE001
        return ""


def pick_variant(model_dir: Path, chip: str) -> str:
    """The weight variant the assembled folder carries that this chip can run."""
    for variant in VARIANTS:
        if variant == "w8a8" and "Apple M5" not in chip:
            continue  # native int8 GEMMs are M5-only; the runtime refuses others
        if variant == "fp16":
            if (model_dir / "transformer_512" / "model.safetensors").exists():
                return variant
            continue
        if (model_dir / "models" / variant / "transformer_512.safetensors").exists():
            return variant
    fail(
        "Hi3D's weights are not complete on disk for this Mac — download it again "
        "from Bobble 3D → Models"
    )
    raise AssertionError  # unreachable


def make_watertight(mesh, resolution: int = WATERTIGHT_RES):
    """One closed, SOLID surface around the mesh — the hand-off Hi3D reads.

    MEASURED 2026-11-28/29 (seal-check, hi3d-variants study): the old seal —
    trimesh's `voxelized().fill()` then marching cubes on the binary grid —
    never filled anything on a TRELLIS mesh. TRELLIS's surfaces have small
    openings, the fill leaked through them, and every surface came back as a
    hollow skin one voxel thick (a solid pear: one wall before, two after; a
    mug wall became two skins with a gap between). Hi3D builds surface in the
    cells of that inner skin: wood-grain rings over every smooth face of the
    mug, on every weight variant. Without any seal, thin open sheets (a jet's
    wings and canopy) come back shredded instead.

    So: voxelise the surface, dilate it one voxel to bridge the openings, flood
    the OUTSIDE from the grid's border, and take everything the flood did not
    reach as solid. The surface is marching cubes over a lightly blurred copy of
    that solid, so it carries no voxel terraces. Nothing is eroded back: a thin
    sheet keeps at least three voxels of thickness (one voxel is 1/384 of the
    model), which a blur would otherwise dissolve.
    """
    import numpy as np
    import trimesh
    from scipy import ndimage
    from skimage.measure import marching_cubes

    extent = float(np.max(mesh.extents))
    pitch = extent / resolution
    surface = mesh.voxelized(pitch=pitch)
    pad = 3
    shell = np.pad(np.asarray(surface.matrix, dtype=bool), pad)
    shell = ndimage.binary_dilation(shell, iterations=1)
    # The outside is the free space connected to the border (6-connectivity,
    # so a diagonal pinhole does not let it in).
    labels, _ = ndimage.label(~shell)
    border = np.unique(
        np.concatenate(
            [
                labels[0].ravel(), labels[-1].ravel(),
                labels[:, 0].ravel(), labels[:, -1].ravel(),
                labels[:, :, 0].ravel(), labels[:, :, -1].ravel(),
            ]
        )
    )
    outside = np.isin(labels, border[border != 0])
    solid = ~outside
    del labels, outside, shell
    field = ndimage.gaussian_filter(solid.astype(np.float32), sigma=0.7)
    verts, faces, _normals, _values = marching_cubes(field, level=0.5)
    # Grid index → the surface voxels' own frame → world (the pad shifts it).
    homogeneous = np.c_[verts - pad, np.ones(len(verts))]
    world = (np.asarray(surface.transform) @ homogeneous.T).T[:, :3]
    # skimage winds the faces with the field's rise (inward here): flip them out.
    return trimesh.Trimesh(vertices=world, faces=faces[:, ::-1], process=False)


def fit_to_frame(refined, coarse):
    """Move `refined` onto `coarse`'s bounding box: same centre, same largest extent."""
    import numpy as np

    lo_c, hi_c = coarse.bounds
    lo_r, hi_r = refined.bounds
    scale = float(np.max(hi_c - lo_c)) / max(float(np.max(hi_r - lo_r)), 1e-12)
    centre_c = (lo_c + hi_c) / 2.0
    centre_r = (lo_r + hi_r) / 2.0
    refined.vertices = (np.asarray(refined.vertices) - centre_r) * scale + centre_c
    return refined


def load_mesh(path: Path):
    import trimesh

    loaded = trimesh.load(str(path), process=False)
    if isinstance(loaded, trimesh.Scene):
        loaded = loaded.dump(concatenate=True)
    return trimesh.Trimesh(vertices=loaded.vertices, faces=loaded.faces, process=False)


def write_preview(mesh, out_path: Path) -> Path | None:
    """A viewer-sized copy when the refined mesh is heavier than the viewer's budget."""
    if len(mesh.faces) <= PREVIEW_FACE_BUDGET:
        return None
    try:
        import pyfqmr
        import trimesh

        simplifier = pyfqmr.Simplify()
        simplifier.setMesh(mesh.vertices, mesh.faces)
        simplifier.simplify_mesh(target_count=PREVIEW_FACE_BUDGET, aggressiveness=5, verbose=False)
        verts, faces, _ = simplifier.getMesh()
        trimesh.Trimesh(vertices=verts, faces=faces, process=False).export(str(out_path))
        return out_path
    except Exception as err:  # noqa: BLE001 — a preview must never fail the run
        progress(STAGE, f"preview simplification unavailable ({err})")
        return None


def run(args) -> None:
    import trimesh
    from PIL import Image

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    model_dir = Path(args.model_dir)
    chip = chip_name()
    variant = pick_variant(model_dir, chip)
    started = time.perf_counter()

    coarse = load_mesh(Path(args.mesh))
    closed = coarse
    if args.seal == "on":
        progress(STAGE, "Sealing the mesh for refinement…")
        t0 = time.perf_counter()
        closed = make_watertight(coarse)
        if len(closed.faces) == 0:
            progress(STAGE, "The sealed mesh came back empty — refining the original surface")
            closed = coarse
        progress(
            STAGE,
            f"Sealed in {time.perf_counter() - t0:.0f}s — {len(closed.faces):,} triangles, "
            f"watertight={bool(closed.is_watertight)}",
        )

    image = Image.open(args.image)
    import mlx.core as mx

    if not mx.metal.is_available():
        fail("Hi3D needs a Metal GPU")
    from dataclasses import replace

    from hi3d_mac.metrics import Profiler
    from hi3d_mac.mlx_backend.pipeline import Hi3DPipelineMLX
    from hi3d_mac.presets import PRESETS

    preset = PRESETS[variant if variant != "fp16" else "fp16"]
    attention = "flash" if "Apple M5" in chip else "mlx"
    config = replace(preset, attention=attention).run_config()
    config.weights_dir = None if variant == "fp16" else model_dir / "models" / variant
    config.capture_intermediates = False
    if args.steps:
        config.steps = int(args.steps)
    passes = (512, 1024, 1536).index(args.resolution) + 1
    total_steps = passes * config.steps

    def on_progress(message: str) -> None:
        # The pipeline reports "pass P step I/N" per sampler step; everything
        # else (loading, conditioning) is passed through as a plain message.
        parts = message.split()
        if len(parts) == 4 and parts[0] == "pass" and parts[2] == "step":
            try:
                p = int(parts[1])
                i, n = (int(x) for x in parts[3].split("/"))
            except ValueError:
                progress(STAGE, message)
                return
            done = (p - 1) * n + i
            progress(STAGE, f"Refining the surface — pass {p} of {passes}", done, passes * n)
        else:
            progress(STAGE, message)

    progress(STAGE, f"Loading Hi3D ({variant}, {args.resolution}³)…", 0, total_steps)
    profiler = Profiler()
    try:
        with profiler.phase("load"):
            pipe = Hi3DPipelineMLX(config, root=model_dir, profiler=profiler, progress=on_progress)
        refined = pipe(image, closed, resolution=args.resolution, seed=args.seed)
    finally:
        profiler.close()
    summary = profiler.summary()

    refined = fit_to_frame(refined, coarse)
    out_path = out_dir / "refined.glb"
    trimesh.Trimesh(vertices=refined.vertices, faces=refined.faces, process=False).export(
        str(out_path)
    )
    preview = write_preview(refined, out_dir / "refined-preview.glb")
    emit(
        event="artifact",
        stage=STAGE,
        kind="model-glb",
        path=str(out_path),
        label="Refined geometry",
        **({"previewPath": str(preview)} if preview is not None else {}),
    )
    elapsed = time.perf_counter() - started
    peak = summary.get("peak_footprint_gb", 0.0)
    (out_dir / "refine.metrics.json").write_text(
        __import__("json").dumps(
            {
                "variant": variant,
                "attention": attention,
                "resolution": args.resolution,
                "steps_per_pass": config.steps,
                "seconds": elapsed,
                "chip": chip,
                "faces": int(len(refined.faces)),
                **summary,
            },
            indent=2,
        )
        + "\n"
    )
    stage_done(
        STAGE,
        f"Refined — {len(refined.faces):,} triangles in {elapsed:.0f}s "
        f"(Hi3D {variant}, peak {peak:.1f} GB)",
    )


def ensure_runtime_env() -> None:
    """Re-execute with the allocator and TF32 settings the runtime needs.

    The allocator setting must be in the environment before Python initialises
    Metal (the runtime's own CLI re-executes itself for the same reason), and
    MLX's TF32 must be off for the FP32 parts to stay FP32 on M5.
    """
    if os.environ.get("MallocLargeCache") != "0" or os.environ.get("MLX_ENABLE_TF32") != "0":
        os.execve(
            sys.executable,
            [sys.executable, *sys.argv],
            {**os.environ, "MallocLargeCache": "0", "MLX_ENABLE_TF32": "0"},
        )


def main() -> None:
    ensure_runtime_env()
    ap = argparse.ArgumentParser()
    ap.add_argument("--mesh", required=True, help="the coarse mesh (GLB/OBJ)")
    ap.add_argument("--image", required=True, help="the cut-out picture the mesh came from")
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--model-dir", required=True, help="the assembled Hi3D folder")
    ap.add_argument("--resolution", type=int, choices=(512, 1024, 1536), default=512)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--steps", type=int, default=0, help="Heun steps per pass; 0 = the preset's 25")
    ap.add_argument(
        "--seal",
        choices=("on", "off"),
        default="on",
        help="make the coarse mesh watertight first (the hand-off the box measured)",
    )
    args = ap.parse_args()
    try:
        run(args)
    except WorkerFailure:
        sys.exit(2)
    except Exception as err:  # noqa: BLE001 — every failure reaches the panel in words
        emit(event="error", message=f"Hi3D could not refine this model: {err}")
        sys.exit(2)


if __name__ == "__main__":
    main()
