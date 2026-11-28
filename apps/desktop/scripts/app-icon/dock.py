"""
d55: the planetrise icon redrawn so it reads in the Dock.

Each size is drawn on its own (optical sizes). The lattice gets coarser as the
icon shrinks, every mark sits on whole pixels of the size it is drawn at, and
the lit limb is a bold band that is nearly solid. The concept is unchanged:
a planet's lit limb rising from the lower-left, drawn only as rounded squares
on a near-black plate. Each mark's size and grey follow how lit the surface is.

    python3 dock.py r1          # one round: renders, sheet, dock strip
"""
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
D49 = os.path.normpath(os.path.join(HERE, '..', 'd49-moon-icon'))

DOCK_DARK = (0x1E, 0x1E, 0x20)
DOCK_LIGHT = (0xEC, 0xEC, 0xF0)
N_SUPER = 5.0  # Apple's continuous corner: the diagonal lands at 0.870 (n=5), Apple ~0.868
SIZES = (1024, 512, 256, 128, 64, 32, 16)
SHEET_SIZES = (1024, 256, 128, 64, 32, 16)


# ---------------------------------------------------------------- small math
def clamp01(v):
    return 0.0 if v < 0 else 1.0 if v > 1 else v


def smoothstep(a, b, x):
    t = clamp01((x - a) / (b - a)) if b != a else (1.0 if x >= a else 0.0)
    return t * t * (3 - 2 * t)


def norm(v):
    l = math.sqrt(sum(c * c for c in v)) or 1.0
    return tuple(c / l for c in v)


def light_dir(az, el):
    """az 0 = from the viewer, -pi/2 = from the left; el > 0 = from above. y is DOWN."""
    return norm((math.sin(az) * math.cos(el), -math.sin(el), math.cos(az) * math.cos(el)))


def mix(a, b, t):
    return tuple(int(round(x + (y - x) * t)) for x, y in zip(a, b))


def hexc(s):
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


# ------------------------------------------------------------------- the plate
def plate_geom(size):
    """Apple's macOS grid: an 824 plate on a 1024 canvas, centred; even sizes so
    the plate sits on whole pixels."""
    plate = {1024: 824, 512: 412, 256: 206, 128: 104, 64: 52, 32: 26, 16: 14}.get(size)
    if plate is None:
        plate = 2 * round(size * 824 / 1024 / 2)
    return plate, (size - plate) // 2


def squircle_mask(n_px, ss=None):
    ss = ss or (4 if n_px > 300 else 8)
    S = n_px * ss
    c = (S - 1) / 2
    a = S / 2
    ax = (np.abs(np.arange(S, dtype=np.float32) - c) / a) ** N_SUPER
    v = ax[None, :] + ax[:, None]
    m = ((v <= 1).astype(np.uint8)) * 255
    return Image.fromarray(m).resize((n_px, n_px), Image.BOX)


def inside(x, y, plate, margin):
    """Is (x, y) (plate pixels) inside the squircle shrunk by `margin` px?"""
    a = plate / 2 - margin
    if a <= 0:
        return False
    c = plate / 2
    return (abs(x - c) / a) ** N_SUPER + (abs(y - c) / a) ** N_SUPER <= 1


# --------------------------------------------------------------------- shading
def planet_value(u, v, sp):
    """(value, nz, d) at plate fraction (u, v); value 0..1; None far outside."""
    pcx, pcy = sp['centre']
    R = sp['radius']
    a, b = (u - pcx) / R, (v - pcy) / R
    d = math.hypot(a, b)
    if d >= 1:
        a, b, d = a / d * 0.995, b / d * 0.995, 0.995
    nz = math.sqrt(max(0.0, 1 - d * d))
    L = sp['L']
    lam = clamp01(a * L[0] + b * L[1] + nz * L[2])
    val = lam ** sp.get('gamma', 0.9)
    # the lit limb (atmosphere): the outermost lit ring is the brightest
    glow = sp.get('limb_glow', 0.0)
    if glow:
        g0, g1 = sp.get('glow_lam', (0.08, 0.35))
        val = max(val, glow * smoothstep(0.78, 0.96, d) * smoothstep(g0, g1, lam))
    return val, nz, d


def night_depth(u, v, sp):
    """How far into the night side (u, v) is: 0 at the terminator and on the
    lit side, growing toward the far side (the raw Lambert term, negated)."""
    pcx, pcy = sp['centre']
    R = sp['radius']
    a, b = (u - pcx) / R, (v - pcy) / R
    d = math.hypot(a, b)
    if d >= 1:
        a, b, d = a / d * 0.995, b / d * 0.995, 0.995
    nz = math.sqrt(max(0.0, 1 - d * d))
    L = sp['L']
    return max(0.0, -(a * L[0] + b * L[1] + nz * L[2]))


