#!/usr/bin/env bash
# Regenerate build/icon.png + build/icon.icns: the app icon (the planet, L1).
#
# The icon is drawn per size (the Dock shows the 128 art, drawn on whole pixels
# of its own 6 px lattice), so it is not one SVG scaled down: the generator is
# scripts/app-icon/ (dock.py draws every size, r4_l.py holds L1's settings).
# It writes a transparent canvas with the plate on Apple's 824-on-1024 grid, so
# macOS masks it the way it masks every other app icon.
#
# The previous icon (the three tiles) is build/icon-tiles.svg, and the one
# before it icon-classic.*.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 scripts/app-icon/build.py

# Fail loudly if the background came back opaque (a white ring round the plate).
alpha=$(python3 -c "from PIL import Image; print(Image.open('build/icon.png').getpixel((0, 0))[3])")
if [ "$alpha" != "0" ]; then
  echo "icon.png corner alpha is $alpha (expected 0): background is not transparent"; exit 1
fi
echo "wrote build/icon.png and build/icon.icns (transparent background)"
