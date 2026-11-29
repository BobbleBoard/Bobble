#!/bin/zsh
# Hi3D before -> after on the 3D jobs a chat made (the chat's `3d generate` never
# runs Hi3D: it stops at TRELLIS + texture). Run INSIDE the heavy lock:
#   node scripts/with-lock.mjs heavy -- zsh chat_jobs_hi3d.sh OUT NAME=JOB_DIR ...
# JOB_DIR is one of the app's gen3d sandbox folders (cutout.png, geometry.glb,
# model.glb). Per asset, into OUT/<name>/:
#   trellis.glb     TRELLIS's own surface (geometry.glb), what Hi3D is given
#   delivered.glb   what the chat delivered (model.glb, textured) — shows whether
#                   anything between TRELLIS and the delivery remeshed it
#   sealed.glb      the watertight hull hi3d_worker hands Hi3D (--seal on)
#   seal/           Hi3D 512, w8a8, seed 0, sealed hand-off (the app's refine)
#   noseal/         the same on TRELLIS's surface (--seal off): the seal A/B
# then clay renders from five sides plus 2x/4x zoom and OUT/sheet-<name>.png.
set -u
HERE=${0:A:h}
W=${HERE:h:h:h}
OUT=$1; shift
GEN=$HOME/.cache/bobble/gen3d
export HF_HOME=$GEN/hf
PY=$GEN/src/hi3d/.venv/bin/python
WK=$W/packages/gen3d-engine/python/workers
B=/Applications/Blender.app/Contents/MacOS/Blender
R=$W/deliverables/hi3d-mac-2026-11-27/scripts
mkdir -p $OUT
cd $GEN/src/hi3d
for pair in "$@"; do
  n=${pair%%=*} j=${pair#*=} d=$OUT/$n
  mkdir -p $d
  cp -c $j/geometry.glb $d/trellis.glb; cp -c $j/model.glb $d/delivered.glb; cp -c $j/cutout.png $d/cutout.png
  [ -f $d/sealed.glb ] || MallocLargeCache=0 $PY -c "
import sys; sys.path.insert(0, '$WK')
import hi3d_worker as hw
from pathlib import Path
m = hw.load_mesh(Path('$d/trellis.glb')); s = hw.make_watertight(m); s.export('$d/sealed.glb')
print('$n sealed', len(m.faces), '->', len(s.faces), 'faces, volume/bbox', round(s.volume / m.bounding_box.volume, 3))"
  for mode in seal noseal; do
    [ -f $d/$mode/refined.glb ] && continue
    mkdir -p $d/$mode
    flag=on; [ $mode = noseal ] && flag=off
    t0=$(date +%s)
    timeout 900 $PY $WK/hi3d_worker.py --mesh $d/trellis.glb --image $d/cutout.png --out-dir $d/$mode \
      --model-dir $GEN/assembled/hi3d --resolution 512 --seed 0 --seal $flag > $d/$mode/log.txt 2>&1
    print -r -- "$n hi3d $mode: exit $? in $(( $(date +%s) - t0 ))s"
  done
  m=$d/_render; mkdir -p $m/clay
  for f in trellis delivered sealed; do ln -sf $d/$f.glb $m/$n-$f.glb; done
  ln -sf $d/seal/refined.glb $m/$n-hi3d-seal.glb
  ln -sf $d/noseal/refined.glb $m/$n-hi3d-noseal.glb
  $B -b -P $R/render_views.py -- $m/clay clay $m/*.glb > $m/render.log 2>&1
  $PY $R/compose_sheet.py $OUT/sheet-$n.png "$n — from the chat's 3D job: TRELLIS, what the chat delivered, the sealed hull, Hi3D 512 (w8a8, seed 0) sealed and unsealed" \
    "TRELLIS (geometry.glb)=$m/clay/$n-trellis" "delivered (model.glb)=$m/clay/$n-delivered" \
    "sealed hull=$m/clay/$n-sealed" "Hi3D, sealed=$m/clay/$n-hi3d-seal" "Hi3D, no seal=$m/clay/$n-hi3d-noseal"
done
echo "CHAT-JOBS-HI3D-DONE"
