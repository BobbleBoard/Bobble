#!/bin/bash
# The held-out text -> image -> SVG run, one heavy lease.
#   node scripts/with-lock.mjs heavy -- bash run_pipeline.sh DELIVERABLE_DIR WORK_DIR SUFFIX_KEY
# 1. Turbo draws each held-out subject with the chosen style line.
# 2. Unlimited-SVG traces each picture; OmniSVG traces the same picture.
# 3. What ships for a text prompt today, from the BARE subject: OmniSVG's text
#    mode, and the fast chat model (Spark-X2.6 4B Q6_K) writing SVG by hand.
set -u
D=$1; S=$2; KEY=$3; P=$D/pipeline/heldout
mkdir -p $P/turbo $P/usvg $P/omni-trace $P/omni-text $P/spark-text
python3 - "$D" "$KEY" <<'PY'
import json, sys
D, key = sys.argv[1], sys.argv[2]
pre = json.load(open(f"{D}/pipeline/subjects-preregistered.json"))["heldout"]
suffix = json.load(open(f"{D}/pipeline/chosen-suffix.json"))[key]
rows = [{"id": s["id"], "seed": pre["seed"], "prompt": f"{s['text']} {suffix}"} for s in pre["subjects"]]
json.dump(rows, open(f"{D}/pipeline/heldout/turbo.json", "w"), indent=1)
json.dump([{"id": s["id"], "text": s["text"]} for s in pre["subjects"]], open(f"{D}/pipeline/heldout/bare.json", "w"), indent=1)
PY
python3 $D/scripts/draw_pictures.py $P/turbo.json $P/turbo > $P/turbo/log.txt 2>&1
PICS=$(ls $P/turbo/*.png)
$S/venvs/usvg/bin/python $D/scripts/usvg_seg.py $S/venvs/usvg/bin/python $S/models/unlimited-svg $P/usvg $PICS > $P/usvg/seg.txt 2>&1
BOBBLE_CACHE_DIR=$S/omni/cache python3 $D/scripts/measure.py $P/omni-trace/measure.json -- node $S/omni/omni_run.mjs $P/omni-trace $PICS > $P/omni-trace/log.txt 2>&1
BOBBLE_CACHE_DIR=$S/omni/cache python3 $D/scripts/measure.py $P/omni-text/measure.json -- node $S/omni/omni_run.mjs $P/omni-text --prompts $P/bare.json > $P/omni-text/log.txt 2>&1
python3 $D/scripts/measure.py $P/spark-text/measure.json -- python3 $D/scripts/spark_text.py "$HOME/.cache/bobble/llamacpp/upstream-b11756/release/llama-b11756/llama-server" "$HOME/Bobble/Models/LLM/spark-x2.6-4b/Spark-X2.6-4B-Q6_K.gguf" $P/spark-text $P/bare.json > $P/spark-text/log.txt 2>&1
echo "pipeline done"
