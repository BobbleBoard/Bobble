"""The splat → mesh step (_splatmesh): a synthetic splat on a known surface.

A torus of Gaussians, coloured by which half they sit on, written as a real 3DGS
.ply. The surface must come back watertight, the right size, one piece with the
torus's hole still open (genus 1), and coloured by the half each vertex is on.
"""

from __future__ import annotations

import tempfile
from pathlib import Path

from _skip import Skip

try:
    import numpy as np
    import trimesh  # noqa: F401
    import skimage  # noqa: F401
    import scipy  # noqa: F401
except ImportError as e:  # pragma: no cover
    raise Skip(f"needs the meshtools venv ({e})")

from workers._splatmesh import SH_C0, clean, ply_to_glb, read_3dgs_ply

R, r = 0.30, 0.11


def _torus_ply(path: Path, n: int = 60_000, floaters: int = 300, split: int = 0) -> None:
    rng = np.random.default_rng(7)
    u = rng.uniform(0, 2 * np.pi, n)
    v = rng.uniform(0, 2 * np.pi, n)
    xyz = np.stack([(R + r * np.cos(v)) * np.cos(u), (R + r * np.cos(v)) * np.sin(u), r * np.sin(v)], axis=1)
    rgb = np.where((xyz[:, split] > 0)[:, None], [0.85, 0.2, 0.15], [0.15, 0.3, 0.85])
    scale = np.full((n, 3), np.log(0.006))
    opac = np.full(n, 4.0)  # logit: ~0.98
    # Floaters: big, faint, far out — clean() must drop them.
    fx = rng.uniform(-1.5, 1.5, (floaters, 3))
    xyz = np.concatenate([xyz, fx])
    rgb = np.concatenate([rgb, np.full((floaters, 3), 0.5)])
    scale = np.concatenate([scale, np.full((floaters, 3), np.log(0.2))])
    opac = np.concatenate([opac, np.full(floaters, -1.0)])
    dc = (rgb - 0.5) / SH_C0
    attrs = ["x", "y", "z", "nx", "ny", "nz", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
    rows = np.concatenate(
        [xyz, np.zeros_like(xyz), dc, opac[:, None], scale, np.tile([1.0, 0, 0, 0], (len(xyz), 1))], axis=1
    ).astype("<f4")
    header = "ply\nformat binary_little_endian 1.0\n" + f"element vertex {len(xyz)}\n"
    header += "".join(f"property float {a}\n" for a in attrs) + "end_header\n"
    path.write_bytes(header.encode("ascii") + rows.tobytes())


def test_reads_the_splat_and_drops_floaters():
    with tempfile.TemporaryDirectory() as d:
        ply = Path(d) / "torus.ply"
        _torus_ply(ply)
        g = read_3dgs_ply(ply)
        assert len(g) == 60_300
        assert abs(float(g.opacity[:60_000].mean()) - 0.982) < 0.01
        kept = clean(g)
        assert len(kept) >= 59_000 and len(kept) <= 60_000, len(kept)


def test_a_torus_comes_back_as_a_coloured_watertight_torus():
    with tempfile.TemporaryDirectory() as d:
        ply = Path(d) / "torus.ply"
        glb = Path(d) / "torus.glb"
        _torus_ply(ply)
        mesh = ply_to_glb(ply, glb, resolution=160)
        assert glb.stat().st_size > 10_000
        assert mesh.is_watertight
        ext = mesh.bounds[1] - mesh.bounds[0]
        assert abs(ext[0] - 2 * (R + r)) < 0.04, ext
        assert abs(ext[2] - 2 * r) < 0.04, ext
        # Genus 1: the hole in the middle is still a hole (Euler characteristic 0).
        assert mesh.euler_number == 0, mesh.euler_number
        # And nothing spans it: no surface comes within reach of the axis. (This
        # was `mesh.contains([[0, 0, 0]])`, whose ray test needs rtree, which the
        # provisioned venvs do not ship: ModuleNotFoundError, not a wrong torus.)
        radial = np.hypot(mesh.vertices[:, 0], mesh.vertices[:, 1])
        assert radial.min() > (R - r) - 0.04, radial.min()
        # Each half keeps its colour.
        lin = np.asarray(mesh.visual.vertex_colors)[:, :3].astype(np.float64) / 255.0
        # COLOR_0 is linear; compare in display terms.
        vc = (np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055) * 255).astype(int)
        right = mesh.vertices[:, 0] > 0.05
        left = mesh.vertices[:, 0] < -0.05
        assert vc[right, 0].mean() > 170 and vc[right, 2].mean() < 90
        assert vc[left, 2].mean() > 170 and vc[left, 0].mean() < 90


def test_the_mesh_lands_upright_in_gltf():
    """A splat's +Y is glTF's -Y: the red half on the splat's +Y ends up below."""
    with tempfile.TemporaryDirectory() as d:
        ply = Path(d) / "torus.ply"
        _torus_ply(ply, split=1)
        mesh = ply_to_glb(ply, Path(d) / "torus.glb", resolution=160)
        red = np.asarray(mesh.visual.vertex_colors)[:, 0] > np.asarray(mesh.visual.vertex_colors)[:, 2]
        y = np.asarray(mesh.vertices)[:, 1]
        assert y[red].mean() < -0.1 and y[~red].mean() > 0.1, (y[red].mean(), y[~red].mean())
