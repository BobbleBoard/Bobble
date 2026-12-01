#!/bin/bash
# The tracing comparison, one heavy lease: Unlimited-SVG, then OmniSVG, then the
# chat model's hand-written trace, on the same ten pictures.
#   node scripts/with-lock.mjs heavy -- bash run_compare.sh DELIVERABLE_DIR WORK_DIR
# WORK_DIR holds venvs/usvg, models/unlimited-svg, omni/omni_run.mjs and omni/cache.
set -u
D=$1; S=$2; R=$D/runs; I=$D/inputs
mkdir -p $R/usvg $R/omni $R/hand
FLAT="$I/icon-apple.png $I/icon-gear.png $I/logo-beanthere.png $I/logo-alpine.png $I/diagram-fig31.png $I/diagram-chart.png $I/organic-catmoon.png $I/organic-fox.png"
PHOTO="$I/photo-mug.png $I/photo-sneaker.png"
# Greedy for flat pictures and the photos at 0.6, as the model card advises.
$S/venvs/usvg/bin/python $D/scripts/usvg_mps.py $S/models/unlimited-svg $R/usvg $FLAT --cap-s 900 > $R/usvg/log.txt 2>&1
$S/venvs/usvg/bin/python $D/scripts/usvg_mps.py $S/models/unlimited-svg $R/usvg $PHOTO --temp 0.6 --cap-s 900 >> $R/usvg/log.txt 2>&1
BOBBLE_CACHE_DIR=$S/omni/cache python3 $D/scripts/measure.py $R/omni/measure.json -- node $S/omni/omni_run.mjs $R/omni $FLAT $PHOTO > $R/omni/log.txt 2>&1
python3 $D/scripts/measure.py $R/hand/measure.json -- "$HOME/.cache/bobble/engines/rapid-mlx-vision/bin/python" $D/scripts/handwritten.py "$HOME/Bobble/Models/LLM/Kapitsa/models/qwen3.5-4b-6bit" $R/hand $FLAT $PHOTO > $R/hand/log.txt 2>&1
echo "compare done"
