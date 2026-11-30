"""
HOW CLOSE A RECONSTRUCTION'S VIDEO IS TO THE ORIGINAL: shared by recon-score.py (the
scorecard after a run) and recon-compare.py (the check the teacher runs before it
presents). Motion over time (timing) and local defects (where a part of the frame
shows something else).
"""
import subprocess


def motion(path):
    import numpy as np
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-vf', 'scale=160:90,format=gray,fps=30',
                        '-f', 'rawvideo', '-'], capture_output=True, check=True)
    f = np.frombuffer(p.stdout, np.uint8).reshape(-1, 90, 160).astype(np.float32)
    return np.abs(np.diff(f, axis=0)).mean(axis=(1, 2))


def timing(orig, ours):
    import numpy as np
    a, b = motion(orig), motion(ours)
    n = min(len(a), len(b))
    a, b = a[:n], b[:n]
    k = np.ones(6) / 6
    sa, sb = np.convolve(a, k, 'same'), np.convolve(b, k, 'same')
    win, hop, maxlag = 120, 60, 90
    shifts = []
    for s in range(0, n - win, hop):
        ref = sa[s:s + win]
        if ref.std() < 0.3:
            continue
        best, lag = -2.0, 0
        for L in range(-maxlag, maxlag + 1):
            if s + L < 0 or s + L + win > n:
                continue
            seg = sb[s + L:s + L + win]
            if seg.std() < 1e-6:
                continue
            c = float(np.corrcoef(ref, seg)[0, 1])
            if c > best:
                best, lag = c, L
        shifts.append((round(s / 30, 1), round(lag / 30, 2), round(best, 2)))
    fitted = [l for _, l, c in shifts if c > 0.5]
    return {
        'motion_ratio': round(float(b.sum() / a.sum()), 2) if a.sum() else None,
        'moving_original': round(float((a > 0.6).mean()), 2),
        'moving_ours': round(float((b > 0.6).mean()), 2),
        'correlation': round(float(np.corrcoef(sa, sb)[0, 1]), 2),
        'windows_within_0.25s': f'{sum(1 for _, l, c in shifts if c > 0.5 and abs(l) <= 0.25)} of {len(shifts)}',
        'median_shift_s': round(float(np.median(fitted)), 2) if fitted else None,
        'off_windows': [(t, l, c) for t, l, c in shifts if c <= 0.5 or abs(l) > 0.25],
    }


def frame_size(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                        '-of', 'csv=p=0', str(path)], capture_output=True, text=True)
    try:
        w, h = (int(x) for x in r.stdout.strip().split(',')[:2])
        return w, h
    except ValueError:
        return 1920, 1080


def shapes(f, stand_out=50.0, grow=2, min_area=0.0015):
    """The things drawn on a frame: pixels more than `stand_out` grey levels from the frame's
    median (its background), joined when under `grow` pixels apart (the letters of a word,
    a logo's mark and its name), each a box in fractions of the frame, largest first.
    MEASURED 2026-11-29 on the 160x90 compare frames of b14-l: the logo stands 130-210
    levels out of a halftone field whose own texture stays under 40; the original's logo
    at 0.5 s, still fading in, stands 40 out, so at 50 it counts as not there yet.
    A box is good to one compare pixel (12 px of a 1080p film): the frames' blur widens a
    bright edge by one. A shape over half the frame is the background (the median)."""
    import numpy as np
    H, W = f.shape
    m = np.abs(f - float(np.median(f))) > stand_out
    g = m.copy()
    for dy in range(-grow, grow + 1):
        for dx in range(-grow, grow + 1):
            g |= np.roll(np.roll(m, dy, 0), dx, 1)
    seen, out = np.zeros_like(g), []
    for y0, x0 in zip(*np.nonzero(g)):
        if seen[y0, x0]:
            continue
        stack, pts = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            pts.append((y, x))
            for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= yy < H and 0 <= xx < W and g[yy, xx] and not seen[yy, xx]:
                    seen[yy, xx] = True
                    stack.append((yy, xx))
        ys, xs = np.array(pts).T
        core = m[ys, xs]
        if core.sum() < min_area * H * W:
            continue
        ys, xs = ys[core], xs[core]
        out.append({'x0': xs.min() / W, 'x1': (xs.max() + 1) / W, 'y0': ys.min() / H, 'y1': (ys.max() + 1) / H,
                    'area': float(core.sum()) / (H * W)})
    return sorted(out, key=lambda s: -s['area'])


