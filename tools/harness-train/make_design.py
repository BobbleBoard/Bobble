"""The DESIGN bank: long, open-ended making, judged by measurement — for the max-effort loop.

Each task is something a person would ask to have MADE: a page, a small working tool, a
drawing, an animation, a motion title card. Nothing here can be done well in one shot,
and nothing has a template (tools/harness-train/MAX-EFFORT.md). A run passes when the
file exists and is presented, the model looked at its own work more than once, the last
`look` of the finished file finds no problems, and no template command was used. The
gym's own final look (boxgym/run.mjs) supplies that last measurement.

    python3 tools/harness-train/make_design.py   # writes tasks/design.jsonl
"""
from __future__ import annotations

import json
from pathlib import Path

OUT = Path(__file__).parent / 'tasks' / 'design.jsonl'
tasks: list[dict] = []
NO_TEMPLATE = [r'office make', r'office draw', r'motion (make|blocks)', r'\bsvg "', r'godot new']


def add(tid, family, prompt, ext, *, click=None, min_bytes=1500, contains=None):
    verify = {
        'files': [{'match': rf'\.{ext}$', 'minBytes': min_bytes, **({'contains': contains} if contains else {})}],
        'present': True,
        'forbid': NO_TEMPLATE,
        'minLooks': 2,
        'lookClean': True,
    }
    if click:
        verify['clicks'] = 1
    tasks.append({'id': tid, 'family': family, 'split': 'train', 'prompt': prompt, 'verify': verify})


# Pages: whole, real, for invented people and businesses.
pages = [
    ('Make a landing page for Tidewell, a smart water-leak sensor for homes. It should explain how it works and have a pre-order button.', 'Tidewell'),
    ('Build a one-page site for Marrow & Vine, a small neighbourhood wine bar: hours, a short menu, how to find it.', 'Marrow'),
    ('Make a portfolio page for a freelance illustrator called Ines Okafor, with a few project cards and a contact section.', 'Ines'),
    ('Create an event page for the Esterby Night Market on 14 March: what is on, a schedule, and where it is.', 'Esterby'),
    ('Make a pricing page for a note-taking app called Quill with three plans and a feature comparison.', 'Quill'),
    ('Build a page for a dog-walking service called Lead On: services, prices, a booking button.', 'Lead On'),
    ('Make a product page for the Corvo Trail 2 e-bike with specs, a gallery area and an add-to-cart button.', 'Corvo'),
    ('Create a simple documentation home page for an open-source CLI tool called pebble that renames photos by date.', 'pebble'),
    ('Make a page announcing a community repair café: what it is, upcoming dates, how to volunteer.', 'repair'),
    ('Build a menu page for a ramen shop called Nori Bowl, grouped into broths, sides and drinks, with prices.', 'Nori'),
    ('Make a personal homepage for a data scientist named Lena Park with a short bio, three projects and links.', 'Lena'),
    ('Create a page for a 5K charity run in Hollowpoint: route, registration, and a countdown to race day.', 'Hollowpoint'),
    ('Make a landing page for a meditation app called Stillwater, calm and spacious, with a download button.', 'Stillwater'),
    ('Build a page for a bakery called Crumb with today\'s specials, opening hours and an order button.', 'Crumb'),
]
for i, (p, word) in enumerate(pages):
    add(f'page-{i}', 'x-page', p, 'html', contains=[word], min_bytes=2500, click=True)

# Small working tools: they must WORK, so they get test-driven.
tools = [
    'Make a tip calculator as a web page: bill amount, tip percentage, number of people, and the result per person.',
    'Build a unit converter page for cooking: cups, millilitres, grams of flour and sugar, both directions.',
    'Make a to-do list page where I can add items, tick them off and clear finished ones.',
    'Create a pomodoro timer page with start, pause and reset, and a 25/5 minute cycle.',
    'Make a page that shows a countdown to a date I pick.',
    'Build a small quiz page with five questions about the solar system and a score at the end.',
    'Make a colour palette picker page: pick a base colour and it shows lighter and darker shades with their hex codes.',
    'Create a BMI calculator page in metric units with a short explanation of the result.',
    'Make a page for splitting a shared bill between friends who each ordered different things.',
    'Build a password strength checker page that explains what would make the password stronger.',
]
for i, p in enumerate(tools):
    add(f'tool-{i}', 'x-tool', p, 'html', min_bytes=1500, click=True)

# Drawings: illustrations, not icons from a set.
drawings = [
    'Draw a sunset over rolling hills as an SVG.',
    'Draw a small red rocket taking off, as an SVG illustration.',
    'Make an SVG of a cat sitting on a windowsill.',
    'Draw a lighthouse on a rocky shore at night as an SVG.',
    'Draw a cup of coffee with steam as a flat SVG illustration.',
    'Make an SVG of a potted plant with big leaves.',
    'Draw a city skyline at dusk as an SVG.',
    'Draw a hot air balloon over clouds as an SVG.',
    'Make a bicycle as a clean flat SVG drawing.',
    'Draw a mountain lake with a canoe, as an SVG.',
    'Make an SVG badge for a hiking club called Ridgeline.',
    'Draw a cosy cabin in the snow as an SVG illustration.',
]
for i, p in enumerate(drawings):
    add(f'draw-{i}', 'x-drawing', p, 'svg', min_bytes=800)

# Animations: SVG or CSS, judged by what moves.
anims = [
    'Make an animated loading spinner as an SVG.',
    'Make an SVG of a ball bouncing, squashing a little when it lands.',
    'Create an animated heart that beats, as an SVG.',
    'Make a "typing…" indicator with three dots that pulse one after another, as an SVG.',
    'Animate a sun rising over a horizon in SVG.',
    'Make an SVG flag that waves.',
    'Create an SVG of a planet with a moon orbiting it.',
    'Make an animated SVG wave that loops smoothly.',
    'Animate a paper plane flying across, as an SVG.',
    'Make an SVG clock whose hands move.',
]
for i, p in enumerate(anims):
    add(f'anim-{i}', 'x-anim', p, 'svg', min_bytes=500)

# Motion: title cards and short sequences in HTML/CSS.
motion = [
    'Make a 6-second animated title card for a podcast called "Slow Signal", as an HTML page.',
    'Create an animated product reveal for a pair of headphones called Hush, as a web page, about 8 seconds.',
    'Make kinetic typography for the phrase "Small steps, every day" as an animated HTML page.',
    'Create an animated intro for a YouTube channel called Fieldnotes, as an HTML page.',
    'Make an animated "Save the date" card for a wedding on 12 June, as a web page.',
    'Create a short animated explainer of three steps — Sign up, Pick a plan, Start — as an HTML page.',
]
for i, p in enumerate(motion):
    add(f'motion-{i}', 'x-motion', p, 'html', min_bytes=1500)

OUT.write_text(''.join(json.dumps(t) + '\n' for t in tasks))
print(f'{len(tasks)} tasks → {OUT}')