def disk_cover(u, v, half, sp, k=6):
    """Fraction of the square cell (centre u, v; half-size `half`) on the disk."""
    pcx, pcy = sp['centre']
    R = sp['radius']
    n = 0
    for j in range(k):
        y = v - half + (j + 0.5) * 2 * half / k
        for i in range(k):
            x = u - half + (i + 0.5) * 2 * half / k
            if (x - pcx) ** 2 + (y - pcy) ** 2 < R * R:
                n += 1
    return n / (k * k)


# ----------------------------------------------------------------------- marks
def corner_for(side, pitch, sp):
    """Round when small, the icon's own corner (~0.25 of the side) when large."""
    f = side / pitch
    k = smoothstep(sp.get('round_below', 0.30), sp.get('square_above', 0.72), f)
    r = side * (0.5 + (sp.get('corner', 0.25) - 0.5) * k)
    # a pixel is a pixel: at 1-3 px a mark cannot be a circle without going grey
    if side <= 3:
        r = min(r, (side - 1) * 0.5)
    return max(0.0, r)


def snap_side(s, pitch, gap):
    """Whole pixels, never closer than `gap` to the next mark."""
    return int(max(0, min(round(s), pitch - gap)))


def tone(t, sp):
    return mix(hexc(sp.get('night', '#2e2e33')), hexc(sp.get('day', '#f4f4f6')), t ** sp.get('grey_gamma', 1.0))


