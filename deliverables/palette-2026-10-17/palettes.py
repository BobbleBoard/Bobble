"""Neutral-palette candidates for Bobble (2026-10-17).

The user: "our background shades of black/various greys and white feel not so
great … both oai/anthropic have their own unique styles that are recognizable
clean, not generic feeling (especially anthropic) and are polished."

Measured references (claude.ai v2 tokens, chatgpt.com computed colours):
  Claude  light: #ffffff / #f9f9f7 / #f3f3f0 / #f0efec / #e7e6e1, ink #131313 / #383835 / #7b7974
          dark:  #20201f / #151515 / #111111 / #0d0d0d, ink #f9f9f7 / #c3c2b7 / #97958d; accent clay #d97757
          -> a faint olive-warm tint (hue 45-60, 10-14% sat) in the lights and in the text; darks near neutral.
  ChatGPT light: oklch(0.991 0) everywhere (#fcfcfc), ink oklch(0.159 0); dark: #000 page, composer oklch(0.248 0)
          -> zero chroma, one flat surface, separation by hairline and shadow.
Bobble today: Apple's cool system greys (#f5f5f7, frosted #f2f2f7 sidebar, #1d1d1f; dark #151517/#1e1e21).

Each candidate is a few hand-set surfaces and an ink ladder; every alpha token
(hover, borders, tracks, shadows) is derived from its own ink so the greys
share one temperature. Prints WCAG contrast for every text rung and the teal.
Writes palettes.json for tests/e2e/palette-look.mjs.
"""
import json, os

def hex2rgb(h):
    h = h.lstrip('#')[:6]
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def lum(h):
    def ch(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = hex2rgb(h)
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)

def contrast(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)

def a(h, alpha):
    return f"{h[:7]}{round(alpha * 255):02x}"

def rgba(h, alpha):
    r, g, b = hex2rgb(h)
    return f"rgba({r}, {g}, {b}, {alpha})"

TEAL = {'light': '#007d7d', 'dark': '#00a6a6'}

def derive(mode, s):
    ink, shade = s['ink'], s.get('shade', '#000000')
    light = mode == 'light'
    k = 1 if light else 1  # alpha scales below are per mode
    t = {
        '--pd-bg-base': s['base'],
        '--pd-bg-raised': s['raised'],
        '--pd-bg-overlay': a(s['overlay'], 0.95),
        '--pd-bg-inset': s['inset'],
        '--pd-bg-sidebar': s['sidebar'],
        '--pd-sidebar-translucency': '1',
        '--pd-bg-hover': a(ink, 0.045 if light else 0.06),
        '--pd-bg-active': a(ink, 0.085 if light else 0.1),
        '--pd-bg-selected': a(ink, 0.075 if light else 0.09),
        '--pd-bg-track': a(ink, 0.08 if light else 0.14),
        '--pd-text-primary': ink,
        '--pd-text-icon': ink,
        '--pd-text-secondary': s['secondary'],
        '--pd-text-muted': s['muted'],
        '--pd-text-placeholder': s['placeholder'],
        '--pd-text-ghost': a(ink, 0.3),
        '--pd-text-inverse': s['raised'] if light else s['base'],
        '--pd-border-subtle': a(ink, 0.065 if light else 0.08),
        '--pd-border-default': a(ink, 0.11 if light else 0.12),
        '--pd-border-strong': a(ink, 0.22 if light else 0.24),
        '--pd-sidebar-border': a(ink, 0.06 if light else 0.07),
        '--pd-code-block-bg': s['raised'],
        '--pd-code-block-border': a(ink, 0.14),
        '--pd-scrollbar-thumb': a(ink, 0.15 if light else 0.13),
        '--pd-scrollbar-thumb-hover': a(ink, 0.25 if light else 0.22),
        '--pd-shimmer-base': a(ink, 0.55),
        '--pd-shimmer-highlight': a(ink, 0.85),
        '--pd-tooltip-bg': s['tooltip'],
        '--pd-bubble-bg': a(ink, 0.075 if light else 0.11),
        '--pd-code-inline-bg': a(ink, 0.075 if light else 0.12),
        '--pd-code-inline-fg': ink,
        '--pd-shadow-hairline': f"0 0 0 0.5px {rgba(shade, 0.14 if light else 0.5)}",
        # Link text a step deeper than the button teal, so it clears 4.5:1 on a tinted page.
        '--pd-text-link': '#006a6a' if light else '#5ddcdb',
    }
    if light:
        t.update({
            '--pd-shadow-sm': f"0 0.5px 1px {rgba(shade, 0.12)}, 0 1px 3px {rgba(shade, 0.07)}",
            '--pd-shadow-md': f"0 1px 2px {rgba(shade, 0.07)}, 0 3px 8px -2px {rgba(shade, 0.09)}, 0 12px 24px -10px {rgba(shade, 0.12)}",
            '--pd-shadow-lg': f"0 1px 2px {rgba(shade, 0.06)}, 0 6px 14px -4px {rgba(shade, 0.1)}, 0 22px 44px -14px {rgba(shade, 0.18)}",
            '--pd-shadow-popover': f"0 1px 2px {rgba(shade, 0.06)}, 0 10px 24px -8px {rgba(shade, 0.14)}, 0 30px 60px -18px {rgba(shade, 0.24)}",
            '--pd-shadow-edge': f"0 0 10px {rgba(shade, 0.07)}",
        })
    return t

