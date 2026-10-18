"""Comparison sheets for the neutral-palette candidates.

Reads shots/ (tests/e2e/palette-look.mjs) and palettes.json, writes sheets/:
  <scene>-<mode>.png  the four candidates side by side, 2x2, at half size;
  closeup-<mode>.png  one full-size crop per candidate (sidebar edge, a file
                      card, the composer) where the tint and hairlines show;
  swatches.png        each candidate's surfaces and ink beside the measured
                      references (Claude, ChatGPT).
"""
import json, os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS, OUT = os.path.join(HERE, 'shots'), os.path.join(HERE, 'sheets')
os.makedirs(OUT, exist_ok=True)
PALETTES = json.load(open(os.path.join(HERE, 'palettes.json')))
IDS = [p['id'] for p in PALETTES]
NAME = {p['id']: p['name'] for p in PALETTES}
IDEA = {p['id']: p.get('short') or '' for p in PALETTES}

def font(size, bold=False):
    return ImageFont.truetype('/System/Library/Fonts/HelveticaNeue.ttc', size, index=1 if bold else 0)

F_T, F_S, F_X = font(30, True), font(20), font(16)
PAPER, INK, MUTED = (236, 236, 236), (20, 20, 20), (95, 95, 95)

def label(d, xy, title, sub=''):
    d.text(xy, title, font=F_T, fill=INK)
    if sub:
        d.text((xy[0] + d.textlength(title, font=F_T) + 14, xy[1] + 9), sub, font=F_S, fill=MUTED)

