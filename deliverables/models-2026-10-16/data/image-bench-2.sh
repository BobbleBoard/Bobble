#!/usr/bin/env bash
# New image models vs the 2026-10-13 bench: same prompt, seed 7, 1024x1024, wall time incl. weight load.
set -u
UV=~/.cache/bobble/uv/0.11.28/uv-aarch64-apple-darwin/uv
I=$(cd "$(dirname "$0")" && pwd); OUT=$I/out; mkdir -p "$OUT"
PROMPT='A cozy reading nook by a rainy window at dusk, warm lamp light, a ginger cat asleep on a stack of books, a small chalkboard sign on the sill that says "OPEN LATE"'
export HF_HUB_OFFLINE=1
MF=(run -q --python 3.12 --with mflux==0.23.0 --with 'pillow>=12.3,<13')
run() { local name=$1; shift; local t0=$(date +%s)
  "$UV" "${MF[@]}" "$@" --prompt "$PROMPT" --width 1024 --height 1024 --seed 7 --output "$OUT/$name.png" > "$OUT/$name.log" 2>&1
  echo "$name rc=$? seconds=$(( $(date +%s) - t0 ))" | tee -a "$OUT/times.txt"; }
: > "$OUT/times.txt"
run flux3-klein-4bit mflux-generate-flux3 --model "$I/vanch007__FLUX.3-Image-Klein-mlx-4bit" --base-model flux3-image-klein --steps 16
run flux3-klein-4bit-warm mflux-generate-flux3 --model "$I/vanch007__FLUX.3-Image-Klein-mlx-4bit" --base-model flux3-image-klein --steps 16
run qwen21-turbo-4bit-8step mflux-generate-qwen-2.1 --model "$I/OsaurusAI__Qwen-Image-2.1-Turbo-mflux-4bit" --base-model qwen-image-2.1-turbo --steps 8
run qwen21-lightning-4step mflux-generate-qwen-2.1 --model ~/Bobble/Models/Image/Generation/qwen-image-2.1-mflux-4bit-te8 --base-model qwen-image-2.1 --lora "$I/lightx2v__Qwen-Image-2.1-Lightning/pytorch_lora_weights.safetensors" --steps 4
echo IMGDONE >> "$OUT/times.txt"