def lattice(plate, sp):
    """pitch, origin, and the cells that exist: a cell exists only if the whole
    cell sits inside the plate's margin, so every column ends cleanly and no
    mark gets in just because it happens to be small."""
    N = sp['cells']
    m = sp.get('margin', 0.033) * plate
    p = sp.get('pitch') or int((plate - 2 * m) // N)
    o = math.floor((plate - N * p) / 2)
    cells = []
    for j in range(N):
        for i in range(N):
            x0, y0 = o + i * p, o + j * p
            if all(inside(x, y, plate, m * 0.5) for x in (x0, x0 + p) for y in (y0, y0 + p)):
                cells.append((i, j))
    return p, o, cells


def snapped(plate, sp, p, o):
    """The planet's peak exactly on a row boundary at this size, so no lone mark
    pokes above the top run (it moves by under half a pitch)."""
    if not sp.get('snap_top', True):
        return sp
    pcx, pcy = sp['centre']
    top = (pcy - sp['radius']) * plate
    k = round((top - o) / p - sp.get('top_phase', 0.0))
    top2 = o + (k + sp.get('top_phase', 0.0)) * p
    return {**sp, 'centre': (pcx, top2 / plate + sp['radius'])}


def marks_p1(plate, sp):
    """A plain square lattice, N across, pitch a whole number of pixels."""
    p, o, cells = lattice(plate, sp)
    sp = snapped(plate, sp, p, o)
    gap = sp['gap_px'] if 'gap_px' in sp else max(1, round(sp.get('gap', 0.08) * p))
    out = []
    for i, j in cells:
        cx = o + i * p + p / 2
        cy = o + j * p + p / 2
        u, v = cx / plate, cy / plate
        cov = disk_cover(u, v, p / plate / 2, sp)
        # a cell barely on the disk gets no mark at all (a speck there reads
        # as an accident, not as the limb)
        if cov < sp.get('cov_min', 0.3):
            continue
        val, nz, d = planet_value(u, v, sp)
        t = smoothstep(sp['t0'], sp['t1'], val)
        f = sp['smin'] + (sp['smax'] - sp['smin']) * t ** sp.get('size_gamma', 1.0)
        # r4: the night side eases from the floor at the terminator to a lower
        # floor and a darker grey further in, so it has depth without specks
        dk = 0.0
        deep = sp.get('night_deep')
        if deep:
            dk = smoothstep(0.0, deep['span'], night_depth(u, v, sp)) * (1 - t)
            f -= (sp['smin'] - deep['smin']) * dk
        # the limb as a halftone: a cell part-off the disk gets a smaller mark,
        # so the edge reads as an arc, not a staircase
        edge = clamp01(cov / sp.get('cov_full', 0.55))
        if sp.get('grey_edge'):
            t *= edge
        else:
            f *= edge ** 0.5
        if not sp.get('night_marks', True) and t < 0.02:
            continue
        side = snap_side(f * p, p, gap)
        if side < sp.get('min_side', 1):
            continue
        out.append((cx, cy, side, t, p, i, j, cov, dk))
    # no orphans: a part-covered edge mark stays only if it touches a whole one
    # along its row or column (a mark hanging off a corner reads as an accident)
    full = {(m[5], m[6]) for m in out if m[7] >= sp.get('cov_full', 0.5)}
    keep = []
    for m in out:
        i, j = m[5], m[6]
        if m[7] >= sp.get('cov_full', 0.5) or any(n in full for n in ((i - 1, j), (i + 1, j), (i, j - 1), (i, j + 1))):
            keep.append(m[:5] + (m[8],))
    return keep


def marks_p3(plate, sp):
    """Latitude rows on the ball: each row as many marks as fit, spaced
    evenly around it; the marks stay upright rounded squares."""
    pcx, pcy = sp['centre'][0] * plate, sp['centre'][1] * plate
    R = sp['radius'] * plate
    p = sp.get('pitch') or plate / sp['cells']
    tilt = sp.get('tilt', -0.6)
    step = p / R
    gap = sp['gap_px'] if 'gap_px' in sp else max(1, round(sp.get('gap', 0.08) * p))
    pts = []
    lat = -math.pi / 2 + step * sp.get('lat_phase', 0.5)
    while lat <= math.pi / 2:
        cl, sl = math.cos(lat), math.sin(lat)
        ring = max(1, int(round(2 * math.pi * cl / step)))
        for a in range(ring):
            lon = 2 * math.pi * (a + 0.5 * (sp.get('stagger', 0) and (round(lat / step) % 2))) / ring
            x3, y3, z3 = cl * math.sin(lon), sl, cl * math.cos(lon)
            y4 = y3 * math.cos(tilt) - z3 * math.sin(tilt)
            z4 = y3 * math.sin(tilt) + z3 * math.cos(tilt)
            if z4 < sp.get('zmin', 0.12):
                continue
            x, y = pcx + x3 * R, pcy + y4 * R
            if sp.get('snap_px'):
                x, y = round(x * 2) / 2, round(y * 2) / 2
            pts.append([x, y, z4])
        lat += step
    # nearest neighbour on screen
    arr = np.array([[q[0], q[1]] for q in pts]) if pts else np.zeros((0, 2))
    out = []
    for k, (x, y, z4) in enumerate(pts):
        if len(arr) > 1:
            dd = np.hypot(arr[:, 0] - x, arr[:, 1] - y)
            dd[k] = 1e9
            nn = dd.min()
        else:
            nn = p
        u, v = x / plate, y / plate
        val, nz, d = planet_value(u, v, sp)
        t = smoothstep(sp['t0'], sp['t1'], val)
        f = sp['smin'] + (sp['smax'] - sp['smin']) * t ** sp.get('size_gamma', 1.0)
        f *= (1 - sp.get('fore', 0.2)) + sp.get('fore', 0.2) * z4
        if not sp.get('night_marks', True) and t < 0.02:
            continue
        s = min(f * p, nn - gap)
        side = int(max(0, round(s)))
        if side < sp.get('min_side', 1):
            continue
        out.append((x, y, side, t, p))
    return out


def draw_solid(plate, sp, ss=16):
    """Below a pixel per mark the lattice is its own average: the crescent as one
    shape, its outer edge crisp, its inner edge the same light falloff."""
    S = plate * ss
    g = (np.arange(S, dtype=np.float32) + 0.5) / S
    U, V = np.meshgrid(g, g)
    pcx, pcy = sp['centre']
    R = sp['radius']
    A, B = (U - pcx) / R, (V - pcy) / R
    D = np.hypot(A, B)
    on = D < 1
    if sp.get('step_cells'):
        # the outer edge quantised to a lattice of `step_cells` across: a pixel
        # is on the disk when its cell's centre is (the 64's stairs, finer)
        n = sp['step_cells']
        m = sp.get('margin', 0.033)
        p = int((plate - 2 * m * plate) // n)
        o = math.floor((plate - n * p) / 2)
        px = (np.arange(S, dtype=np.float32) + 0.5) / ss
        cell = np.floor((px - o) / p)
        cc = (o + (cell + 0.5) * p) / plate
        CU, CV = np.meshgrid(cc, cc)
        on = np.hypot((CU - pcx) / R, (CV - pcy) / R) < 1
        on &= (px[None, :] >= o) & (px[None, :] < o + n * p) & (px[:, None] >= o) & (px[:, None] < o + n * p)
    NZ = np.sqrt(np.clip(1 - D * D, 0, 1))
    L = sp['L']
    lam = np.clip(A * L[0] + B * L[1] + NZ * L[2], 0, 1)
    val = lam ** sp.get('gamma', 0.9)
    glow = sp.get('limb_glow', 0.0)
    if glow:
        ss_ = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
        g0, g1 = sp.get('glow_lam', (0.08, 0.35))
        val = np.maximum(val, glow * ss_(0.78, 0.96, D) * ss_(g0, g1, lam))
    t0, t1 = sp['t0'], sp['t1']
    T = np.clip((val - t0) / (t1 - t0), 0, 1)
    T = T * T * (3 - 2 * T) * on
    # keep it inside the plate's margin, like the marks
    c = S / 2
    a = S / 2 - sp.get('margin', 0.033) * S
    X = np.abs(np.arange(S, dtype=np.float32) + 0.5 - c) / a
    T = T * (((X[None, :] ** N_SUPER) + (X[:, None] ** N_SUPER)) <= 1)
    base = np.asarray(plate_fill(plate, ss, sp), dtype=np.float32)
    body = sp.get('solid_body')
    if body:
        # r4: the planet's night side as a flat tone (the lattice's own average
        # at this size), easing from `night` at the terminator to `deep`
        inner = on & ((((X[None, :] ** N_SUPER) + (X[:, None] ** N_SUPER)) <= 1))
        depth = np.clip(-(A * L[0] + B * L[1] + NZ * L[2]), 0, None)
        q = np.clip(depth / body['span'], 0, 1)
        q = (q * q * (3 - 2 * q))[..., None]
        col = np.array(hexc(body['night']), np.float32) * (1 - q) + np.array(hexc(body['deep']), np.float32) * q
        base = np.where(inner[..., None], col, base)
    day = np.array(hexc(sp.get('day', '#f4f4f6')), dtype=np.float32)
    img = base + (day - base) * T[..., None]
    return Image.fromarray(img.clip(0, 255).astype(np.uint8)).resize((plate, plate), Image.BOX)


def draw_marks(plate, marks, sp, ss):
    img = plate_fill(plate, ss, sp)
    d = ImageDraw.Draw(img)
    margin = sp.get('margin', 0.033) * plate
    for m in marks:
        cx, cy, side, t, p = m[:5]
        dk = m[5] if len(m) > 5 else 0.0
        x0 = math.floor(cx - side / 2 + 1e-6)
        y0 = math.floor(cy - side / 2 + 1e-6)
        r = corner_for(side, p, sp)
        # whole marks only: the box (less what its corners round off) inside the plate
        k = side / 2 - r * 0.29
        ccx, ccy = x0 + side / 2, y0 + side / 2
        if sp.get('layout') == 'rows' and not all(inside(ccx + sx * k, ccy + sy * k, plate, margin) for sx in (-1, 1) for sy in (-1, 1)):
            continue
        col = tone(t, sp)
        if dk and sp.get('night_deep'):
            col = mix(col, hexc(sp['night_deep']['night']), dk)
        rsq(d, x0 * ss, y0 * ss, side * ss, int(round(r * ss)), col)
    return img.resize((plate, plate), Image.BOX)


def rsq(d, x0, y0, w, r, col):
    """A rounded square covering pixels [x0, x0 + w) — drawn from parts, so no
    seam at any width (PIL's rounded_rectangle leaves one at w/2 - 1)."""
    x1, y1 = x0 + w - 1, y0 + w - 1
    r = min(r, w // 2)
    if r <= 0:
        d.rectangle([x0, y0, x1, y1], fill=col)
        return
    if 2 * r >= w - 1:
        d.ellipse([x0, y0, x1, y1], fill=col)
        return
    d.rectangle([x0 + r, y0, x1 - r, y1], fill=col)
    d.rectangle([x0, y0 + r, x1, y1 - r], fill=col)
    e = 2 * r - 1
    for ex, ey in ((x0, y0), (x1 - e, y0), (x0, y1 - e), (x1 - e, y1 - e)):
        d.ellipse([ex, ey, ex + e, ey + e], fill=col)


def plate_fill(plate, ss, sp):
    top, bot = hexc(sp.get('plate_top', '#26262b')), hexc(sp.get('plate_bottom', '#0e0e10'))
    W = plate * ss
    col = Image.new('RGB', (1, W))
    for y in range(W):
        col.putpixel((0, y), mix(top, bot, y / max(1, W - 1)))
    return col.resize((W, W))


def dither(img, seed=11):
    a = np.asarray(img).astype(np.int16)
    rnd = np.random.default_rng(seed).choice([-1, 0, 0, 1], size=a.shape[:2])
    a = np.clip(a + rnd[..., None], 0, 255).astype(np.uint8)
    return Image.fromarray(a)


# ---------------------------------------------------------------- the icon
def compose(art, size, sp):
    plate, off = plate_geom(size)
    mask = squircle_mask(plate)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    if size >= 64 and sp.get('shadow', True):
        # Apple's template: a soft shadow just under the plate
        sh = Image.new('L', (size, size), 0)
        sh.paste(mask, (off, off + max(1, round(size * 0.010))))
        sh = sh.filter(ImageFilter.GaussianBlur(max(1, size * 0.012)))
        layer = Image.new('RGBA', (size, size), (0, 0, 0, 255))
        layer.putalpha(sh.point(lambda q: int(q * 0.30)))
        out = Image.alpha_composite(out, layer)
    p = art.convert('RGBA')
    # the rim: a fine light edge all round (brighter on top) so the plate holds
    # its shape on a dark Dock; 1 px below 128, ~2.5 px at 1024
    w = 1 if size <= 128 else max(1, round(size / 400))
    # pad first: the plate touches the image border, where MinFilter does not erode
    padded = Image.new('L', (plate + 2 * (w + 1), plate + 2 * (w + 1)), 0)
    padded.paste(mask, (w + 1, w + 1))
    edge = padded.filter(ImageFilter.MinFilter(2 * w + 1)).crop((w + 1, w + 1, w + 1 + plate, w + 1 + plate))
    ring = np.clip(np.asarray(mask, dtype=np.int16) - np.asarray(edge, dtype=np.int16), 0, 255).astype(np.float32)
    ys = np.linspace(0, 1, plate, dtype=np.float32)[:, None]
    mode = sp.get('rim_mode', 'all')
    if mode == 'all':
        rim, fall = sp.get('rim', 0.22), sp.get('rim_fall', 0.65)
        if 64 <= size <= 128 and 'rim_dock' in sp:
            # the Dock art: the hairline is all that separates the plate's top
            # half (#26) from a dark Dock (#1e), so it is held brighter there
            rim, fall = sp['rim_dock']
        strength = rim * (1.0 - fall * ys)
        ring = ring * strength
    else:
        # the top inner highlight: white at `hi` along the top edge, gone by
        # mid-height, ~2 px at 1024 (scaled, never under 1 px)
        wt = max(1, round(2 * size / 1024))
        padded2 = Image.new('L', (plate + 2 * (wt + 1), plate + 2 * (wt + 1)), 0)
        padded2.paste(mask, (wt + 1, wt + 1))
        edge2 = padded2.filter(ImageFilter.MinFilter(2 * wt + 1)).crop((wt + 1, wt + 1, wt + 1 + plate, wt + 1 + plate))
        band = np.clip(np.asarray(mask, dtype=np.int16) - np.asarray(edge2, dtype=np.int16), 0, 255).astype(np.float32)
        fade = np.clip(1.0 - ys / 0.5, 0, 1)
        top = band * sp.get('hi', 0.14) * fade
        # plus, in 'top+edge', a faint even edge all round so the sides and
        # bottom hold too
        all_round = ring * sp.get('edge', 0.0) if mode == 'top+edge' else 0
        ring = np.maximum(top, all_round)
    ring = ring.clip(0, 255).astype(np.uint8)
    white = Image.new('RGBA', (plate, plate), (255, 255, 255, 255))
    white.putalpha(Image.fromarray(ring))
    p = Image.alpha_composite(p, white)
    p.putalpha(mask)
    out.alpha_composite(p, (off, off))
    return out


def render(size, spec):
    """One size of one candidate. `spec` = base dict + per-size overrides."""
    sp = dict(spec['base'])
    for lim, over in spec.get('by_size', ()):  # [(max_size, overrides)], first match from small
        if size <= lim:
            sp.update(over)
            break
    sp['L'] = light_dir(*sp['light'])
    plate, _ = plate_geom(size)
    ss = 4 if size >= 512 else 8 if size >= 128 else 16
    if sp.get('layout') == 'solid':
        art = draw_solid(plate, sp, 16)
    else:
        marks = (marks_p3 if sp.get('layout') == 'rows' else marks_p1)(plate, sp)
        art = draw_marks(plate, marks, sp, ss)
    if size >= 256:
        art = dither(art)
    return compose(art, size, sp)


def render_all(name, spec, outdir):
    os.makedirs(outdir, exist_ok=True)
    ims = {}
    for s in SIZES:
        ims[s] = render(s, spec)
        ims[s].save(os.path.join(outdir, f'{name}-{s}.png'))
    return ims


def from_master(path):
    """A baseline: one 1024 master, every size a plain downscale (what the app does today)."""
    m = Image.open(path).convert('RGBA')
    return {s: (m if s == 1024 else m.resize((s, s), Image.LANCZOS)) for s in SIZES}


# ------------------------------------------------------------------ the sheets
def _label(d, xy, text, col):
    d.text(xy, text, fill=col)


def sheet(cands, out):
    """Each candidate: a dark and a light band; 1024 shown at 256, then 256, 128,
    64, 32, 16 at 1:1, then 64 x2, 32 x4, 16 x8 (nearest) so the pixels show."""
    G = 22
    band_h = 256 + 2 * G
    W = G + 256 + G + 256 + G + 128 + G + 64 + G + 32 + G + 16 + G * 2 + 128 + G + 128 + G + 128 + G
    H = 30 + len(cands) * (2 * band_h + 40)
    S = Image.new('RGBA', (W, H), (250, 250, 252, 255))
    d = ImageDraw.Draw(S)
    y = 10
    _label(d, (G, y), 'sizes: 1024 (shown at 256) | 256 | 128 | 64 | 32 | 16 at 1:1 | zoom: 64 x2, 32 x4, 16 x8', (40, 40, 44))
    y += 20
    for name, ims in cands:
        _label(d, (G, y + 4), name, (20, 20, 24))
        y += 22
        for bg in (DOCK_DARK, DOCK_LIGHT):
            S.paste(Image.new('RGBA', (W, band_h), bg + (255,)), (0, y))
            x = G
            cy = y + band_h // 2
            S.alpha_composite(ims[1024].resize((256, 256), Image.LANCZOS), (x, cy - 128))
            x += 256 + G
            for s in (256, 128, 64, 32, 16):
                S.alpha_composite(ims[s], (x, cy - s // 2))
                x += s + G
            x += G
            for s, z in ((64, 2), (32, 4), (16, 8)):
                S.alpha_composite(ims[s].resize((s * z, s * z), Image.NEAREST), (x, cy - 64))
                x += 128 + G
            y += band_h
        y += 18
    S.save(out)
    return S


def neighbours():
    """Generic Dock neighbours (no brands): flat plates with simple shapes."""
    specs = [
        ('#2f7cf6', '#1a5fd6', 'ring', (255, 255, 255)),
        ('#f5f5f7', '#dcdce0', 'bars', (90, 90, 96)),
        ('#ff9f0a', '#f07800', 'tri', (255, 255, 255)),
        ('#34c759', '#1fa847', 'squares', (255, 255, 255)),
        ('#3a3a3f', '#1c1c1f', 'chart', (240, 240, 244)),
        ('#e9e9ee', '#c9c9cf', 'dot', (40, 40, 46)),
    ]
    out = []
    for top, bot, glyph, ink in specs:
        size = 512
        plate, off = plate_geom(size)
        img = Image.new('RGB', (plate, plate))
        t, b = hexc(top), hexc(bot)
        for yy in range(plate):
            ImageDraw.Draw(img).line([(0, yy), (plate, yy)], fill=mix(t, b, yy / plate))
        d = ImageDraw.Draw(img)
        c = plate / 2
        if glyph == 'ring':
            d.ellipse([c - 120, c - 120, c + 120, c + 120], outline=ink, width=34)
        elif glyph == 'bars':
            for k in range(3):
                d.rounded_rectangle([c - 130, c - 100 + k * 80, c + 130, c - 60 + k * 80], 18, fill=ink)
        elif glyph == 'tri':
            d.polygon([(c - 110, c + 100), (c + 120, c), (c - 110, c - 100)], fill=ink)
        elif glyph == 'squares':
            d.rounded_rectangle([c - 130, c - 130, c + 130, c + 130], 40, outline=ink, width=30)
            d.rounded_rectangle([c - 50, c - 50, c + 50, c + 50], 18, fill=ink)
        elif glyph == 'chart':
            for k, hgt in enumerate((90, 170, 130, 220)):
                d.rounded_rectangle([c - 150 + k * 80, c + 120 - hgt, c - 100 + k * 80, c + 120], 10, fill=ink)
        elif glyph == 'dot':
            d.ellipse([c - 140, c - 140, c + 140, c + 140], outline=ink, width=22)
            d.ellipse([c - 40, c - 40, c + 40, c + 40], fill=ink)
        ic = compose(img, size, {'rim': 0.10})
        out.append(ic)
    return out


def dock_strip(cands, out, tiles=None):
    """The real test: each candidate in a Dock between generic neighbours, at
    the default tile (48 pt): 96 px on Retina (from the 128 art), 48 px on a
    1x display (from the 64 art); and a small Dock (32 pt): 64 px / 32 px."""
    nb = neighbours()
    rows = []
    for name, ims in cands:
        rows.append((name, ims))
    tiles = tiles or [(96, 128, 'Retina, default 48 pt'), (64, 64, 'Retina, small 32 pt'), (48, 64, '1x display, 48 pt')]
    G = 16
    T = max(t for t, _, _ in tiles)
    W = 2 * (7 * T + 8 * 6 + 2 * G) + 3 * G + 160
    blockH = sum(t + 22 for t, _, _ in tiles) + 30
    H = 20 + len(rows) * blockH
    S = Image.new('RGBA', (W, H), (250, 250, 252, 255))
    d = ImageDraw.Draw(S)
    y = 10
    for name, ims in rows:
        _label(d, (G, y), name, (20, 20, 24))
        y += 18
        for tile, src, lab in tiles:
            x = G
            for bg in (DOCK_DARK, DOCK_LIGHT):
                bw = 7 * tile + 8 * 6 + 2 * 4
                bar = Image.new('RGBA', (bw, tile + 10), (0, 0, 0, 0))
                ImageDraw.Draw(bar).rounded_rectangle([0, 0, bw - 1, tile + 9], radius=max(8, tile // 4),
                                                      fill=bg + (255,), outline=mix(bg, (128, 128, 128), 0.25) + (255,))
                S.alpha_composite(bar, (x, y))
                icons = nb[:3] + [ims[src]] + nb[3:]
                xx = x + 4 + 6
                for k, ic in enumerate(icons):
                    S.alpha_composite(ic.resize((tile, tile), Image.LANCZOS), (xx, y + 5))
                    xx += tile + 6
                x += bw + 2 * G
            _label(d, (x - G, y + tile // 2), lab, (60, 60, 66))
            y += tile + 22
        y += 12
    S.save(out)
    return S


# ------------------------------------------------------------------ candidates
BASE = dict(
    layout='grid', centre=(0.72, 0.98), radius=0.85, light=(-2.1, 0.55),
    t0=0.10, t1=0.55, smin=0.16, smax=0.90, gap=0.08, gamma=0.9, limb_glow=0.9,
    night='#2e2e33', day='#f4f4f6', margin=0.033, cov_full=0.5, cov_min=0.5,
)

ROUNDS = {}

ROUNDS['r0'] = [  # the textbook move (fewer, bigger marks); kept as the foil
    ('A  P1 bold, optical sizes (15 > 11 > 9 > 7 > 6 > 4 across)', dict(
        base={**BASE, 'cells': 15},
        by_size=[(16, dict(cells=4, night_marks=False, t1=0.45)),
                 (32, dict(cells=6, night_marks=False, t1=0.45)),
                 (64, dict(cells=7, night='#2a2a2e')),
                 (128, dict(cells=9)),
                 (256, dict(cells=11))])),
    ('B  P1 broad crescent (light more frontal), optical sizes', dict(
        base={**BASE, 'cells': 15, 'light': (-1.75, 0.6)},
        by_size=[(16, dict(cells=4, night_marks=False, t1=0.45)),
                 (32, dict(cells=6, night_marks=False, t1=0.45)),
                 (64, dict(cells=7, night='#2a2a2e')),
                 (128, dict(cells=9)),
                 (256, dict(cells=11))])),
    ('C  P3 rows bold, optical sizes', dict(
        base={**BASE, 'layout': 'rows', 'cells': 16, 'tilt': -0.6, 'gap': 0.10},
        by_size=[(16, dict(cells=5, night_marks=False, snap_px=True, t1=0.45)),
                 (32, dict(cells=7, night_marks=False, snap_px=True, t1=0.45)),
                 (64, dict(cells=8, snap_px=True)),
                 (128, dict(cells=10)),
                 (256, dict(cells=12))])),
]

SOLID = dict(layout='solid')
HALF_P1 = [(16, SOLID), (32, SOLID),
           (64, dict(cells=13, gap_px=0, smax=1.0, night_marks=False)),
           (128, dict(cells=15, gap_px=0, smax=1.0, night='#232327')),
           (256, dict(cells=15, gap_px=1, smax=0.97, night='#303035'))]
HALF_P3 = [(16, SOLID), (32, SOLID),
           (64, dict(cells=13, gap_px=0, smax=1.0, night_marks=False, snap_px=True)),
           (128, dict(cells=15, gap_px=0, smax=1.0, night='#232327')),
           (256, dict(cells=15, gap_px=1, smax=0.97, night='#303035'))]

# the Dock art is heavier than the 1024: the light ramp steepens as the icon
# shrinks (optical sizes), the 1024 keeps the long ramp the user likes up close
R1_BY = [(16, {**SOLID, 't0': 0.12, 't1': 0.50}), (32, {**SOLID, 't0': 0.12, 't1': 0.50}),
         (64, dict(cells=13, gap_px=0, smax=1.0, night_marks=False, t0=0.10, t1=0.55, corner=0.12)),
         (128, dict(cells=15, gap_px=0, smax=1.0, night='#232327', t0=0.10, t1=0.60)),
         (256, dict(cells=15, gap_px=1, smax=0.97, night='#303035', t0=0.08, t1=0.70))]
R1_BY_P3 = [(s_, {**o, 'snap_px': True} if s_ == 64 else o) for s_, o in R1_BY]
R1_BASE = {**BASE, 'cells': 15, 'smax': 0.88, 'gap': 0.10, 'night': '#38383d',
           'light': (-2.1, 0.71), 't0': 0.06, 't1': 0.80, 'limb_glow': 1.0}

ROUNDS['r1'] = [
    ('D  P1 halftone: 15 across, lit marks close up as it shrinks, solid crescent at 32/16', dict(
        base=R1_BASE, by_size=R1_BY)),
    ('D2 P1 halftone, tapered: the limb glow fades with the light, so both ends of the crescent fall away', dict(
        base={**R1_BASE, 'glow_lam': (0.30, 0.62)}, by_size=R1_BY)),
    ('E  P3 halftone: latitude rows, same rules', dict(
        base={**R1_BASE, 'layout': 'rows', 'cells': 16, 'tilt': -0.6}, by_size=R1_BY_P3)),
]

TAPER = dict(cov_min=0.2, cov_full=0.9, min_side=2)
R2_BY = [(16, {**SOLID, 't0': 0.12, 't1': 0.50}),
         (32, {**SOLID, 't0': 0.12, 't1': 0.50, 'step_cells': 8}),
         (64, dict(cells=13, gap_px=0, smax=1.0, night_marks=False, t0=0.10, t1=0.55, corner=0.12)),
         (128, dict(cells=15, gap_px=0, smax=1.0, night='#232327', t0=0.10, t1=0.60)),
         (256, dict(cells=15, gap_px=1, smax=0.97, night='#303035', t0=0.08, t1=0.70))]
D2_BASE = {**R1_BASE, 'glow_lam': (0.30, 0.62)}


def by_with(by, size, over):
    return [(s_, {**o, **over} if s_ == size else o) for s_, o in by]


def by_all(by, over, min_size=64):
    return [(s_, {**o, **over} if s_ >= min_size else o) for s_, o in by]


R2_GAPS = by_with(R2_BY, 128, dict(gap_px=1))
R2_TAPER = [(s_, {**o, **TAPER, **({'min_side': 3} if s_ == 64 else {})} if s_ in (64, 128) else o)
            for s_, o in R2_GAPS]
E_BASE = {**D2_BASE, 'layout': 'rows', 'cells': 16, 'tilt': -0.6}
E_BY = [(16, R2_BY[0][1]), (32, R2_BY[1][1]),
        (64, dict(cells=12, gap_px=1, smax=1.0, night_marks=False, t0=0.10, t1=0.55, corner=0.12, snap_px=True)),
        (128, dict(cells=15, gap_px=1, smax=1.0, night='#232327', t0=0.10, t1=0.60, snap_px=True)),
        (256, dict(cells=16, gap_px=1, smax=0.97, night='#303035', t0=0.08, t1=0.70))]
# hybrid: E's rows at 256 and up, D2's lattice (gaps + taper) at 128 and below
HYB_BY = [(16, R2_TAPER[0][1]), (32, R2_TAPER[1][1]),
          (64, {**R2_TAPER[2][1], 'layout': 'grid'}),
          (128, {**R2_TAPER[3][1], 'layout': 'grid', 'cells': 15}),
          (256, E_BY[4][1])]

ROUNDS['r2'] = [
    ('G1 D2, 128 closed (r1), 32 now stepped', dict(base=D2_BASE, by_size=R2_BY)),
    ('G2 D2, 128 with 1 px gaps', dict(base=D2_BASE, by_size=R2_GAPS)),
    ('G3 D2, 128 gaps + edge marks taper with the limb (at 64 and 128)', dict(base=D2_BASE, by_size=R2_TAPER)),
    ('G4 P3 (E) snapped: marks on whole pixels, 1 px gaps, at 128 and 64', dict(base=E_BASE, by_size=E_BY)),
    ('G5 hybrid: P3 rows at 256 and up, G3 lattice at 128 and below', dict(base=E_BASE, by_size=HYB_BY)),
]
R2_TILES = [(128, 128, 'Retina 64 pt'), (116, 128, 'THIS Mac: 58 pt Retina'),
            (96, 128, 'Retina 48 pt'), (48, 64, '1x display 48 pt')]

# the agreed icon (round 2 + condition 1): G3, and the plate's hairline held
# brighter on the Dock art so the tile exists on a dark Dock
RIM_DOCK = dict(rim_dock=(0.30, 0.5))
ROUNDS['final'] = [
    ('G3 the pick: P1 lattice, 1 px gaps at 128, edge taper at 64/128, stepped solid 32, solid 16',
     dict(base={**D2_BASE, **RIM_DOCK}, by_size=R2_TAPER)),
    ('G5 alternate: P3 latitude rows at 256 and up, G3 below',
     dict(base={**E_BASE, **RIM_DOCK}, by_size=HYB_BY)),
]
BASELINES = [
    ('ref  P1 as it is today (F1, one master scaled down)', os.path.join(D49, 'iter', 'F1-p1-plus.png')),
    ('ref  P3 as it is today (F2, one master scaled down)', os.path.join(D49, 'iter', 'F2-p3b-plus.png')),
]


TILES = {'r2': R2_TILES, 'final': R2_TILES}


def run_round(tag):
    outdir = os.path.join(HERE, tag)
    cands = []
    for name, spec in ROUNDS[tag]:
        key = name.split()[0]
        cands.append((name, render_all(f'{tag}-{key}', spec, outdir)))
        print('rendered', name)
    refs = [(n, from_master(p)) for n, p in BASELINES if os.path.exists(p)] if tag == 'r1' else []
    sheet(cands + refs, os.path.join(HERE, f'{tag}-sheet.png'))
    dock_strip(cands + refs, os.path.join(HERE, f'{tag}-dock.png'), TILES.get(tag))
    print('sheet', tag)


if __name__ == '__main__':
    run_round(sys.argv[1] if len(sys.argv) > 1 else 'r1')
