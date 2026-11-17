"""A Gaussian splat to a coloured, watertight mesh.

The user (2026-11-15), on Idol (one image to a 3D Gaussian splat in seconds):
"it seems like it should be very doable to get a mesh and run quad retopo on
idol". A splat is a cloud of small oriented Gaussians on the object's surface;
the studio's retopology, rig and bake want a surface. This makes one:

1. READ the standard 3DGS .ply (log scales, logit opacity, SH DC colour).
2. KEEP the Gaussians that matter: visible (opacity), not huge (a floater or a
   background blob is many times the median size), inside the robust bounds.
3. SPLAT them into a density grid (trilinear, opacity-weighted) and blur by
   their typical size, so neighbouring Gaussians join into one skin.
4. SOLIDIFY: a splat is a SHELL, and marching cubes over a shell gives two
   walls. The shell is closed, then filled orthographically — a cell is inside
   only when the shell encloses it along all three axes. Not binary_fill_holes:
   on generated meshes it leaks (see _medial and the rig notes), and a cup with
   an open top must stay open.
5. EXTRACT the surface with marching cubes, keep the biggest piece, Taubin-smooth
   the voxel steps away, and decimate to a face budget.
6. COLOUR each vertex from the Gaussians near it: opacity times a falloff in
   their own size, so a surface point takes the colour of the skin it sits on.

The result is a high-poly mesh with vertex colours; retopo_worker turns it into
quads and _texbake bakes those colours onto the new atlas.
Pure numpy/scipy/scikit-image/trimesh: the meshtools venv has all of them.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import numpy as np

SH_C0 = 0.28209479177387814


@dataclass
class Gaussians:
    xyz: np.ndarray  # (N, 3) world
    scale: np.ndarray  # (N, 3) linear
    opacity: np.ndarray  # (N,) in [0, 1]
    rgb: np.ndarray  # (N, 3) in [0, 1]

    def __len__(self) -> int:
        return len(self.xyz)

    def subset(self, keep: np.ndarray) -> "Gaussians":
        return Gaussians(self.xyz[keep], self.scale[keep], self.opacity[keep], self.rgb[keep])


def read_3dgs_ply(path: str | Path) -> Gaussians:
    """A binary little-endian 3DGS .ply (the INRIA layout ComfyUI and Idol write)."""
    data = Path(path).read_bytes()
    end = data.index(b"end_header\n") + len(b"end_header\n")
    header = data[:end].decode("ascii", errors="replace").splitlines()
    if "format binary_little_endian 1.0" not in header:
        raise ValueError("only binary little-endian .ply splats are read")
    count = 0
    props: list[tuple[str, str]] = []
    in_vertex = False
    for line in header:
        parts = line.split()
        if parts[:2] == ["element", "vertex"]:
            count = int(parts[2])
            in_vertex = True
        elif parts[:1] == ["element"]:
            in_vertex = False
        elif parts[:1] == ["property"] and in_vertex:
            kind = {"float": "<f4", "float32": "<f4", "double": "<f8", "uchar": "u1", "int": "<i4"}.get(parts[1], "<f4")
            props.append((parts[-1], kind))
    arr = np.frombuffer(data, dtype=np.dtype(props), count=count, offset=end)
    names = {p for p, _ in props}

    def col(*keys: str) -> np.ndarray:
        return np.stack([np.asarray(arr[k], dtype=np.float64) for k in keys], axis=1)

    xyz = col("x", "y", "z")
    scale = np.exp(col("scale_0", "scale_1", "scale_2")) if "scale_0" in names else np.full_like(xyz, 0.005)
    op = np.asarray(arr["opacity"], dtype=np.float64) if "opacity" in names else np.ones(len(xyz))
    opacity = 1.0 / (1.0 + np.exp(-op))
    if "f_dc_0" in names:
        rgb = np.clip(0.5 + SH_C0 * col("f_dc_0", "f_dc_1", "f_dc_2"), 0.0, 1.0)
    elif "red" in names:
        rgb = col("red", "green", "blue") / 255.0
    else:
        rgb = np.full_like(xyz, 0.7)
    return Gaussians(xyz, scale, opacity, rgb)


def clean(g: Gaussians, log: Callable[[str], None] | None = None) -> Gaussians:
    """Drop what is not the object: faint, oversized, or far outside the cloud."""
    say = log or (lambda _m: None)
    size = g.scale.max(axis=1)
    med = float(np.median(size)) if len(size) else 0.0
    keep = (g.opacity > 0.08) & (size < max(med * 12.0, 1e-6)) & np.all(np.isfinite(g.xyz), axis=1)
    if keep.sum() > 64:
        lo = np.percentile(g.xyz[keep], 0.2, axis=0)
        hi = np.percentile(g.xyz[keep], 99.8, axis=0)
        pad = (hi - lo) * 0.04
        keep &= np.all((g.xyz >= lo - pad) & (g.xyz <= hi + pad), axis=1)
    say(f"kept {int(keep.sum()):,} of {len(g):,} Gaussians (median size {med:.4g})")
    return g.subset(keep)


def _orthographic_fill(shell: np.ndarray) -> np.ndarray:
    """Cells enclosed by the shell along all three axes, plus the shell."""
    inside = np.ones_like(shell, dtype=bool)
    for axis in range(3):
        fwd = np.maximum.accumulate(shell, axis=axis)
        rev = np.flip(np.maximum.accumulate(np.flip(shell, axis=axis), axis=axis), axis=axis)
        inside &= fwd & rev
    return inside | shell


def splat_to_mesh(
    g: Gaussians,
    *,
    resolution: int = 224,
    max_faces: int = 1_500_000,
    closing: int = 3,
    opening: bool = False,
    log: Callable[[str], None] | None = None,
):
    """The coloured, watertight surface of a cleaned splat, as a trimesh.Trimesh.

    The defaults are MEASURED (2026-11-17, Idol mugs, pears and foxes on the training
    box). An opening after the fill erased thin walls — a mug's side came out full of
    holes. A decimation to 200K faces broke the closed surface, so retopology
    re-voxelised it to 2.2M faces and crumpled the quads; 1.5M is retopology's own input
    limit, so up to there the surface is left as marching cubes made it. Three closing
    passes bridge the gaps a splat leaves in a thin wall.
    """
    import trimesh
    from scipy import ndimage
    from skimage.measure import marching_cubes

    say = log or (lambda _m: None)
    if len(g) < 64:
        raise ValueError("too few Gaussians to make a surface")
    lo = g.xyz.min(axis=0)
    hi = g.xyz.max(axis=0)
    extent = float((hi - lo).max())
    voxel = extent / (resolution - 8)
    origin = lo - 4 * voxel
    dims = np.ceil((hi - origin) / voxel).astype(int) + 4

    # 2–3. Opacity into the grid, trilinear, then blurred by the Gaussians' own size.
    p = (g.xyz - origin) / voxel
    base = np.floor(p).astype(int)
    frac = p - base
    grid = np.zeros(dims, dtype=np.float32)
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (
                    (frac[:, 0] if dx else 1 - frac[:, 0])
                    * (frac[:, 1] if dy else 1 - frac[:, 1])
                    * (frac[:, 2] if dz else 1 - frac[:, 2])
                    * g.opacity
                )
                idx = base + np.array([dx, dy, dz])
                ok = np.all((idx >= 0) & (idx < dims), axis=1)
                np.add.at(grid, (idx[ok, 0], idx[ok, 1], idx[ok, 2]), w[ok].astype(np.float32))
    sigma = float(np.clip(np.median(g.scale.max(axis=1)) / voxel, 0.7, 2.5))
    density = ndimage.gaussian_filter(grid, sigma=sigma)
    occupied = density[grid > 0]
    level = float(np.percentile(occupied, 30)) * 0.5 if occupied.size else 0.0
    shell = density > max(level, 1e-6)
    say(f"grid {dims.tolist()} at {voxel:.4g} per cell, blur {sigma:.2f}, shell {int(shell.sum()):,} cells")

    # 4. Close the shell's pinholes, then fill what it encloses.
    shell = ndimage.binary_closing(shell, structure=np.ones((3, 3, 3), bool), iterations=closing)
    solid = _orthographic_fill(shell)
    if opening:
        solid = ndimage.binary_opening(solid, structure=np.ones((3, 3, 3), bool))
    labels, n = ndimage.label(solid)
    if n > 1:
        sizes = ndimage.sum(solid, labels, index=np.arange(1, n + 1))
        solid = labels == (1 + int(np.argmax(sizes)))
    say(f"solid {int(solid.sum()):,} cells")

    # 5. The surface, smoothed and decimated.
    field = ndimage.gaussian_filter(solid.astype(np.float32), sigma=1.0)
    verts, faces, _n, _v = marching_cubes(np.pad(field, 1), level=0.5)
    verts = (verts - 1) * voxel + origin
    mesh = trimesh.Trimesh(vertices=verts, faces=faces[:, ::-1], process=True)
    parts = mesh.split(only_watertight=False)
    if len(parts) > 1:
        mesh = max(parts, key=lambda m: len(m.faces))
    trimesh.smoothing.filter_taubin(mesh, lamb=0.5, nu=-0.53, iterations=12)
    if len(mesh.faces) > max_faces:
        import fast_simplification

        v2, f2 = fast_simplification.simplify(
            np.asarray(mesh.vertices, dtype=np.float32),
            np.asarray(mesh.faces, dtype=np.int64),
            target_reduction=1.0 - max_faces / len(mesh.faces),
        )
        mesh = trimesh.Trimesh(vertices=v2, faces=f2, process=True)
    mesh.fix_normals()
    say(f"surface {len(mesh.vertices):,} vertices, {len(mesh.faces):,} faces, watertight={mesh.is_watertight}")

    # 6. Colour from the skin each vertex sits on.
    mesh.visual = trimesh.visual.ColorVisuals(mesh=mesh, vertex_colors=vertex_colours(g, mesh.vertices, voxel))
    # 7. UPRIGHT. A splat's +Y is glTF's -Y (ComfyUI's SplatToMesh says so and
    # turns the same way): 180 degrees about X, Y and Z negated. MEASURED
    # 2026-11-17 on Idol's mug and pear: without it both came out upside down,
    # the handle on the wrong side. A proper rotation, so the winding stands.
    mesh.vertices = np.asarray(mesh.vertices) * np.array([1.0, -1.0, -1.0])
    return mesh


def vertex_colours(g: Gaussians, points: np.ndarray, voxel: float, k: int = 16) -> np.ndarray:
    """RGBA uint8 per point (LINEAR, as glTF COLOR_0 is): the nearby Gaussians' colours,
    opacity times falloff."""
    from scipy.spatial import cKDTree

    tree = cKDTree(g.xyz)
    k = min(k, len(g))
    dist, idx = tree.query(np.asarray(points, dtype=np.float64), k=k, workers=-1)
    if k == 1:
        dist, idx = dist[:, None], idx[:, None]
    reach = g.scale.max(axis=1)[idx] + voxel
    w = g.opacity[idx] * np.exp(-0.5 * (dist / reach) ** 2)
    w = w / np.maximum(w.sum(axis=1, keepdims=True), 1e-12)
    rgb = np.clip((g.rgb[idx] * w[:, :, None]).sum(axis=1), 0, 1)
    # Splat colours are display (sRGB) values; glTF's COLOR_0 is linear.
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    rgba = np.concatenate([lin, np.ones((len(lin), 1))], axis=1)
    return np.round(rgba * 255).astype(np.uint8)


def ply_to_glb(
    ply: str | Path,
    out: str | Path,
    *,
    resolution: int = 224,
    max_faces: int = 1_500_000,
    log: Callable[[str], None] | None = None,
):
    """Read a splat, write a coloured GLB; returns the mesh."""
    g = clean(read_3dgs_ply(ply), log)
    mesh = splat_to_mesh(g, resolution=resolution, max_faces=max_faces, log=log)
    mesh.export(str(out))
    return mesh
