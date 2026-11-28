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
    n, w = min(len(o), len(c)), 3
    worst, where, cover, shade, local = [], [], [], [], []
    for i in range(n):
        best = None
        for j in range(max(0, i - w), min(n, i + w + 1)):
            signed = (c[i] - o[j]).reshape(9, 10, 16, 10).mean(axis=(1, 3))
            blocks = np.abs(c[i] - o[j]).reshape(9, 10, 16, 10).mean(axis=(1, 3))
            if best is None or blocks.max() < best[0]:
                k = int(blocks.argmax())
                best = (float(blocks.max()), k, float((blocks > 10).mean()),
                        float(c[i].mean() - o[j].mean()), float(signed.flat[k]))
        worst.append(best[0])
        where.append(best[1])
        cover.append(best[2])
        shade.append(best[3])
        local.append(best[4])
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
                    place = 'most of the frame (the background?)' if wide else region(where[k])
                    # Which way the worst block is off. MEASURED 2026-11-28 (b10-l): the word
                    # "Inspector" was a dim grey where the original's is cream for 3-11 s; told
                    # only "worst at the centre" for two hours, the teacher moved things.
                    there = float(np.mean(local[a:b]))
                    lit = ('darker there' if there < 0 else 'brighter there') if abs(there) > 8 and not wide else ''
                    note = '; '.join(x for x in (f'yours is {whole} ({abs(tone):.0f} levels)' if whole else '',
                                                  f'yours is {lit} ({abs(there):.0f} levels)' if lit else '') if x)
                    spans.append({'from_s': round(a / 8, 2), 'to_s': round(b / 8, 2), 'peak': round(float(worst[k])),
                                  'where': place + (f'; {note}' if note else '')})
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
