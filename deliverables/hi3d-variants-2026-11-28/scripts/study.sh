#!/bin/zsh
# The Hi3D variant study, end to end. Run it INSIDE the heavy lock:
#   node scripts/with-lock.mjs heavy -- zsh study.sh OUT REGISTRY CROP...
# Assembles test folders for int8 and fp16 next to the app's w8a8 one (same
# layout: shared VAE/configs at the root, the variant's transformers), runs
# variant_study.py, then renders every mesh in clay from five sides and at
# 2x/4x zoom (render_views.py) and composes one sheet per picture.
set -u
HERE=${0:A:h}
W=${HERE:h:h:h}
OUT=$1 REGISTRY=$2; shift 2
GEN=$HOME/.cache/bobble/gen3d
SHARED=$GEN/assembled/hi3d
TEST=$HOME/Bobble/Models/Unsorted/hi3d-variant-test
DIRS=$OUT/_variant-dirs
mkdir -p $DIRS
for v in int8 fp16; do
  d=$DIRS/$v; rm -rf $d; mkdir -p $d/transformer_512 $d/transformer_1024
  ln -s $SHARED/model_index.json $d/model_index.json
  ln -s $SHARED/scheduler $d/scheduler
  ln -s $SHARED/vae $d/vae
  ln -s $SHARED/transformer_512/config.json $d/transformer_512/config.json
  ln -s $SHARED/transformer_1024/config.json $d/transformer_1024/config.json
done
mkdir -p $DIRS/int8/models && ln -s $TEST/int8/models/int8 $DIRS/int8/models/int8
ln -s $TEST/fp16/transformer_512/model.safetensors $DIRS/fp16/transformer_512/model.safetensors
cat > $DIRS/dirs.json <<EOF
{"w8a8": "$SHARED", "int8": "$DIRS/int8", "fp16": "$DIRS/fp16"}
EOF

PY=$GEN/src/hi3d/.venv/bin/python
$PY $HERE/variant_study.py $W/packages/gen3d-engine/python $REGISTRY $OUT $DIRS/dirs.json "$@"

# Renders: every mesh under a unique name, clay only (geometry is the question).
B=/Applications/Blender.app/Contents/MacOS/Blender
R=$W/deliverables/hi3d-mac-2026-11-27/scripts
for img in "$@"; do
  n=${img:t:r}; d=$OUT/$n; [ -f $d/geometry.glb ] || continue
  m=$d/_render; mkdir -p $m/clay
  ln -sf $d/geometry.glb $m/$n-trellis.glb
  [ -f $d/sealed.glb ] && ln -sf $d/sealed.glb $m/$n-sealed.glb
  for c in w8a8 w8a8-raw int8 fp16 fp16-raw; do [ -f $d/$c/refined.glb ] && ln -sf $d/$c/refined.glb $m/$n-$c.glb; done
  $B -b -P $R/render_views.py -- $m/clay clay $m/*.glb > $m/render.log 2>&1
  rows=("TRELLIS 512=$m/clay/$n-trellis" "sealed hand-off=$m/clay/$n-sealed")
  for c in w8a8 w8a8-raw int8 fp16 fp16-raw; do rows+=("Hi3D $c=$m/clay/$n-$c"); done
  $PY $R/compose_sheet.py $OUT/sheet-$n.png "$n — TRELLIS 512, the sealed hull Hi3D gets, Hi3D 512 per weights (seed 0)" "${rows[@]}"
done
echo "STUDY-SH-DONE"