def _box(s, size):
    W, H = size
    return f"x {s['x0'] * W:.0f}-{s['x1'] * W:.0f}, y {s['y0'] * H:.0f}-{s['y1'] * H:.0f}"


def _overlap(p, q):
    w = min(p['x1'], q['x1']) - max(p['x0'], q['x0'])
    h = min(p['y1'], q['y1']) - max(p['y0'], q['y0'])
    return max(0.0, w) * max(0.0, h)


def _area(q):
    return (q['x1'] - q['x0']) * (q['y1'] - q['y0'])


def _centre(s):
    return (s['x0'] + s['x1']) / 2, (s['y0'] + s['y1']) / 2


def _match(s, pool):
    """The shape in `pool` that is the same thing as `s`, or None. Overlapping only: the
    nearest one instead read b14-l at 3.88 s as "the original's logo is your lens, 0.3x as
    wide" (ours had dropped the logo already). Same thing: a fair share of both (IoU 0.2), or
    one mostly inside the other (a logo drawn 3x too big holds the original's box whole, at
    IoU 0.11); a box only touching the edge of another (the lens, half on the logo's box) is
    a different thing."""
    def same(q):
        i = _overlap(s, q)
        return i >= 0.2 * (_area(s) + _area(q) - i) or i >= 0.7 * min(_area(s), _area(q))

    hits = [q for q in pool if same(q)]
    return max(hits, key=lambda q: _overlap(s, q)) if hits else None


def shape_gap(o, c, size=(1920, 1080), t=None):
    """What differs between the shapes of an original frame `o` and ours `c`, in pixels of the
    film, or '' when they match. MEASURED 2026-11-29 (b10-l to b14-l): the opener failed five
    runs in a row as "most of the frame (the background?)". It was the logo: drawn full size
    at 0.5 s where the original has none yet, 2.4x as wide at 3 s and run into "Inspector".
    The background guess sent the teacher to the halftone each time."""
    W, H = size
    a, b = shapes(o), shapes(c)

    def box(s):
        return _box(s, size)

    at = f'at {t:.2f} s ' if t is not None else ''
    if not a and not b:
        return ''
    if not a:
        return f"{at}the original shows nothing drawn yet; yours draws {box(b[0])}"
    if not b:
        return f"{at}yours shows nothing drawn; the original draws {box(a[0])}"

    overlap, centre, area, match = _overlap, _centre, _area, _match
    a, b = a[:3], b[:3]
    pairs = [(s, match(s, b)) for s in a]
    notes = []
    for s, m in pairs:
        if m is None:
            # b14-l at 2.38 s: "Insp" was there, but touching the oversized logo, so the two
            # were one shape in ours.
            taken = [q for _, q in pairs if q is not None]
            touch = [q for q in taken if overlap(s, q) >= 0.15 * area(s)]
            notes.append(f"in yours, the original's {box(s)} runs into {box(touch[0])} (the original keeps them apart)"
                         if touch else f"yours draws nothing at the original's {box(s)}")
            continue
        joined = [p for p, q in pairs if q is m]
        if len(joined) > 1 and s is joined[0]:
            notes.append(f"the original's {' and '.join(box(p) for p in joined)} run together in yours as {box(m)}")
            continue
        if len(joined) > 1:
            continue
        wr = (m['x1'] - m['x0']) / max(1e-6, s['x1'] - s['x0'])
        hr = (m['y1'] - m['y0']) / max(1e-6, s['y1'] - s['y0'])
        dx = (centre(m)[0] - centre(s)[0]) * W
        dy = (centre(m)[1] - centre(s)[1]) * H
        # A size gap counts past 2 compare pixels too (one is 12 px of a 1080p film: b5-l's
        # 60 px word read "0.8x as tall" off a single row).
        dw = abs((m['x1'] - m['x0']) - (s['x1'] - s['x0'])) * 160
        dh = abs((m['y1'] - m['y0']) - (s['y1'] - s['y0'])) * 90
        how = [f'{r:.1f}x as {word}' for r, word, d in ((wr, 'wide', dw), (hr, 'tall', dh))
               if not 0.85 <= r <= 1.18 and d > 2.5]
        if abs(dx) > 0.03 * W:
            how.append(f"{abs(dx):.0f} px {'right' if dx > 0 else 'left'}")
        if abs(dy) > 0.03 * H:
            how.append(f"{abs(dy):.0f} px {'lower' if dy > 0 else 'higher'}")
        if how:
            notes.append(f"the original's {box(s)} is {box(m)} in yours ({', '.join(how)})")
    for q in b:
        if not any(m is q for _, m in pairs) and q['area'] > 0.25 * b[0]['area']:
            notes.append(f'yours also draws {box(q)}, which the original does not')
    return (at + '; '.join(notes)) if notes else ''


