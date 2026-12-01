#!/bin/bash
# Unlimited-SVG -> GGUF with llama.cpp's own converter (it already registers
# DeepSeek-OCR). The one change: config.json lists "UnlimitedSVGForCausalLM"
# first, which the converter does not know; the source dir is the model's files
# linked, with a config whose architectures put "DeepseekOCRForCausalLM" first.
#   bash convert_gguf.sh LLAMA_CPP_DIR PYTHON SRC_DIR OUT_DIR
set -eu
L=$1; PY=$2; SRC=$3; OUT=$4
export PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=$L/gguf-py
$PY $(dirname $0)/convert_wrap.py $L $SRC --outtype q8_0 --outfile $OUT/Unlimited-SVG-Q8_0.gguf
$PY $(dirname $0)/convert_wrap.py $L $SRC --mmproj --outtype f16 --outfile $OUT/mmproj-Unlimited-SVG-F16.gguf
ls -la $OUT
