"""TRELLIS.2's own mesh clean-up, on the CPU: fill the small holes, mend
non-manifold edges, decimate in two passes with a clean-up between.

WHY (MEASURED 2026-11-29, three chat-made assets through the real app — a
soldier, a tank and an armoured car at 1024): the surface TRELLIS's mesh
extraction hands us is peppered with pinholes — 3,484 / 15,794 / 6,961 boundary
loops, 95% of them under the reference's fill size — and carries 8,516 / 62,066 /
10,931 non-manifold edges. In a render at 4x zoom they are black dots all over
the face, vest and hull. The reference export (o_voxel.postprocess.to_glb) never
shows them, because before it decimates it

    fills holes up to a 0.03 perimeter (the mesh sits in a unit cube),
    decimates to 3x the target, removes duplicate faces, repairs non-manifold
    edges, drops specks, fills holes again, decimates to the target, cleans again

on the GPU (cumesh). Our bake path did one thing — a single quadric decimation
of the raw surface straight to 300,000 faces — and quadric decimation tears at
holes and non-manifold edges: the tank came back in 14,020 separate pieces
(TRELLIS's own surface: 4), the soldier in 1,505 (12), the armoured car in 2,706
(4). That is what the user saw in the card as models "torn apart".

cumesh is not available on this Mac, so this is the same chain in numpy:
`fill_small_holes` closes each small boundary loop with a fan, and `clean_decimate`
runs the reference's order, ending as it does with every face wound alike
(`unify_orientations`). The decimator is the one we already ship
(fast_simplification); what changes is what it is handed.

NO FACE IS CUT OFF A NON-MANIFOLD EDGE (2026-12-01). The tidy step used to drop
every face past the second on an edge shared by three or more (`split_nonmanifold`).
The user zoomed in on a chat-made tank and saw a fender "torn": shards with holes
through them. MEASURED on that tank's raw surface (3.9M faces, 7 pieces, 2.96% open
edges, fender intact): the decimator folds thin plates, so its first pass to 3x the
target leaves 9.5% of edges on three or more faces. Cutting those faces removed
53,011 of them and opened holes far bigger than the 0.03 fill. The finished model
had 1,254 pieces, 8.04% open edges, and a fender full of holes, while the 3+-face
edge count read 0%, which is why it passed for clean. Kept instead, the same
fender is one closed plate again, in clay, in the textured bake and in the card's
Color view: 3.85% open edges at the same 300K faces. The cost is 8% of edges on
three or more faces, the folds the decimator left, which no viewer shows.
A higher target (1M: 1,965 pieces, 4.67% open) and gentler decimator settings
(agg 3 or 1, preserve_border) did not fix it while the cut stayed.
"""

from __future__ import annotations

from typing import Callable

import numpy as np

#: The reference's hole size, as a share of the mesh's largest extent (to_glb's
#: max_hole_perimeter=3e-2 on a mesh normalised to the unit cube).
MAX_HOLE_PERIMETER = 3e-2
#: The reference's speck size (remove_small_connected_components(1e-5)) as a share
#: of the faces; ours is the worker's own DEBRIS_FACE_FRACTION-style threshold.
SPECK_FACE_FRACTION = 1e-4


def _edges(faces: np.ndarray) -> np.ndarray:
    """Every face's three half-edges, in face order: (a,b), (b,c), (c,a)."""
    return np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])