def shape_change(o1, c1, o2, c2, size=(1920, 1080), t1=0.0, t2=0.0):
    """How the original's biggest shape grows, shrinks or moves between two moments, against
    ours, or '' when ours changes the same way. MEASURED 2026-11-29 (b15-l): told the logo was
    "1.2x as wide" at 0.38 s and "0.8x as wide" at 2.25 s, the teacher made the logo art
    bigger (1.6x at 0.38 s), then smaller again. Both moments were right; the tween was not:
    the original's logo shrinks to 0.72x over those 1.9 s and ours to 0.45x. One size cannot
    fix two frames; the start and end of the move can."""
    W, H = size
    a1, a2, b1, b2 = shapes(o1), shapes(o2), shapes(c1), shapes(c2)
    if not a1 or not a2 or not b1 or not b2:
        return ''
    s1 = a1[0]
    s2 = _match(s1, a2[:3])
    if s2 is None:
        return ''
    # Ours at each moment: the same thing as the original's there, by overlap only. Following
    # ours by its own overlap instead read b14-l's 2.5-3.9 s as "yours shrinks to 0.40x and
    # moves 594 px right": ours had dropped the logo, and its merged logo+word box held the
    # lens. A shape that jumps clear of the original's is left to the per-moment notes.
    m1, m2 = _match(s1, b1[:3]), _match(s2, b2[:3])
    if m1 is None or m2 is None:
        return ''

    def wh(s):
        return s['x1'] - s['x0'], s['y1'] - s['y0']

    def ratio(p, q):
        (pw, ph), (qw, qh) = wh(p), wh(q)
        return qw / max(1e-6, pw), qh / max(1e-6, ph)

    (ow, oh), (cw, ch) = ratio(s1, s2), ratio(m1, m2)
    # The size ours would have at t2 had it changed as the original does, against what it has
    # (in compare pixels: one is 12 px of a 1080p film, and the blur fringe is one more).
    off_w = abs(wh(m1)[0] * ow - wh(m2)[0]) * 160
    off_h = abs(wh(m1)[1] * oh - wh(m2)[1]) * 90
    size_off = (not 0.85 <= cw / ow <= 1.18 and off_w > 2.5) or (not 0.85 <= ch / oh <= 1.18 and off_h > 2.5)

    def scale(rw, rh):
        if abs(rw - rh) <= 0.1:
            r = (rw + rh) / 2
            return 'keeps its size' if 0.93 <= r <= 1.07 else f"{'grows' if r > 1 else 'shrinks'} to {r:.2f}x"
        return f'goes to {rw:.2f}x as wide and {rh:.2f}x as tall'

    def move(p, q):
        dx = (_centre(q)[0] - _centre(p)[0]) * W
        dy = (_centre(q)[1] - _centre(p)[1]) * H
        parts = [f"{abs(dx):.0f} px {'right' if dx > 0 else 'left'}" if abs(dx) > 0.03 * W else '',
                 f"{abs(dy):.0f} px {'down' if dy > 0 else 'up'}" if abs(dy) > 0.03 * H else '']
        return ', '.join(x for x in parts if x) or 'stays put', dx, dy

    o_move, odx, ody = move(s1, s2)
    c_move, cdx, cdy = move(m1, m2)
    move_off = abs(cdx - odx) > 0.03 * W or abs(cdy - ody) > 0.03 * H
    if not size_off and not move_off:
        return ''
    said_o = [scale(ow, oh) if size_off else '', f'moves {o_move}' if move_off and o_move != 'stays put' else (
        'stays put' if move_off else '')]
    said_c = [scale(cw, ch) if size_off else '', f'moves {c_move}' if move_off and c_move != 'stays put' else (
        'stays put' if move_off else '')]
    # Too big at one end and too small at the other (b15-l's logo, 1.2x then 0.8x): no one
    # size fixes both, and resizing the art is what the teacher tried.
    r1, r2 = wh(m1)[0] / max(1e-6, wh(s1)[0]), wh(m2)[0] / max(1e-6, wh(s2)[0])
    flips = size_off and ((r1 > 1.18 and r2 < 0.85) or (r1 < 0.85 and r2 > 1.18))
    return (f"from {t1:.2f} to {t2:.2f} s the original's {_box(s1, size)} "
            f"{' and '.join(x for x in said_o if x)} (to {_box(s2, size)}); "
            f"yours {' and '.join(x for x in said_c if x)} ({_box(m1, size)} to {_box(m2, size)})"
            + (f". Yours is {r1:.1f}x as wide at the start and {r2:.1f}x at the end, so no one size "
               "fixes both: set its size where the move starts and where it ends" if flips else ''))


