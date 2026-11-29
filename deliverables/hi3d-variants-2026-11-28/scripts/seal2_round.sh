#!/bin/zsh
# Round 2 of the Hi3D study: the rewritten seal (hi3d_worker.make_watertight,
# flood-filled solid + smooth surface) against the old seal and no seal.
# Run INSIDE the heavy lock:
#   node scripts/with-lock.mjs heavy -- zsh seal2_round.sh STUDY_DIR NAME...
# STUDY_DIR is variant_study.py's OUT_DIR (geometry, cut-outs and the round-1
# w8a8 / w8a8-raw runs are reused). Writes <name>/sealed2.glb,
# <name>/w8a8-seal2/refined.glb and STUDY_DIR/sheet2-<name>.png.
set -u
HERE=${0:A:h}
W=${HERE:h:h:h}
OUT=$1; shift
GEN=$HOME/.cache/bobble/gen3d
export HF_HOME=$GEN/hf  # the workers' hub (the app sets the same)
PY=$GEN/src/hi3d/.venv/bin/python
WK=$W/packages/gen3d-engine/python/workers
B=/Applications/Blender.app/Contents/MacOS/Blender
R=$W/deliverables/hi3d-mac-2026-11-27/scripts
cd $GEN/src/hi3d
for n in "$@"; do
  d=$OUT/$n
  [ -f $d/geometry.glb ] || { echo "$n: no geometry"; continue; }
  if [ ! -f $d/sealed2.glb ]; then
    MallocLargeCache=0 $PY -c "
import sys; sys.path.insert(0, '$WK')
import hi3d_worker as hw
from pathlib import Path
m = hw.load_mesh(Path('$d/geometry.glb')); s = hw.make_watertight(m); s.export('$d/sealed2.glb')
print('$n sealed2', len(s.faces), 'faces, volume/bbox', round(s.volume / m.bounding_box.volume, 3))"
  fi
  if [ ! -f $d/w8a8-seal2/refined.glb ]; then
    mkdir -p $d/w8a8-seal2
    t0=$(date +%s)
    timeout 900 $PY $WK/hi3d_worker.py --mesh $d/geometry.glb --image $d/cutout.png --out-dir $d/w8a8-seal2 \
      --model-dir $GEN/assembled/hi3d --resolution 512 --seed 0 --seal on > $d/w8a8-seal2/log.txt 2>&1
    print -r -- "$n w8a8-seal2: exit $? in $(( $(date +%s) - t0 ))s $(grep -o 'Refined[^"]*' $d/w8a8-seal2/log.txt | tail -1)"
  fi
  m=$d/_render2; mkdir -p $m/clay
  ln -sf $d/geometry.glb $m/$n-trellis.glb
  ln -sf $d/w8a8/refined.glb $m/$n-oldseal.glb
  ln -sf $d/w8a8-raw/refined.glb $m/$n-noseal.glb
  ln -sf $d/sealed2.glb $m/$n-hull2.glb
  ln -sf $d/w8a8-seal2/refined.glb $m/$n-newseal.glb
  $B -b -P $R/render_views.py -- $m/clay clay $m/*.glb > $m/render.log 2>&1
  $PY $R/compose_sheet.py $OUT/sheet2-$n.png "$n — Hi3D 512 (w8a8, seed 0): old seal vs no seal vs the rewritten seal" \
    "TRELLIS 512=$m/clay/$n-trellis" "Hi3D, old seal=$m/clay/$n-oldseal" "Hi3D, no seal=$m/clay/$n-noseal" \
    "new sealed hull=$m/clay/$n-hull2" "Hi3D, new seal=$m/clay/$n-newseal"
done
echo "SEAL2-DONE"