CANDIDATES = [
    {
        'id': 'today', 'name': 'Today', 'short': 'Apple cool greys (current)', 'idea': "Apple's cool system greys, a frosted sidebar.",
        'light': None, 'dark': None,
    },
    {
        'id': 'linen', 'name': 'Linen', 'short': 'warm paper, soft charcoal dark',
        'idea': 'Warm paper with teal ink: a sand-warm ground (warmer and rosier than Claude\'s olive) against the cool teal accent, so the two pull apart instead of matching.',
        'light': dict(base='#f5f2ec', raised='#fdfcfa', overlay='#fdfcfa', inset='#ebe7df', sidebar='#eeeae3',
                      ink='#1f1c18', secondary='#57524a', muted='#6c665d', placeholder='#a29c92', tooltip='#2a2723', shade='#2b2117'),
        # Dark is a soft warm charcoal, a step lighter than the others (Claude's
        # register), so the four darks differ in depth as well as tint.
        'dark': dict(base='#201f1d', raised='#2a2926', overlay='#33312e', inset='#181715', sidebar='#1b1a18',
                     ink='#f3f0ea', secondary='#c9c3b8', muted='#a39d92', placeholder='#7d786f', tooltip='#3a3834', shade='#000000'),
    },
    {
        'id': 'tidepool', 'name': 'Tidepool', 'short': 'greys tinted by the teal, deep dark',
        'idea': 'The greys take the mark\'s own temperature: a whisper of teal in every neutral (4-6% chroma), deep teal-black ink. No other app is this colour.',
        'light': dict(base='#f1f4f3', raised='#fbfcfc', overlay='#fbfcfc', inset='#e4e9e8', sidebar='#e9eeed',
                      ink='#142120', secondary='#4a5856', muted='#5d6a67', placeholder='#97a3a0', tooltip='#1d2928', shade='#0f2422'),
        'dark': dict(base='#121716', raised='#1a2120', overlay='#222a29', inset='#0d1110', sidebar='#0e1312',
                     ink='#ecf3f1', secondary='#b7c3c0', muted='#8d9a97', placeholder='#6e7b78', tooltip='#26302f', shade='#000000'),
    },
    {
        'id': 'graphite', 'name': 'Graphite', 'short': 'true neutral, zero tint',
        'idea': 'True neutral, zero chroma, ChatGPT\'s discipline: white reading column, the sidebar one step down, near-black ink. The teal and Fraunces carry the identity.',
        'light': dict(base='#fafafa', raised='#ffffff', overlay='#ffffff', inset='#ededed', sidebar='#f3f3f3',
                      ink='#171717', secondary='#525252', muted='#6b6b6b', placeholder='#a3a3a3', tooltip='#262626', shade='#000000'),
        'dark': dict(base='#171717', raised='#212121', overlay='#292929', inset='#0f0f0f', sidebar='#111111',
                     ink='#f5f5f5', secondary='#c2c2c2', muted='#999999', placeholder='#767676', tooltip='#303030', shade='#000000'),
    },
]

out = []
print(f"{'palette':10} {'mode':5}  ink/base  sec/base  muted/base  muted/raised  muted/sidebar  teal/base  link/base  base->raised")
for c in CANDIDATES:
    entry = {'id': c['id'], 'name': c['name'], 'short': c['short'], 'idea': c['idea'], 'css': {}}
    for mode in ('light', 'dark'):
        s = c[mode]
        if s is None:
            continue
        toks = derive(mode, s)
        entry['css'][mode] = toks
        b, r, sb = s['base'], s['raised'], s['sidebar']
        print(f"{c['id']:10} {mode:5}  {contrast(s['ink'], b):8.2f}  {contrast(s['secondary'], b):8.2f}  {contrast(s['muted'], b):10.2f}  {contrast(s['muted'], r):12.2f}  {contrast(s['muted'], sb):13.2f}  {contrast(TEAL[mode], b):9.2f}  {contrast('#006a6a' if mode == 'light' else '#5ddcdb', b):9.2f}  {contrast(b, r):11.3f}")
    out.append(entry)
here = os.path.dirname(os.path.abspath(__file__))
json.dump(out, open(os.path.join(here, 'palettes.json'), 'w'), indent=1)
print('wrote palettes.json')
