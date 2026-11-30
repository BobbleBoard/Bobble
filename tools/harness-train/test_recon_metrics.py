"""The compare's account of what is drawn (shape_gap, local_defects' `shapes`).

  python3 -m pytest tools/harness-train/test_recon_metrics.py
"""
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from recon_metrics import local_defects, shape_change, shape_gap, shapes  # noqa: E402

BG = 40.0


def frame(*boxes, h=90, w=160):
    """A 160x90 compare frame: a flat background with bright boxes (x0, y0, x1, y1 in compare px)."""
    f = np.full((h, w), BG, np.float32)
    for x0, y0, x1, y1 in boxes:
        f[y0:y1, x0:x1] = 230
    return f


def test_shapes_finds_each_box_largest_first():
    s = shapes(frame((10, 40, 70, 55), (100, 42, 140, 54)))
    assert len(s) == 2
    assert s[0]['x0'] == pytest.approx(10 / 160) and s[0]['x1'] == pytest.approx(70 / 160)
    assert s[1]['x0'] == pytest.approx(100 / 160)


def test_a_flat_or_textured_background_has_no_shape():
    rng = np.random.default_rng(0)
    halftone = BG + rng.integers(-30, 30, (90, 160)).astype(np.float32)
    assert shapes(halftone) == []


def test_matching_frames_say_nothing():
    f = frame((10, 40, 70, 55))
    assert shape_gap(f, f.copy()) == ''


def test_too_big_logo_is_named_with_its_size():
    # b14-l's opener: the logo drawn 1.8x too wide where the original's sits left of centre.
    note = shape_gap(frame((14, 36, 73, 54)), frame((0, 31, 108, 59)), (1920, 1080), 2.38)
    assert note.startswith('at 2.38 s ')
    assert "the original's x 168-876, y 432-648 is x 0-1296, y 372-708 in yours" in note
    assert '1.8x as wide' in note


def test_nothing_drawn_yet_in_the_original():
    note = shape_gap(frame(), frame((18, 31, 141, 64)))
    assert note == 'the original shows nothing drawn yet; yours draws x 216-1692, y 372-768'


def test_two_words_run_together():
    # b14-l at 21 s: the original keeps two words apart, ours draws them touching.
    note = shape_gap(frame((41, 41, 82, 49), (87, 41, 119, 52)), frame((41, 41, 119, 52)))
    assert 'run together in yours as x 492-1428' in note


def test_a_shape_only_touching_another_is_not_the_same_thing():
    # b14-l at 3.88 s: ours had dropped the logo; our lens only overlaps its box's edge.
    note = shape_gap(frame((6, 37, 65, 54)), frame((56, 40, 71, 57)))
    assert "yours draws nothing at the original's x 72-780" in note
    assert 'yours also draws x 672-852' in note


def test_one_compare_pixel_is_not_a_size_gap():
    # b5-l: a 60 px word one compare row shorter read "0.8x as tall".
    assert shape_gap(frame((74, 41, 87, 47)), frame((74, 41, 87, 46))) == ''


def test_a_tween_that_shrinks_more_than_the_original_is_named():
    # b15-l's opener: the original's logo shrinks to 0.72x from 0.38 to 2.25 s, ours to 0.45x.
    # Told only "1.2x as wide" then "0.8x as wide", the teacher resized the art back and forth.
    note = shape_change(frame((38, 33, 121, 58)), frame((28, 30, 131, 61)),
                        frame((14, 36, 74, 54)), frame((25, 38, 71, 52)), (1920, 1080), 0.38, 2.25)
    assert note.startswith("from 0.38 to 2.25 s the original's x 456-1452, y 396-696 shrinks to 0.72x "
                           "(to x 168-888, y 432-648); yours shrinks to 0.45x")
    assert note.endswith('Yours is 1.2x as wide at the start and 0.8x at the end, so no one size '
                         'fixes both: set its size where the move starts and where it ends')


def test_the_same_change_at_another_size_is_not_a_change_gap():
    # Ours 1.2x the original at both moments: the per-frame note says so; the move is right.
    note = shape_change(frame((40, 30, 120, 60)), frame((32, 24, 128, 66)),
                        frame((50, 35, 110, 55)), frame((44, 31, 116, 59)), (1920, 1080), 1.0, 3.0)
    assert note == ''


def test_a_shape_that_slides_where_the_original_stays_put():
    note = shape_change(frame((40, 40, 80, 50)), frame((40, 40, 80, 50)),
                        frame((40, 40, 80, 50)), frame((60, 40, 100, 50)), (1920, 1080), 5.0, 6.5)
    assert "the original's x 480-960, y 480-600 stays put" in note
    assert note.endswith('yours moves 240 px right (x 480-960, y 480-600 to x 720-1200, y 480-600)')


def _video(path, box, bg='0x282828'):
    # 2 s, 8 fps, dark grey, one white box (x, y, w, h at 640x360).
    x, y, w, h = box
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=c={bg}:s=640x360:d=2:r=8',
                    '-vf', f'drawbox=x={x}:y={y}:w={w}:h={h}:color=white:t=fill', '-pix_fmt', 'yuv420p', str(path)],
                    check=True)


def test_a_wide_difference_from_a_shape_is_not_called_the_background(tmp_path):
    orig, ours = tmp_path / 'orig.mp4', tmp_path / 'ours.mp4'
    # Ours: the box 2.5x as wide and 4x as tall (still under half the frame) on a background
    # 16 levels brighter, so most of the frame differs, as in b14-l's opener.
    _video(orig, (240, 160, 160, 40))
    _video(ours, (120, 100, 400, 160), bg='0x383838')
    spans = local_defects(orig, ours)['spans']
    assert spans
    assert spans[0]['where'].startswith('a drawn shape, not the background')
    # The compare's blur adds a compare pixel each side (4 px here), so 2.5x reads 2.4x and
    # 4x reads 3.5x for this 40 px box: the boxes are good to one compare pixel.
    assert "the original's x 236-404, y 156-204 is x 116-524, y 96-264 in yours (2.4x as wide, 3.5x as tall)" \
        in spans[0]['shapes'][0]
