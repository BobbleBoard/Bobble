#!/bin/bash
# Unlimited-SVG Q8_0 GGUF under the app's pinned llama-server (b10603), on the
# comparison pictures and the held-out Turbo pictures. One heavy lease.
#   bash run_gguf.sh DELIVERABLE_DIR GGUF_DIR LLAMA_SERVER
set -u
D=$1; G=$2; L=$3; I=$D/inputs; H=$D/pipeline/heldout/turbo
[ -f $G/Unlimited-SVG-Q8_0.gguf ] && [ -f $G/mmproj-Unlimited-SVG-F16.gguf ] || { echo "no gguf yet"; exit 3; }
FLAT="$I/icon-apple.png $I/icon-gear.png $I/logo-beanthere.png $I/logo-alpine.png $I/diagram-fig31.png $I/diagram-chart.png $I/organic-catmoon.png $I/organic-fox.png"
python3 $D/scripts/measure.py $D/runs/usvg-gguf/measure-flat.json -- python3 $D/scripts/usvg_llama.py $L $G/Unlimited-SVG-Q8_0.gguf $G/mmproj-Unlimited-SVG-F16.gguf $D/runs/usvg-gguf $FLAT
python3 $D/scripts/measure.py $D/runs/usvg-gguf/measure-photo.json -- python3 $D/scripts/usvg_llama.py $L $G/Unlimited-SVG-Q8_0.gguf $G/mmproj-Unlimited-SVG-F16.gguf $D/runs/usvg-gguf $I/photo-mug.png $I/photo-sneaker.png --temp 0.6
python3 $D/scripts/measure.py $D/pipeline/heldout/usvg-gguf-measure.json -- python3 $D/scripts/usvg_llama.py $L $G/Unlimited-SVG-Q8_0.gguf $G/mmproj-Unlimited-SVG-F16.gguf $D/pipeline/heldout/usvg $(ls $H/*.png)
echo "gguf done"
