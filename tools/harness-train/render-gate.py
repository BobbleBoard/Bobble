#!/usr/bin/env python3
"""
DOES THE RECONSTRUCTION'S VIDEO SHOW WHAT THE ORIGINAL SHOWS? Frame by frame.

A one-turn reconstruction (RECON_ONE_TURN) ends when the teacher thinks it is done, and a
strong teacher is not always right: the 24 s push showcase (2026-11-26) was presented
with a black flash at 12 s and its third transition running backwards. Nothing in the
trace says so. Only the picture does.

  render-gate.py <candidate.mp4> <original index.html | original.mp4> [--json]

Renders the original (HyperFrames, through hf.sh) when given its page, then samples the
candidate at 4 fps and the original at 12 fps, both 64x36 RGB. For each candidate
sample it takes the CLOSEST original frame within +/-0.35 s (timing a few frames off is
not a different piece) and scores the mean absolute difference, 0-255. A span of two or
more consecutive samples above MISMATCH is a defect.

Exit 0 when the video passes, 1 when it does not, 2 on a usage or render error.
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 64, 36
CAND_FPS, ORIG_FPS = 4, 12
WINDOW_S = 0.35
MISMATCH = 18.0  # mean |diff| per channel, 0-255; a navy/coral swap scores ~80, a black flash ~40
MIN_SPAN = 2  # consecutive samples (0.5 s at 4 fps)
# Over the piece's own pixels only (a transparent original), the scale is different: two
# faces of the same card a few px apart score 15-20 (lt-clean-bar, Montserrat vs Inter),
# a missing card or a wrong colour 100+.
MISMATCH_MASKED = 40.0


def frames(video, fps):
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', video, '-vf', f'fps={fps},scale={W}:{H}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
        check=True,
        capture_output=True,
    ).stdout
    n = W * H * 3
    return [raw[i : i + n] for i in range(0, len(raw) - n + 1, n)]


def diff(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / len(a)


TRANSPARENT = __import__('re').compile(r'(?:html|body)[^{]*\{[^}]*background(?:-color)?\s*:\s*transparent', __import__('re').I)


def render(page, tmp, name, background=None):
    """The original page to an mp4; with `background`, on that colour (a transparent page)."""
    src = os.path.abspath(page)
    if background is not None:
        text = open(src, encoding='utf-8').read()
        text = text.replace('</head>', f'<style>html,body{{background:{background} !important}}</style></head>', 1)
        src = os.path.join(os.path.dirname(src), f'.gate-{name}.html')
        open(src, 'w', encoding='utf-8').write(text)
    out = os.path.join(tmp, f'{name}.mp4')
    try:
        run = subprocess.run(
            [os.path.join(HERE, 'hf.sh'), 'render', '--quiet', '-c', os.path.basename(src), '-o', out],
            cwd=os.path.dirname(src),
            capture_output=True,
            text=True,
        )
    finally:
        if background is not None:
            os.remove(src)
    if run.returncode != 0 or not os.path.exists(out):
        sys.exit(f'render of the original failed: {run.stderr[-400:]}')
    return out


def original_video(src, tmp):
    """(video, mask video or None). A TRANSPARENT original (a lower third, an overlay) renders
    on white in an mp4, while its frames show it on dark and the teacher picks its own
    backdrop: it is rendered on black and on white, and only pixels that come out the same
    on both (the piece itself) are compared. The limit: where the original shows nothing,
    nothing is compared, so a card left on screen after the original's has gone passes."""
    if src.endswith('.mp4'):
        return src, None
    if TRANSPARENT.search(open(src, encoding='utf-8').read()):
        return render(src, tmp, 'on-black', '#000'), render(src, tmp, 'on-white', '#fff')
    return render(src, tmp, 'original'), None


def opaque(on_black, on_white):
    """Per pixel: True where the piece covers it (the same on black and on white)."""
    return [all(abs(on_black[k + c] - on_white[k + c]) < 40 for c in range(3)) for k in range(0, len(on_black), 3)]


def masked_diff(a, b, mask):
    idx = [k for k, m in enumerate(mask) if m]
    if not idx:
        return 0.0
    return sum(abs(a[3 * k + c] - b[3 * k + c]) for k in idx for c in range(3)) / (3 * len(idx))


def shifted(cand, orig, mask, dx, dy):
    """Mean |diff| of orig against cand moved by (dx, dy) cells, over the overlap (and the mask)."""
    total, n = 0, 0
    for y in range(max(0, -dy), min(H, H - dy)):
        for x in range(max(0, -dx), min(W, W - dx)):
            k = y * W + x
            if mask is not None and not mask[k]:
                continue
            a, b = 3 * k, 3 * ((y + dy) * W + (x + dx))
            total += abs(orig[a] - cand[b]) + abs(orig[a + 1] - cand[b + 1]) + abs(orig[a + 2] - cand[b + 2])
            n += 3
    return total / n if n else 0.0


def gate(candidate, original, mask_video=None):
    cand = frames(candidate, CAND_FPS)
    orig = frames(original, ORIG_FPS)
    masks = None
    if mask_video is not None:
        white = frames(mask_video, ORIG_FPS)
        masks = [opaque(b, w) for b, w in zip(orig, white)]
    score = (lambda f, j: diff(f, orig[j])) if masks is None else (lambda f, j: masked_diff(f, orig[j], masks[j]))
    scores = []
    for i, f in enumerate(cand):
        t = i / CAND_FPS
        lo = max(0, int((t - WINDOW_S) * ORIG_FPS))
        hi = min(len(orig), int((t + WINDOW_S) * ORIG_FPS) + 1)
        if lo >= hi:
            scores.append((round(t, 2), 255.0))
            continue
        j = min(range(lo, hi), key=lambda k: score(f, k))
        # Placed a little differently is not a different piece: the closest frame may sit
        # up to one cell (30 px at 1920) off in any direction.
        best = min(shifted(f, orig[j], None if masks is None else masks[j], dx, dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1))
        scores.append((round(t, 2), round(best, 1)))
    spans, run = [], []
    for t, s in scores:
        if s > (MISMATCH if masks is None else MISMATCH_MASKED):
            run.append((t, s))
            continue
        if len(run) >= MIN_SPAN:
            spans.append(run)
        run = []
    if len(run) >= MIN_SPAN:
        spans.append(run)
    length = {'candidate_s': round(len(cand) / CAND_FPS, 2), 'original_s': round(len(orig) / ORIG_FPS, 2)}
    short = abs(length['candidate_s'] - length['original_s']) > 0.5
    return {
        'pass': not spans and not short,
        'worst': max(scores, key=lambda x: x[1]) if scores else None,
        'mean': round(sum(s for _, s in scores) / max(1, len(scores)), 1),
        'spans': [{'from': r[0][0], 'to': r[-1][0], 'peak': max(s for _, s in r)} for r in spans],
        **length,
        'length_mismatch': short,
    }


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 2:
        sys.exit(__doc__)
    with tempfile.TemporaryDirectory() as tmp:
        video, mask = original_video(args[1], tmp)
        result = gate(args[0], video, mask)
    if '--json' in sys.argv:
        print(json.dumps(result))
    else:
        verdict = 'PASS' if result['pass'] else 'FAIL'
        print(f"{verdict}  mean {result['mean']}  worst {result['worst']}  length {result['candidate_s']}s vs {result['original_s']}s")
        for s in result['spans']:
            print(f"  differs {s['from']}-{s['to']} s (peak {s['peak']})")
    sys.exit(0 if result['pass'] else 1)
