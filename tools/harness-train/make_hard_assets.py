"""Lossless, very large source images for the zoom-and-extract targets (the user,
2026-11-17: "a super high res image that's like a video sheet or like 25 dense slides
(not blurry ensure lossless when creating these)").

Two sheets, drawn natively at full size (no resampling anywhere), saved as PNG:
  - deck-sheet.png  : 25 dense 1920x1080 slides in a 5x5 grid  -> 9600 x 5400
  - video-sheet.png : 80 frames of 960x540 in a 10x8 grid       -> 9600 x 4320
Seen whole and scaled to a model's image size (~1.5K px wide) the small print is ~3 px
tall and unreadable: the answers need a crop at full resolution.

Every answer is known by construction and written to answers.json. The check at the end
reopens each PNG and compares every tile to the tile drawn on its own, pixel for pixel.

    python3 make_hard_assets.py [--out docs/files/hard]
"""
from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont

FONT = '/System/Library/Fonts/Supplemental/Arial.ttf'
FONT_B = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
TOPICS = [
    'Regional churn by month', 'Warehouse throughput', 'Support tickets opened', 'Trial-to-paid conversions',
    'Average basket size', 'Returns by category', 'Courier late deliveries', 'App crash reports',
    'New store footfall', 'Energy use per site', 'Refund requests', 'Newsletter sign-ups',
    'Cold-chain alarms', 'Field repairs completed', 'Invoice disputes', 'Hiring pipeline',
    'Fleet fuel cost', 'Packaging waste', 'Partner referrals', 'Checkout abandonment',
    'Server incidents', 'Training hours logged', 'Supplier lead time', 'Loyalty redemptions', 'Survey response rate',
]
ROWS = ['Nordics', 'Iberia', 'Benelux', 'Alpine', 'Baltics', 'Balkans', 'British Isles', 'Central']
SOURCES = ['Ops ledger', 'Finance close', 'CRM export', 'Field reports', 'Partner feed', 'Audit sample']


def font(size, bold=False):
    return ImageFont.truetype(FONT_B if bold else FONT, size)


def slide(n: int, topic: str, rng: random.Random, footnote_year: int) -> tuple[Image.Image, dict]:
    im = Image.new('RGB', (1920, 1080), (250, 249, 246))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 1920, 8], fill=(31, 64, 104))
    d.text((80, 60), f'{n:02d}', font=font(28, True), fill=(31, 64, 104))
    d.text((150, 52), topic, font=font(44, True), fill=(20, 24, 30))
    d.text((150, 112), f'Twelve-month view by region · values in units · slide {n} of 25', font=font(20), fill=(90, 96, 104))
    # The dense table: 8 regions x 12 months, 18 px figures.
    lo, hi = rng.choice([(40, 400), (100, 990), (1200, 9800), (5, 95)])
    table = {r: [rng.randint(lo, hi) for _ in MONTHS] for r in ROWS}
    x0, y0, cw, rh = 80, 190, 98, 44
    d.text((x0, y0), 'Region', font=font(18, True), fill=(20, 24, 30))
    for j, m in enumerate(MONTHS):
        d.text((x0 + 180 + j * cw, y0), m, font=font(18, True), fill=(20, 24, 30))
    for i, r in enumerate(ROWS):
        y = y0 + (i + 1) * rh
        if i % 2 == 0:
            d.rectangle([x0 - 10, y - 8, x0 + 180 + 12 * cw, y + rh - 12], fill=(238, 236, 230))
        d.text((x0, y), r, font=font(18), fill=(20, 24, 30))
        for j, v in enumerate(table[r]):
            d.text((x0 + 180 + j * cw, y), f'{v:,}', font=font(18), fill=(36, 40, 48))
    # A small bar chart of the yearly totals, labelled in 14 px.
    totals = {r: sum(v) for r, v in table.items()}
    cx, cy, ch = 1500, 600, 300
    peak = max(totals.values())
    for i, r in enumerate(ROWS):
        h = int(ch * totals[r] / peak)
        d.rectangle([cx + i * 46, cy + ch - h, cx + i * 46 + 30, cy + ch], fill=(31, 64, 104) if i % 2 else (94, 129, 172))
        d.text((cx + i * 46, cy + ch + 8), r[:3], font=font(14), fill=(60, 64, 72))
    d.text((cx, cy - 40), 'Yearly totals', font=font(18, True), fill=(20, 24, 30))
    src = rng.choice(SOURCES)
    foot = f'Source: {src}, {footnote_year}. Figures rounded; regions as defined in the {footnote_year} plan.'
    d.text((80, 1030), foot, font=font(14), fill=(110, 114, 120))
    return im, {'n': n, 'topic': topic, 'table': table, 'source': src, 'year': footnote_year}


