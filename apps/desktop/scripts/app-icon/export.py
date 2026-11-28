"""
Export the agreed icon: final/icon-1024.png, the per-size art, a macOS
.iconset (icon_16x16.png ... icon_512x512@2x.png), and an .icns built from it
with iconutil as a check that the set is complete.

    python3 export.py final G3 G5     the pick, then an alternate (its 1024 and 512
                                      go in final/alternate-<key>/, outside the iconset)
"""
import os
import shutil
import subprocess
import sys

import dock

HERE = os.path.dirname(os.path.abspath(__file__))
FINAL = os.path.join(HERE, 'final')

# name in the iconset -> the size of art drawn for it (the @2x reps are drawn
# at their own pixel size, so each gets that size's optical art)
ICONSET = [
    ('icon_16x16.png', 16), ('icon_16x16@2x.png', 32),
    ('icon_32x32.png', 32), ('icon_32x32@2x.png', 64),
    ('icon_128x128.png', 128), ('icon_128x128@2x.png', 256),
    ('icon_256x256.png', 256), ('icon_256x256@2x.png', 512),
    ('icon_512x512.png', 512), ('icon_512x512@2x.png', 1024),
]


def find(round_tag, key):
    for name, spec in dock.ROUNDS[round_tag]:
        if name.split()[0] == key:
            return name, spec
    raise SystemExit(f'no candidate {key} in {round_tag}')


def main():
    round_tag, key = sys.argv[1], sys.argv[2]
    name, spec = find(round_tag, key)
    os.makedirs(FINAL, exist_ok=True)
    art = {s: dock.render(s, spec) for s in dock.SIZES}
    art[1024].save(os.path.join(FINAL, 'icon-1024.png'))
    for s in (16, 32, 64, 128, 256, 512):
        art[s].save(os.path.join(FINAL, f'icon-{s}.png'))
    iconset = os.path.join(FINAL, 'Bobble.iconset')
    if os.path.isdir(iconset):
        shutil.rmtree(iconset)
    os.makedirs(iconset)
    for fname, s in ICONSET:
        art[s].save(os.path.join(iconset, fname))
    icns = os.path.join(FINAL, 'Bobble.icns')
    r = subprocess.run(['iconutil', '-c', 'icns', iconset, '-o', icns], capture_output=True, text=True)
    print('iconutil', r.returncode, r.stderr.strip() or 'ok', os.path.getsize(icns) if os.path.exists(icns) else '')
    print('exported', name)
    for alt in sys.argv[3:]:
        aname, aspec = find(round_tag, alt)
        adir = os.path.join(FINAL, f'alternate-{alt}')
        os.makedirs(adir, exist_ok=True)
        for s in (1024, 512):
            dock.render(s, aspec).save(os.path.join(adir, f'icon-{s}.png'))
        print('alternate', aname)


if __name__ == '__main__':
    main()
