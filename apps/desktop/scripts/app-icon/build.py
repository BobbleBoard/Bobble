"""
Build the app icon (L1, chosen 2026-11-28) into apps/desktop/build:
icon.icns (the bundle icon) and icon.png (the 1024 art; the dev Dock icon).

Each size is drawn on its own (optical sizes) — the 128 art is the one a Dock
shows, its 6 px pitch drawn on whole pixels — so this is not a vector scaled
down: dock.py renders every size, r4_l.py holds L1's settings (the night side
of the planet a lit grid rather than specks; the d55 rounds that led to it are
kept in dock.py's ROUNDS).

    python3 scripts/app-icon/build.py        # needs numpy + pillow, and iconutil
"""
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import dock  # noqa: E402
import export  # noqa: E402
import r4_l  # noqa: E402

BUILD = os.path.normpath(os.path.join(HERE, '..', '..', 'build'))


def main():
    name, spec = r4_l.L[0]
    assert name.startswith('L1'), name
    art = {s: dock.render(s, spec) for s in dock.SIZES}
    work = tempfile.mkdtemp()
    try:
        iconset = os.path.join(work, 'icon.iconset')
        os.makedirs(iconset)
        for fname, s in export.ICONSET:
            art[s].save(os.path.join(iconset, fname))
        icns = os.path.join(BUILD, 'icon.icns')
        subprocess.run(['iconutil', '-c', 'icns', iconset, '-o', icns], check=True)
    finally:
        shutil.rmtree(work)
    art[1024].save(os.path.join(BUILD, 'icon.png'))
    print('wrote', icns, 'and', os.path.join(BUILD, 'icon.png'))


if __name__ == '__main__':
    main()
