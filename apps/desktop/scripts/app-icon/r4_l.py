"""R4 refined (L): the falloff, size by size.

- 1024-256: floor 0.45 of the pitch, linear size curve (keeps the halftone's
  size gradient through the lit band), night grey #55, easing quickly from the
  terminator to 0.34 / #30 so the far side keeps depth.
- 128 (the Dock): 4 px night marks easing to 3 px (a 6 px pitch has only 2-5 px).
- 64: the crescent as G3 drew it (3 px marks touching only where t > ~0.75), the
  night as 2 px marks with 1 px gaps.
- 32 / 16: G3's solid crescent over a planet body tone.

    python3 r4_l.py
"""
import os
import dock

HERE = os.path.dirname(os.path.abspath(__file__))
_, G3 = dock.ROUNDS['final'][0]
NIGHT = '#55555c'
DEEP = dict(night='#303035', span=0.25)


def make(up_gamma=1.0, up_floor=0.45, deep_floor=0.34, dock_floor=0.62, dock_deep=0.45,
         g64=2.0, body=('#323238', '#1a1a1e'), night=NIGHT, deep=DEEP):
    base = {**G3['base'], 'smin': up_floor, 'size_gamma': up_gamma, 'night': night,
            'night_deep': dict(smin=deep_floor, **deep)}
    by = []
    for lim, over in G3['by_size']:
        o = dict(over)
        if lim == 256:
            o.update(night=night)
        elif lim == 128:
            o.update(smin=dock_floor, night=night, night_deep=dict(smin=dock_deep, **deep))
        elif lim == 64:
            o.update(night_marks=True, min_side=2, smin=0.62, size_gamma=g64, night=night,
                     night_deep=dict(smin=0.62, **deep), cov_min=0.5)
        else:  # 16, 32: solid
            o.update(solid_body=dict(night=body[0], deep=body[1], span=deep['span']))
        by.append((lim, o))
    return dict(base=base, by_size=by)


L = [
    ('L1 linear up close; 128 4>3 px; 64 G3 crescent + 2 px night; 32/16 body', make()),
    ('L2 as L1, ease-out 0.6 up close (K3)', make(up_gamma=0.6)),
]

if __name__ == '__main__':
    g3 = ('G3 (agreed 11-28)', G3)
    cands = [(n, {s: dock.render(s, sp) for s in dock.SIZES}) for n, sp in [g3] + L]
    dock.sheet(cands, os.path.join(HERE, 'r4-L-sheet.png'))
    dock.dock_strip(cands, os.path.join(HERE, 'r4-L-dock.png'), dock.R2_TILES)
    print('done')


def export(spec, out):
    """The same files as export.py's final/, into `out` (final/ keeps G3)."""
    import shutil
    import subprocess
    import export as ex
    os.makedirs(out, exist_ok=True)
    art = {s: dock.render(s, spec) for s in dock.SIZES}
    for s in dock.SIZES:
        art[s].save(os.path.join(out, f'icon-{s}.png'))
    iconset = os.path.join(out, 'Bobble.iconset')
    if os.path.isdir(iconset):
        shutil.rmtree(iconset)
    os.makedirs(iconset)
    for fname, s in ex.ICONSET:
        art[s].save(os.path.join(iconset, fname))
    icns = os.path.join(out, 'Bobble.icns')
    r = subprocess.run(['iconutil', '-c', 'icns', iconset, '-o', icns], capture_output=True, text=True)
    print('iconutil', r.returncode, r.stderr.strip() or 'ok', os.path.getsize(icns))