def weld(verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Merge vertices at the same position and drop faces that collapse."""
    q = np.round(verts / max(float(np.ptp(verts, axis=0).max()), 1e-12) * 1e7).astype(np.int64)
    _, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    v = verts[first]
    f = inv.reshape(-1)[faces]
    ok = (f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])
    return v, f[ok]


def remove_duplicate_faces(faces: np.ndarray) -> np.ndarray:
    """One copy of each face, whatever its winding."""
    _, keep = np.unique(np.sort(faces, axis=1), axis=0, return_index=True)
    return faces[np.sort(keep)]


def split_nonmanifold(verts: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """Keep at most two faces on every edge. NOT used by `tidy` any more: on a
    decimated surface it cuts holes through thin plates (module docstring).

    An edge shared by three or more faces is where a decimator's quadrics stop
    meaning anything. The reference repairs them; here the extra faces go (the
    two largest stay, they are the surface; the rest are the fins and flaps the
    extraction leaves where two sheets meet), and the small holes that leaves are
    filled by the next `fill_small_holes`.
    """
    for _ in range(4):
        he = _edges(faces)
        key = np.sort(he, axis=1)
        _, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True)
        bad_edge = cnt > 2
        if not bad_edge.any():
            break
        face_of = np.tile(np.arange(len(faces)), 3)
        on_bad = bad_edge[inv]
        e_ids = inv[on_bad]
        f_ids = face_of[on_bad]
        a = verts[faces[:, 0]]
        area = 0.5 * np.linalg.norm(np.cross(verts[faces[:, 1]] - a, verts[faces[:, 2]] - a), axis=1)
        # Per bad edge, rank its faces by area (largest first) and drop rank >= 2.
        order = np.lexsort((-area[f_ids], e_ids))
        e_sorted, f_sorted = e_ids[order], f_ids[order]
        starts = np.r_[0, np.flatnonzero(np.diff(e_sorted)) + 1]
        rank = np.arange(len(e_sorted)) - np.repeat(starts, np.diff(np.r_[starts, len(e_sorted)]))
        drop = np.zeros(len(faces), dtype=bool)
        drop[f_sorted[rank >= 2]] = True
        faces = faces[~drop]
    return faces


def _corner_fans(faces: np.ndarray, agreeing_only: bool) -> np.ndarray:
    """A fan label per corner (3f+k): corners of one vertex joined across the
    edges exactly two faces share — every such edge, or with `agreeing_only`
    just those whose two faces are wound alike."""
    import scipy.sparse as sp
    from scipy.sparse.csgraph import connected_components

    n_f = len(faces)
    he = _edges(faces)
    face_of = np.tile(np.arange(n_f), 3)
    k = np.repeat(np.arange(3), n_f)
    c_start = 3 * face_of + k  # the corner where each half-edge starts
    c_end = 3 * face_of + (k + 1) % 3  # ...and where it ends
    key = np.sort(he, axis=1)
    _, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    inv = inv.reshape(-1)
    pair = cnt[inv] == 2
    idx = np.flatnonzero(pair)
    idx = idx[np.argsort(inv[idx], kind="stable")]
    h1, h2 = idx[0::2], idx[1::2]
    # The same vertex on both faces of a shared edge is one fan: link its corners.
    same = he[h1, 0] == he[h2, 0]  # both half-edges start at the same vertex (one face flipped)
    if agreeing_only:
        h1, h2, same = h1[~same], h2[~same], same[~same]
    a1, a2 = c_start[h1], np.where(same, c_start[h2], c_end[h2])
    b1, b2 = c_end[h1], np.where(same, c_end[h2], c_start[h2])
    rows = np.concatenate([a1, b1])
    cols = np.concatenate([a2, b2])
    n_c = 3 * n_f
    g = sp.coo_matrix((np.ones(len(rows), dtype=np.int8), (rows, cols)), shape=(n_c, n_c))
    _, label = connected_components(g, directed=False)
    return label


def _split_by(verts: np.ndarray, faces: np.ndarray, label: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    # Corner 3f+k is faces[f, k], so the flat face array is corner -> vertex.
    rep = np.zeros(label.max() + 1, dtype=np.int64)
    rep[label] = faces.reshape(-1)
    return verts[rep], label.reshape(len(faces), 3)


def split_fans(verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Give every edge-connected fan of faces around a vertex its own copy of it.

    Where two pinholes touch at a point, that vertex has two ways out along the
    boundary and a hole cannot be traced through it. MEASURED: two thirds of a
    TRELLIS surface's small holes pass through such a vertex, so a filler that
    skips them leaves most pinholes open. Split per fan, every boundary vertex
    has exactly one way on; `weld` puts the copies back together afterwards.
    """
    if len(faces) == 0:
        return verts, faces
    return _split_by(verts, faces, _corner_fans(faces, agreeing_only=False))


def split_shading_seams(verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """For a mesh that is only LOOKED at: no vertex shared across an edge its
    faces disagree on, or an edge three or more faces meet on.

    After `unify_orientations` a knot of fins still leaves a few edges whose two
    faces wind opposite ways (1.8% of the tank preview's two-face edges, all of
    it impossible to orient). A viewer averages normals per vertex, so along
    each such edge the two sides cancel and the preview showed thin dark seam
    lines across the glacis and round the turret ring. Each side gets its own
    copy of the vertex, so its normal comes from its own side only. Positions
    are unchanged; only vertices on those seams are duplicated. Not for a mesh
    any later stage edits: it is no longer welded there.
    """
    if len(faces) == 0:
        return verts, faces
    return _split_by(verts, faces, _corner_fans(faces, agreeing_only=True))


def fill_small_holes(
    verts: np.ndarray, faces: np.ndarray, max_perimeter: float = MAX_HOLE_PERIMETER
) -> tuple[np.ndarray, np.ndarray, int]:
    """Close every boundary loop shorter than `max_perimeter` (a share of the
    mesh's largest extent) with a fan around its centroid.

    Loops are traced along the faces' own boundary half-edges, so the new faces
    are wound to match their neighbours; vertices where holes touch are split
    per fan first (`split_fans`) so every loop can be traced, and welded back
    after. Returns (verts, faces, holes filled), welded.
    """
    verts, faces = split_fans(verts, faces)
    he = _edges(faces)
    key = np.sort(he, axis=1)
    _, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    bhe = he[cnt[inv] == 1]
    if len(bhe) == 0:
        v, f = weld(verts, faces)
        return v, f, 0
    outs = np.bincount(bhe[:, 0], minlength=len(verts))
    nxt = np.full(len(verts), -1, dtype=np.int64)
    nxt[bhe[:, 0]] = bhe[:, 1]
    ambiguous = outs > 1
    limit = max_perimeter * float(np.ptp(verts, axis=0).max())
    seen = np.zeros(len(verts), dtype=bool)
    new_verts: list[np.ndarray] = []
    new_faces: list[list[int]] = []
    next_id = len(verts)
    filled = 0
    for start in bhe[:, 0]:
        if seen[start] or ambiguous[start]:
            continue
        loop = [int(start)]
        seen[start] = True
        ok = True
        cur = int(nxt[start])
        while cur != start:
            if cur < 0 or ambiguous[cur] or seen[cur] or len(loop) > 4096:
                ok = False
                break
            seen[cur] = True
            loop.append(cur)
            cur = int(nxt[cur])
        if not ok or len(loop) < 3:
            continue
        pts = verts[loop]
        perimeter = float(np.linalg.norm(pts - np.roll(pts, -1, axis=0), axis=1).sum())
        if perimeter > limit:
            continue
        filled += 1
        if len(loop) == 3:
            new_faces.append([loop[2], loop[1], loop[0]])
            continue
        c = next_id
        next_id += 1
        new_verts.append(pts.mean(axis=0))
        for i in range(len(loop)):
            a, b = loop[i], loop[(i + 1) % len(loop)]
            new_faces.append([b, a, c])
    if filled == 0:
        v, f = weld(verts, faces)
        return v, f, 0
    v = np.vstack([verts, np.asarray(new_verts).reshape(-1, 3)]) if new_verts else verts
    f = np.vstack([faces, np.asarray(new_faces, dtype=faces.dtype)])
    v, f = weld(v, f)
    return v, f, filled


def drop_specks(faces: np.ndarray, n_verts: int, fraction: float = SPECK_FACE_FRACTION) -> np.ndarray:
    """Remove connected pieces smaller than `fraction` of the faces."""
    import scipy.sparse as sp
    from scipy.sparse.csgraph import connected_components

    if len(faces) == 0:
        return faces
    he = _edges(faces)
    g = sp.coo_matrix((np.ones(len(he)), (he[:, 0], he[:, 1])), shape=(n_verts, n_verts))
    _, label = connected_components(g, directed=False)
    piece = label[faces[:, 0]]
    sizes = np.bincount(piece)
    keep = sizes[piece] >= max(1, fraction * len(faces))
    if not keep.any():
        keep = piece == np.argmax(sizes)
    return faces[keep]


def unify_orientations(verts: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """The reference's last step (to_glb Step 5, `mesh.unify_face_orientations`;
    the CPU export's `trimesh.repair.fix_normals`): every face wound like its
    neighbours, and every piece facing out.

    MEASURED 2026-11-29 on a chat-made tank: 6.9% of neighbouring face pairs on
    TRELLIS's surface (geometry.glb) and 11.9% on the preview and the baked
    model face opposite ways. The viewer averages normals per vertex, so every
    flipped triangle darkens its corners: the untextured preview showed as a
    white tank covered in grey triangle speckles. A viewer or game engine that
    culls back faces shows each one as a hole instead.

    Winding: across every edge two faces share, the edge must run opposite
    ways. That is a parity on each face pair; a spanning tree of the face
    graph fixes every face's parity relative to its piece's first face
    (pointer doubling, so it stays numpy over millions of faces). Where a piece
    cannot be made consistent (a non-orientable knot of fins), the tree's
    choice stands. Outward: a piece whose signed volume is negative is turned
    over whole.
    """
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import breadth_first_order, connected_components

    faces = np.asarray(faces, dtype=np.int64)
    n = len(faces)
    if n == 0:
        return faces
    he = _edges(faces)
    fid = np.tile(np.arange(n, dtype=np.int64), 3)
    key = np.sort(he, axis=1)
    order = np.lexsort((key[:, 1], key[:, 0]))
    ks = key[order]
    shared = np.all(ks[1:] == ks[:-1], axis=1)
    # Only an edge exactly two faces share says which way they wind. MEASURED on
    # the tank's preview: letting the 9,735 edges with three or more faces (fins,
    # sheets meeting) vote as well left 5.8% of the clean edges disagreeing.
    starts = np.flatnonzero(np.concatenate([[True], ~shared]))
    counts = np.diff(np.concatenate([starts, [len(ks)]]))
    per_edge = np.repeat(counts, counts)
    two = shared & (per_edge[:-1] == 2)
    i, j = order[:-1][two], order[1:][two]
    fi, fj = fid[i], fid[j]
    keep = fi != fj
    # Same direction along the shared edge = the pair disagrees.
    parity = (he[i, 0] == he[j, 0])[keep].astype(np.int8)
    fi, fj = fi[keep], fj[keep]

    _, comp = connected_components(
        coo_matrix((np.ones(len(fi), np.int8), (fi, fj)), shape=(n, n)), directed=False
    )
    first = np.full(comp.max() + 1, -1, dtype=np.int64)
    first[comp[::-1]] = np.arange(n, dtype=np.int64)[::-1]

    # One tree over every piece: a super-root (node n) tied to each piece's first face.
    roots = first
    u = np.concatenate([fi, fj, np.full(len(roots), n), roots])
    v = np.concatenate([fj, fi, roots, np.full(len(roots), n)])
    p = np.concatenate([parity, parity, np.zeros(2 * len(roots), np.int8)])
    graph = coo_matrix((np.ones(len(u), np.int8), (u, v)), shape=(n + 1, n + 1)).tocsr()
    _, pred = breadth_first_order(graph, n, directed=False, return_predecessors=True)

    # Each tree edge's parity, looked up by (pred, node).
    code = u * (n + 1) + v
    srt = np.argsort(code, kind="stable")
    code, p = code[srt], p[srt]
    nodes = np.arange(n, dtype=np.int64)
    up = pred[:n].astype(np.int64)
    up[up < 0] = n
    at = np.searchsorted(code, up * (n + 1) + nodes)
    at = np.clip(at, 0, len(code) - 1)
    flip = np.zeros(n + 1, dtype=np.int8)
    flip[:n] = np.where(code[at] == up * (n + 1) + nodes, p[at], 0)
    anc = np.concatenate([up, [n]])
    # Pointer doubling: each face's parity to the root.
    for _ in range(64):
        done = anc == n
        if done.all():
            break
        flip = flip ^ np.where(done, 0, flip[anc])
        anc = np.where(done, anc, anc[anc])
    out = faces.copy()
    turn = flip[:n].astype(bool)
    out[turn] = out[turn][:, [0, 2, 1]]

    # Outward: a piece with negative signed volume is turned over whole.
    tri = np.asarray(verts, dtype=np.float64)[out]
    centre = np.zeros(3)
    if len(verts):
        centre = np.asarray(verts, dtype=np.float64).mean(axis=0)
    a, b, c = tri[:, 0] - centre, tri[:, 1] - centre, tri[:, 2] - centre
    vol = np.einsum("ij,ij->i", a, np.cross(b, c))
    per = np.bincount(comp, weights=vol, minlength=comp.max() + 1)
    inside = per[comp] < 0
    out[inside] = out[inside][:, [0, 2, 1]]
    return out


def compact(verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    used = np.unique(faces)
    remap = np.full(len(verts), -1, dtype=np.int64)
    remap[used] = np.arange(len(used))
    return verts[used], remap[faces]


def tidy(verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray, int]:
    """The reference's clean-up step: duplicates, specks, holes.

    Not `split_nonmanifold`: after a decimation the faces on an edge shared by
    three or more are the folds of a thin plate, and cutting them is what tore
    the tank's fender (the module docstring has the numbers).
    """
    faces = remove_duplicate_faces(faces)
    faces = drop_specks(faces, len(verts))
    verts, faces = compact(verts, faces)
    verts, faces, filled = fill_small_holes(verts, faces)
    return verts, faces, filled


def clean_decimate(
    verts: np.ndarray,
    faces: np.ndarray,
    target: int,
    say: Callable[[str], None] | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """TRELLIS.2's to_glb clean-up order, ending at about `target` faces.

    fill holes → decimate to 3x → tidy → decimate to the target → tidy.
    A mesh already under the target is tidied and returned.
    """
    import fast_simplification

    note = say or (lambda _m: None)
    v, f = weld(np.asarray(verts, dtype=np.float64), np.asarray(faces, dtype=np.int64))
    v, f, filled = fill_small_holes(v, f)
    holes = filled
    for goal in (3 * target, target):
        if len(f) > goal:
            v32, f32 = v.astype(np.float32), f.astype(np.int32)
            v, f = fast_simplification.simplify(v32, f32, 1.0 - goal / len(f))
            v, f = weld(np.asarray(v, dtype=np.float64), np.asarray(f, dtype=np.int64))
        v, f, filled = tidy(v, f)
        holes += filled
    f = unify_orientations(v, f)
    note(f"Mended {holes:,} small holes; {len(f):,} faces")
    return v, f