def local_defects(orig, ours, threshold=40.0, min_s=0.5):
    """Where ours shows something the original does not, or misses something it shows.
    MEASURED 2026-11-27 (l8 vs the 45 s film): the render gate (64x36, whole frame) passed
    a film whose opener drew the wrong logo and dropped "Inspector" for 1.1 s. Here: 160x90
    grey at 8 fps, each of our frames against the nearest original frame within 0.375 s,
    the WORST 10x10 block of the difference, and a defect is 0.5 s or more above 40.
    It found l8's opener, the missing word, the misplaced font list and the robot icon."""
    import numpy as np

    def frames(p):
        r = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-vf', 'scale=160:90,format=gray,fps=8,boxblur=1:1',
                            '-f', 'rawvideo', '-'], capture_output=True, check=True)
        return np.frombuffer(r.stdout, np.uint8).reshape(-1, 90, 160).astype(np.float32)

    o, c = frames(orig), frames(ours)
    size = frame_size(orig)
    n, w = min(len(o), len(c)), 3
    worst, where, cover, shade, local, twin = [], [], [], [], [], []
    for i in range(n):
        best = None
        for j in range(max(0, i - w), min(n, i + w + 1)):
            signed = (c[i] - o[j]).reshape(9, 10, 16, 10).mean(axis=(1, 3))
            blocks = np.abs(c[i] - o[j]).reshape(9, 10, 16, 10).mean(axis=(1, 3))
            if best is None or blocks.max() < best[0]:
                k = int(blocks.argmax())
                best = (float(blocks.max()), k, float((blocks > 10).mean()),
                        float(c[i].mean() - o[j].mean()), float(signed.flat[k]), j)
        worst.append(best[0])
        where.append(best[1])
        cover.append(best[2])
        shade.append(best[3])
        local.append(best[4])
        twin.append(best[5])
    worst = np.array(worst)

    def region(block):
        # Which ninth of the frame the worst block is in (9 rows x 16 columns of blocks).
        row, col = divmod(block, 16)
        v = ('top', 'middle', 'bottom')[min(2, row // 3)]
        h = ('left', 'centre', 'right')[min(2, col * 3 // 16)]
        return 'the centre' if (v, h) == ('middle', 'centre') else f'the {v} {h}'

    spans, start = [], None
    for i, v in enumerate(worst):
        if v > threshold and start is None:
            start = i
        if (v <= threshold or i == n - 1) and start is not None:
            if (i - start) / 8 >= min_s:
                # A long stretch says little (b5-l: "0.50-11.00 s"): pieces of 2 s at most,
                # each with its own peak and where in the frame it is.
                for a in range(start, i, 16):
                    b = min(i, a + 16)
                    if (b - a) / 8 < 0.25 and spans:
                        spans[-1]['to_s'] = round(b / 8, 2)
                        continue
                    k = a + int(np.argmax(worst[a:b]))
                    # Most of the frame off at once is the background, not a thing on it (b5-l's
                    # opener: a darker, smoother halftone flagged every 2 s from 0.5 to 11 s
                    # as "worst at the centre", and the teacher kept fixing the foreground).
                    # MEASURED there: the whole frame 13 levels darker than the original (35 vs 48
                    # of 255 at 1.5 s), where a passing film is within 1-2.
                    wide = float(np.mean(cover[a:b])) > 0.5
                    tone = float(np.mean(shade[a:b]))
                    whole = ('darker overall' if tone < 0 else 'brighter overall') if abs(tone) > 4 else ''
                    # What is drawn, ours against the original's (b10-l to b14-l: the opener's
                    # logo, too big and too early, called "the background?" five runs in a row).
                    # At the peak and, for a long piece, at its end (the original's logo
                    # shrinks to the left over 1-2 s; one moment does not show that).
                    drawn = [shape_gap(o[twin[k]], c[k], size, k / 8)]
                    if b - 1 - k >= 4:
                        drawn.append(shape_gap(o[twin[b - 1]], c[b - 1], size, (b - 1) / 8))
                    drawn = [x for x in drawn if x]
                    # How the drawn thing changes over the piece, ours against the original's
                    # (b15-l: two right sizes at two moments, read as one size, were fixed by
                    # resizing the art back and forth).
                    t1 = a if k - a >= 4 else k
                    t2 = b - 1 if b - 1 - k >= 4 else k
                    change = shape_change(o[twin[t1]], c[t1], o[twin[t2]], c[t2], size, t1 / 8, t2 / 8) \
                        if t2 > t1 else ''
                    place =('a drawn shape, not the background' if drawn else 'most of the frame (the background?)') \
                        if wide else region(where[k])
                    # Which way the worst block is off. MEASURED 2026-11-28 (b10-l): the word
                    # "Inspector" was a dim grey where the original's is cream for 3-11 s; told
                    # only "worst at the centre" for two hours, the teacher moved things.
                    there = float(np.mean(local[a:b]))
                    lit = ('darker there' if there < 0 else 'brighter there') if abs(there) > 8 and not wide else ''
                    note = '; '.join(x for x in (f'yours is {whole} ({abs(tone):.0f} levels)' if whole else '',
                                                  f'yours is {lit} ({abs(there):.0f} levels)' if lit else '') if x)
                    spans.append({'from_s': round(a / 8, 2), 'to_s': round(b / 8, 2), 'peak': round(float(worst[k])),
                                  'where': place + (f'; {note}' if note else '')})
                    if drawn:
                        spans[-1]['shapes'] = drawn
                    if change:
                        spans[-1]['change'] = change
            start = None
    return {'median_block_diff': round(float(np.median(worst)), 1), 'spans': spans}


def structure_defects(orig, ours, min_s=0.5, strong=20, ratio=0.3):
    """Where a drawn line or text in one is missing from the other. MEASURED 2026-11-27
    (b7-l): the easing card at 29-31 s drew its axes but no curve (a green 4 px stroke, a
    grey reference and a dot in the original), and local_defects passed it: at 160x90 a
    4 px line is a third of a pixel. Here: 480x270 grey at 8 fps, edges (a step of 48
    levels or more: MEASURED there, a step of 24 counted ~200 edge pixels per cell in the
    halftone field and buried the curve; at 48 the field is 0 and the curve 24-42 per cell
    against 0 in ours), counted in a 16x9 grid of 30x30 cells; a cell is missing when the
    original's count is `strong` or more and ours is under `ratio` of it, extra the other
    way round. Each of our frames is matched to the original frame within 0.375 s that
    misses least."""
    import numpy as np

    W, H, C = 480, 270, 30

    def edges(p):
        r = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-vf', f'scale={W}:{H},format=gray,fps=8',
                            '-f', 'rawvideo', '-'], capture_output=True, check=True)
        f = np.frombuffer(r.stdout, np.uint8).reshape(-1, H, W).astype(np.int16)
        e = np.zeros(f.shape, bool)
        e[:, :, 1:] |= np.abs(np.diff(f, axis=2)) >= 48
        e[:, 1:, :] |= np.abs(np.diff(f, axis=1)) >= 48
        return e.reshape(-1, H // C, C, W // C, C).sum(axis=(2, 4)).astype(np.float32)

    o, c = edges(orig), edges(ours)
    n, w = min(len(o), len(c)), 3

    def miss(a, b):
        # cells where `a` has a strong structure and `b` under `ratio` of it
        return (a >= strong) & (b < ratio * a)

    bad = []
    for i in range(n):
        best = None
        for j in range(max(0, i - w), min(n, i + w + 1)):
            m, x = miss(o[j], c[i]), miss(c[i], o[j])
            k = int(m.sum() + x.sum())
            if best is None or k < best[0]:
                gap = np.where(m, o[j] - c[i], 0) + np.where(x, c[i] - o[j], 0)
                best = (k, int(gap.argmax()), bool(m.sum() >= x.sum()))
        bad.append(best)

    def region(cell):
        row, col = divmod(cell, W // C)
        v = ('top', 'middle', 'bottom')[min(2, row * 3 // (H // C))]
        h = ('left', 'centre', 'right')[min(2, col * 3 // (W // C))]
        return 'the centre' if (v, h) == ('middle', 'centre') else f'the {v} {h}'

    spans, start = [], None
    for i in range(n + 1):
        on = i < n and bad[i][0] > 0
        if on and start is None:
            start = i
        if not on and start is not None:
            k = start + int(np.argmax([bad[t][0] for t in range(start, i)]))
            # A thing on the frame is a few cells: 1-2 is a pixel's shift (b4-m's title at
            # 1.8 s), more than 12 is the background's texture (b2-l's brighter halftone
            # flagged the whole film), which local_defects already reports as tone.
            if (i - start) / 8 >= min_s and 3 <= bad[k][0] <= 12:
                kind = 'a line or text the original draws is missing in yours' if bad[k][2] \
                    else 'yours draws a line or text the original does not'
                spans.append({'from_s': round(start / 8, 2), 'to_s': round(i / 8, 2), 'cells': bad[k][0],
                              'what': kind, 'where': region(bad[k][1])})
            start = None
    return spans


def motion_defects(orig, ours, bin_s=0.5):
    """Half-seconds where ours moves much more or much less than the original. For a piece
    too short for timing's 4 s windows (a 6 s logo outro, 2026-11-27: its assembly started
    0.3 s early and four times as hard, the frames still alike, so no local defect and a
    correlation of 0.46 that nothing listed). A bin differs when the gap is over 3 and over
    35% of the larger and as large as the smaller."""
    a, b = motion(orig), motion(ours)
    n = min(len(a), len(b))
    a, b = a[:n], b[:n]
    w = int(30 * bin_s)
    out = []
    for s in range(0, n, w):
        x, y = float(a[s:s + w].sum()), float(b[s:s + w].sum())
        gap = abs(x - y)
        if gap > 3 and gap > min(x, y) and gap > 0.35 * max(x, y):
            out.append({'from_s': round(s / 30, 2), 'to_s': round((s + w) / 30, 2),
                        'original': round(x, 1), 'yours': round(y, 1)})
    return out