def grid(scene, mode):
    W, H, PAD, HEAD = 720, 450, 28, 58
    sheet = Image.new('RGB', (PAD * 3 + W * 2, PAD * 3 + (H + HEAD) * 2), PAPER)
    d = ImageDraw.Draw(sheet)
    for i, pid in enumerate(IDS):
        x = PAD + (i % 2) * (W + PAD)
        y = PAD + (i // 2) * (H + HEAD + PAD)
        label(d, (x, y + 8), f'{chr(65 + i)}  {NAME[pid]}', IDEA[pid])
        im = Image.open(os.path.join(SHOTS, f'{pid}-{scene}-{mode}.png')).convert('RGB')
        sheet.paste(im.resize((W, H), Image.LANCZOS), (x, y + HEAD))
        d.rectangle((x - 1, y + HEAD - 1, x + W, y + HEAD + H), outline=(190, 190, 190))
    sheet.save(os.path.join(OUT, f'{scene}-{mode}.png'))

def closeup(mode):
    # Sidebar edge + a file card + the composer, at full size.
    box = (0, 450, 1210, 880)
    w, h = box[2] - box[0], box[3] - box[1]
    PAD, HEAD = 28, 58
    sheet = Image.new('RGB', (PAD * 3 + w * 2, PAD * 3 + (h + HEAD) * 2), PAPER)
    d = ImageDraw.Draw(sheet)
    for i, pid in enumerate(IDS):
        x = PAD + (i % 2) * (w + PAD)
        y = PAD + (i // 2) * (h + HEAD + PAD)
        label(d, (x, y + 8), f'{chr(65 + i)}  {NAME[pid]}', IDEA[pid])
        im = Image.open(os.path.join(SHOTS, f'{pid}-chat-{mode}.png')).convert('RGB')
        sheet.paste(im.crop(box), (x, y + HEAD))
    sheet.save(os.path.join(OUT, f'closeup-{mode}.png'))

def hexrgb(h):
    h = h.lstrip('#')[:6]
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

REFS = [
    ('Claude', 'measured', {
        'light': ['#ffffff', '#f9f9f7', '#f3f3f0', '#f0efec', '#e7e6e1', '#131313', '#383835', '#7b7974'],
        'dark': ['#20201f', '#151515', '#111111', '#0d0d0d', '#0d0d0d', '#f9f9f7', '#c3c2b7', '#97958d']}),
    ('ChatGPT', 'measured', {
        'light': ['#fcfcfc', '#fcfcfc', '#f3f3f3', '#f3f3f3', '#ececec', '#0d0d0d', '#5d5d5d', '#8f8f8f'],
        'dark': ['#000000', '#212121', '#2f2f2f', '#000000', '#0d0d0d', '#ffffff', '#cdcdcd', '#9b9b9b']}),
]
COLS = ['raised', 'base', 'inset', 'sidebar', '', 'ink', 'secondary', 'muted']

def swatches():
    rows = []
    for p in PALETTES:
        r = {}
        for m in ('light', 'dark'):
            c = p['css'].get(m)
            if c is None or len(c) == 0:
                c = BOBBLE_TODAY[m]
            r[m] = [c['--pd-bg-raised'], c['--pd-bg-base'], c['--pd-bg-inset'], c['--pd-bg-sidebar'][:7], None,
                    c['--pd-text-primary'], c['--pd-text-secondary'], c['--pd-text-muted']]
        rows.append((NAME[p['id']], IDEA[p['id']], r))
    rows += [(n, s, {m: v[:4] + [None] + v[5:] for m, v in r.items()}) for n, s, r in REFS]
    SW, GAP, LW, PAD = 64, 6, 300, 28
    width = PAD * 2 + LW + 2 * (8 * (SW + GAP)) + 40
    height = PAD * 2 + 60 + len(rows) * (SW + 34)
    sheet = Image.new('RGB', (width, height), PAPER)
    d = ImageDraw.Draw(sheet)
    for j, m in enumerate(('light', 'dark')):
        x0 = PAD + LW + j * (8 * (SW + GAP) + 40)
        d.text((x0, PAD), m, font=F_T, fill=INK)
        for k, col in enumerate(COLS):
            d.text((x0 + k * (SW + GAP), PAD + 38), col, font=F_X, fill=MUTED)
    for i, (n, sub, r) in enumerate(rows):
        y = PAD + 64 + i * (SW + 34)
        d.text((PAD, y + 8), n, font=F_T, fill=INK)
        d.text((PAD, y + 44), sub[:30], font=F_X, fill=MUTED)
        for j, m in enumerate(('light', 'dark')):
            x0 = PAD + LW + j * (8 * (SW + GAP) + 40)
            for k, hx in enumerate(r[m]):
                if hx is None:
                    continue
                x = x0 + k * (SW + GAP)
                d.rectangle((x, y, x + SW, y + SW), fill=hexrgb(hx), outline=(170, 170, 170))
                d.text((x + 2, y + SW + 4), hx.lstrip('#')[:6], font=F_X, fill=MUTED)
    sheet.save(os.path.join(OUT, 'swatches.png'))

# Today's values, from packages/themes/src/generated/themes.css (the sidebar as
# composited over the base, as measured in the shots).
BOBBLE_TODAY = {
    'light': {'--pd-bg-raised': '#ffffff', '--pd-bg-base': '#f5f5f7', '--pd-bg-inset': '#ececee',
              '--pd-bg-sidebar': '#f3f3f7', '--pd-text-primary': '#1d1d1f', '--pd-text-secondary': '#55555a',
              '--pd-text-muted': '#69696e'},
    'dark': {'--pd-bg-raised': '#1e1e21', '--pd-bg-base': '#151517', '--pd-bg-inset': '#121214',
             '--pd-bg-sidebar': '#19191b', '--pd-text-primary': '#f5f5f7', '--pd-text-secondary': '#c0c0c6',
             '--pd-text-muted': '#9a9aa1'},
}

if __name__ == '__main__':
    for scene in ('chat', 'models', 'settings', 'menu'):
        for mode in ('light', 'dark'):
            grid(scene, mode)
    for mode in ('light', 'dark'):
        closeup(mode)
    swatches()
    print(sorted(os.listdir(OUT)))