def frame(i: int, rng_state: dict) -> tuple[Image.Image, dict]:
    """A street at 2 frames a second: a bus crossing, a counter sign, a light that turns
    green at one frame, a parked car whose small plate is only in shot for a while."""
    im = Image.new('RGB', (960, 540), (196, 214, 228))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 360, 960, 540], fill=(92, 96, 104))
    for k in range(12):
        d.rectangle([k * 90, 448, k * 90 + 50, 456], fill=(230, 226, 210))
    d.rectangle([0, 330, 960, 360], fill=(170, 170, 166))
    # Buildings.
    for k, (w, h, c) in enumerate([(140, 220, (150, 120, 110)), (180, 260, (120, 130, 150)), (120, 190, (160, 150, 120)),
                                   (200, 240, (110, 120, 120)), (160, 210, (140, 110, 130))]):
        x = sum([140, 180, 120, 200, 160][:k]) + k * 6
        d.rectangle([x, 330 - h, x + w, 330], fill=c)
        for wy in range(330 - h + 20, 320, 34):
            for wx in range(x + 14, x + w - 20, 30):
                d.rectangle([wx, wy, wx + 14, wy + 18], fill=(230, 220, 170) if (wx + wy + i) % 7 == 0 else (70, 80, 96))
    # The counter sign above the shop: counts up by 3 each frame from 120.
    count = 120 + 3 * i
    d.rectangle([760, 150, 900, 196], fill=(20, 20, 24))
    d.text((774, 158), f'{count:05d}', font=font(26, True), fill=(255, 120, 40))
    # Pedestrian light: red until frame 37, green from frame 37.
    green = i >= 37
    d.rectangle([60, 250, 86, 330], fill=(40, 40, 40))
    d.ellipse([64, 258, 82, 276], fill=(220, 40, 40) if not green else (60, 50, 50))
    d.ellipse([64, 300, 82, 318], fill=(40, 200, 90) if green else (50, 60, 50))
    # The bus: crosses left to right, 14 px a frame.
    bx = -260 + 14 * i
    d.rectangle([bx, 380, bx + 240, 460], fill=(214, 168, 40))
    for k in range(5):
        d.rectangle([bx + 16 + k * 44, 392, bx + 50 + k * 44, 420], fill=(60, 80, 100))
    d.ellipse([bx + 30, 448, bx + 66, 484], fill=(30, 30, 30))
    d.ellipse([bx + 176, 448, bx + 212, 484], fill=(30, 30, 30))
    d.text((bx + 20, 428), 'ROUTE 58', font=font(14, True), fill=(30, 30, 30))
    # The blue car with plate text at 13 px, parked in frames 22-51.
    parked = 22 <= i <= 51
    if parked:
        d.rectangle([600, 470, 760, 520], fill=(40, 80, 170))
        d.rectangle([630, 452, 730, 474], fill=(40, 80, 170))
        d.rectangle([652, 500, 708, 516], fill=(245, 245, 240))
        d.text((655, 501), rng_state['plate'], font=font(13, True), fill=(10, 10, 10))
    # Burned-in timecode, 2 frames a second.
    tc = f'00:00:{i // 2:02d}:{(i % 2) * 12:02d}'
    d.rectangle([8, 8, 150, 30], fill=(0, 0, 0))
    d.text((14, 10), tc, font=font(16), fill=(255, 255, 255))
    return im, {'i': i, 'tc': tc, 'count': count, 'green': green, 'parked': parked, 'bus_x': bx}


def tile(parts: list[Image.Image], cols: int) -> Image.Image:
    w, h = parts[0].size
    rows = (len(parts) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * w, rows * h), (0, 0, 0))
    for k, p in enumerate(parts):
        sheet.paste(p, ((k % cols) * w, (k // cols) * h))
    return sheet


def exact(path: Path, parts: list[Image.Image], cols: int) -> None:
    sheet = Image.open(path).convert('RGB')
    w, h = parts[0].size
    for k, p in enumerate(parts):
        box = ((k % cols) * w, (k // cols) * h, (k % cols + 1) * w, (k // cols + 1) * h)
        assert ImageChops.difference(sheet.crop(box), p).getbbox() is None, f'{path.name} tile {k} differs'


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=str(Path(__file__).parent / 'docs' / 'files' / 'hard'))
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    rng = random.Random(2026_11_17)

    # Deck: one slide's footnote cites 2019, the rest 2024.
    old = rng.randrange(25)
    slides, meta = [], []
    for n, topic in enumerate(TOPICS, start=1):
        im, m = slide(n, topic, rng, 2019 if n - 1 == old else 2024)
        slides.append(im)
        meta.append(m)
    sheet = tile(slides, 5)
    sheet.save(out / 'deck-sheet.png', optimize=True)
    exact(out / 'deck-sheet.png', slides, 5)
    churn = next(m for m in meta if m['topic'] == 'Regional churn by month')
    thru = next(m for m in meta if m['topic'] == 'Warehouse throughput')
    deck = {
        'nordics_aug_churn': churn['table']['Nordics'][MONTHS.index('Aug')],
        'slide_2019': next(m['topic'] for m in meta if m['year'] == 2019),
        'throughput_max': max(max(v) for v in thru['table'].values()),
        'throughput_max_where': next((r, MONTHS[v.index(max(v))]) for r, v in thru['table'].items()
                                     if max(v) == max(max(x) for x in thru['table'].values())),
        'throughput_table': thru['table'],
    }

    # Video sheet.
    state = {'plate': f'{rng.choice("BKMRTX")}{rng.choice("ACELNP")}-{rng.randint(1000, 9999)}'}
    frames, fmeta = [], []
    for i in range(80):
        im, m = frame(i, state)
        frames.append(im)
        fmeta.append(m)
    vs = tile(frames, 10)
    vs.save(out / 'video-sheet.png', optimize=True)
    exact(out / 'video-sheet.png', frames, 10)
    video = {
        'green_at': next(m['tc'] for m in fmeta if m['green']),
        'plate': state['plate'],
        'count_at_00_00_31_00': next(m['count'] for m in fmeta if m['tc'] == '00:00:31:00'),
        'car_from': next(m['tc'] for m in fmeta if m['parked']),
        'car_to': [m['tc'] for m in fmeta if m['parked']][-1],
    }
    (out / 'answers.json').write_text(json.dumps({'deck': deck, 'video': video}, indent=1))
    for p in ('deck-sheet.png', 'video-sheet.png'):
        im = Image.open(out / p)
        print(p, im.size, im.mode, f'{(out / p).stat().st_size / 1e6:.1f} MB', 'lossless, every tile pixel-exact')
    print(json.dumps({'deck': deck, 'video': video}))


if __name__ == '__main__':
    main()
