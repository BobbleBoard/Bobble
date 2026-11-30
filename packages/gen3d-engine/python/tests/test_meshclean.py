"""_meshclean: TRELLIS.2's clean-up order on the CPU — pinholes filled, non-manifold
edges mended, and a decimation that keeps the model in one piece.

MEASURED 2026-11-29 on three chat-made assets: the bake path's single quadric
decimation (fast_simplification straight to 300k) left the tank in 14,020 pieces
(TRELLIS's own surface: 4) and kept every pinhole; these tests pin the pieces of
the replacement on small meshes whose answer is known.

Run: python tests/run.py   (from packages/gen3d-engine/python)
"""

from __future__ import annotations

import sys
from pathlib import Path

from _skip import Skip

try:
    import fast_simplification  # noqa: F401 — clean_decimate's decimator
    import numpy as np
    import scipy  # noqa: F401
    import trimesh
except ImportError as why:  # the TRELLIS venv has them; the system Python may not
    raise Skip(f"needs numpy, scipy, trimesh and fast_simplification ({why})") from why

WORKERS = Path(__file__).resolve().parents[1] / "workers"
sys.path.insert(0, str(WORKERS))

import _meshclean as mc  # noqa: E402


def _open_edges(faces):
    e = np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1)
    _, c = np.unique(e, axis=0, return_counts=True)
    return int((c == 1).sum()), int((c > 2).sum())


def _sphere_with_pinholes(n_holes: int = 12):
    s = trimesh.creation.icosphere(subdivisions=4, radius=0.5)
    v, f = np.asarray(s.vertices, float), np.asarray(s.faces, np.int64)
    # Pinholes: remove one face here and there (a 3-edge hole each) and one
    # vertex's whole fan (a ~6-edge hole).
    rng = np.random.default_rng(0)
    drop = rng.choice(len(f), n_holes, replace=False)
    keep = np.ones(len(f), bool)
    keep[drop] = False
    fan = np.flatnonzero((f == 7).any(axis=1))
    keep[fan] = False
    return v, f[keep]


def test_pinholes_are_filled_and_wound_like_their_neighbours():
    v, f = _sphere_with_pinholes()
    assert _open_edges(f)[0] > 0
    # This sphere's triangles are ~40x a TRELLIS 1024 triangle, so its one-face
    # holes are measured against a limit scaled the same way.
    v2, f2, filled = mc.fill_small_holes(v, f, max_perimeter=0.5)
    assert filled >= 10  # touching holes merge into one loop
    assert _open_edges(f2) == (0, 0)
    t = trimesh.Trimesh(v2, f2, process=False)
    t.merge_vertices()
    assert t.is_watertight and t.is_winding_consistent


def test_a_big_opening_is_left_open():
    # A cup: a sphere with its top cap cut off is an opening, not a pinhole.
    s = trimesh.creation.icosphere(subdivisions=4, radius=0.5)
    keep = s.triangles_center[:, 2] < 0.3
    v, f = np.asarray(s.vertices, float), np.asarray(s.faces, np.int64)[keep]
    before = _open_edges(f)[0]
    _v2, f2, filled = mc.fill_small_holes(v, f, max_perimeter=0.5)
    assert filled == 0
    assert _open_edges(f2)[0] == before


def test_nonmanifold_edges_are_mended():
    s = trimesh.creation.icosphere(subdivisions=3, radius=0.5)
    v, f = np.asarray(s.vertices, float), np.asarray(s.faces, np.int64)
    # A fin: a third face on an existing edge, pointing out of the surface.
    a, b = f[0, 0], f[0, 1]
    tip = len(v)
    v = np.vstack([v, (v[a] + v[b]) / 2 * 1.5])
    f = np.vstack([f, [[a, b, tip]]])
    assert _open_edges(f)[1] == 1
    f2 = mc.split_nonmanifold(v, f)
    assert _open_edges(f2)[1] == 0
    assert len(f2) >= len(f) - 2


def test_clean_decimate_keeps_one_piece():
    s = trimesh.creation.icosphere(subdivisions=6, radius=0.5)  # 81,920 faces
    v, f = np.asarray(s.vertices, float), np.asarray(s.faces, np.int64)
    v2, f2 = mc.clean_decimate(v, f, 8_000)
    assert 6_000 <= len(f2) <= 8_200
    t = trimesh.Trimesh(v2, f2, process=False)
    t.merge_vertices()
    assert len(t.split(only_watertight=False)) == 1
    assert _open_edges(np.asarray(t.faces)) == (0, 0)


def _signed_volume(v, f):
    t = np.asarray(v, float)[f]
    return float(np.einsum("ij,ij->i", t[:, 0], np.cross(t[:, 1], t[:, 2])).sum() / 6)


def test_flipped_faces_are_wound_like_their_neighbours_and_face_out():
    # MEASURED 2026-11-29: 11.9% of neighbouring pairs on a chat tank faced
    # opposite ways; the viewer drew that as grey triangle speckles.
    s = trimesh.creation.icosphere(subdivisions=4, radius=0.5)
    v, f = np.asarray(s.vertices, float), np.asarray(s.faces, np.int64).copy()
    rng = np.random.default_rng(1)
    bad = rng.choice(len(f), len(f) // 8, replace=False)
    f[bad] = f[bad][:, [0, 2, 1]]
    t = trimesh.Trimesh(v, f, process=False)
    assert not t.is_winding_consistent
    f2 = mc.unify_orientations(v, f)
    t2 = trimesh.Trimesh(v, f2, process=False)
    assert t2.is_winding_consistent
    assert _signed_volume(v, f2) > 0
    assert sorted(map(tuple, np.sort(f2, axis=1))) == sorted(map(tuple, np.sort(f, axis=1)))


def test_each_piece_is_turned_out_on_its_own():
    a = trimesh.creation.icosphere(subdivisions=3, radius=0.3)
    b = trimesh.creation.box(extents=(0.4, 0.4, 0.4))
    b.apply_translation((1.0, 0, 0))
    v = np.vstack([a.vertices, b.vertices])
    fa = np.asarray(a.faces, np.int64)[:, [0, 2, 1]]  # inside out, whole
    fb = np.asarray(b.faces, np.int64) + len(a.vertices)
    f2 = mc.unify_orientations(v, np.vstack([fa, fb]))
    assert _signed_volume(v, f2[: len(fa)]) > 0
    assert _signed_volume(v, f2[len(fa) :]) > 0


def test_clean_decimate_ends_wound_alike():
    s = trimesh.creation.icosphere(subdivisions=6, radius=0.5)
    v, f = np.asarray(s.vertices, float), np.asarray(s.faces, np.int64).copy()
    bad = np.random.default_rng(2).choice(len(f), len(f) // 10, replace=False)
    f[bad] = f[bad][:, [0, 2, 1]]
    v2, f2 = mc.clean_decimate(v, f, 8_000)
    t = trimesh.Trimesh(v2, f2, process=False)
    t.merge_vertices()
    assert t.is_winding_consistent and t.volume > 0
