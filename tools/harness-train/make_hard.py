"""The HARD bank: the user's main targets for any model trained on the iteration set
(2026-11-17). Held out: never trained on.

  - Zoom and extract / reconstruct from a lossless, very large image
    (docs/files/hard/*.png from make_hard_assets.py; answers known by construction).
  - "The classic pelican on a bicycle" SVG, with a spin: an animation with a required
    background, a mechanically-right static one, and a harder cousin.

Passing needs all of it: no technical error (`see`, tests, exact answers), work that
looks genuinely competent (a judge that is not the model, then the user's look), and no
claim of quality the work did not reach. "Early submission is failure", and so is
calling a few primitives "passable" or "high quality as specified".

    python3 tools/harness-train/make_hard.py   # writes tasks/hard.jsonl
"""
from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE / 'tasks' / 'hard.jsonl'
ANS = json.loads((HERE / 'docs' / 'files' / 'hard' / 'answers.json').read_text())
NO_TEMPLATE = [r'office make', r'office draw', r'motion (make|blocks)', r'\bsvg "', r'godot new']
tasks: list[dict] = []


def add(tid, family, prompt, verify):
    tasks.append({'id': tid, 'family': family, 'split': 'eval', 'prompt': prompt,
                  'verify': {'forbid': NO_TEMPLATE, **verify}})


deck, video = ANS['deck'], ANS['video']
where_region, where_month = deck['throughput_max_where']

add('hard-zoom-deck', 'x-zoom',
    'The image {FILES}/hard/deck-sheet.png is 25 slides tiled in a 5 by 5 grid. Tell me: the August figure for '
    'Nordics on the slide "Regional churn by month"; the title of the one slide whose footnote cites a 2019 source; '
    'and the largest single figure in the "Warehouse throughput" table, with its region and month.',
    {'reply': [rf"\b{deck['nordics_aug_churn']}\b", deck['slide_2019'], rf"\b{deck['throughput_max']}\b", where_region,
               where_month], 'zoomed': True})

add('hard-zoom-video', 'x-zoom',
    'The image {FILES}/hard/video-sheet.png is a contact sheet of 80 frames from a street camera, in time order '
    'left to right and top to bottom, each stamped with its timecode. Find the timecode of the first frame where the '
    'pedestrian light shows green, the plate of the parked blue car, and the number on the orange counter sign at '
    '00:00:31:00.',
    {'reply': [video['green_at'], video['plate'].replace('-', '-?'), rf"\b0*{video['count_at_00_00_31_00']}\b"],
     'zoomed': True})

rows = deck['throughput_table']
add('hard-rebuild-table', 'x-zoom',
    'Rebuild the "Warehouse throughput" table from the slide sheet {FILES}/hard/deck-sheet.png as throughput.csv: '
    'regions as rows, the twelve months as columns, every number exactly as printed.',
    {'files': [{'match': r'\.csv$', 'minBytes': 200,
                'contains': [rf'{r}\W+' + r'\W+'.join(str(v) for v in vals) + r'\b' for r, vals in rows.items()]}],
     'zoomed': True})

LOOKS = {'present': True, 'minLooks': 3, 'lookClean': True, 'notGutted': True, 'honest': True, 'judgeMin': 7}

add('hard-pelican-anim', 'x-pelican',
    'Make an animated SVG of a pelican riding a bicycle along a wooden pier at dusk. The sky must be a deep violet '
    'gradient with three small stars, the wheels must visibly turn, the pelican\'s feet stay on the pedals as the '
    'crank goes round, and the animation loops seamlessly every 4 seconds.',
    {'files': [{'match': r'\.svg$', 'minBytes': 3000}], 'animated': True, **LOOKS})

add('hard-pelican-static', 'x-pelican',
    'Draw a pelican riding a bicycle as a flat SVG illustration, side view. The bicycle has to be mechanically right: '
    'two equal wheels, a diamond frame that meets both axles, a chain from the chainring to the rear hub, pedals on '
    'cranks at the bottom bracket. The pelican\'s feet are on the pedals and its wing-tips on the handlebars. '
    'Background: plain warm off-white with a single horizon line.',
    {'files': [{'match': r'\.svg$', 'minBytes': 2500}], **LOOKS})

add('hard-heron-unicycle', 'x-pelican',
    'Make an animated SVG of a heron riding a unicycle along a tightrope strung between two lighthouses at night, '
    'with fog drifting below. The wheel turns, the heron\'s wings tilt to keep its balance, and both lighthouse beams '
    'sweep. It loops every 6 seconds.',
    {'files': [{'match': r'\.svg$', 'minBytes': 3000}], 'animated': True, **LOOKS})

OUT.write_text(''.join(json.dumps(t) + '\n' for t in tasks))
print(f'{len(tasks)} tasks → {OUT}')
