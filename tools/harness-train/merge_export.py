"""LoRA → merged weights → GGUF Q8_0, for the app's engines.

Merging runs on the CPU (the box has 89 GB of RAM), so the GPU can keep serving.
The model's own files ride along unchanged — its original config code too, since
the transformers-5 fix lives in spark_compat, not in the model. Conversion is
llama.cpp's own (conversion/spark2_5.py), then llama-quantize to Q8_0: a 4B is
never shipped lighter than Q6, and Q8 is what the pilot compares against.

    venv/bin/python merge_export.py --base models/spark-x2.6-4b --lora runs/pilot/lora --out runs/pilot/export
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys

os.environ.setdefault("HF_HOME", "/data/bobble-train/hf")

import spark_compat  # noqa: E402,F401  (RoPE validation for Spark under transformers 5)
import torch  # noqa: E402
from peft import PeftModel  # noqa: E402
from transformers import AutoModelForCausalLM, AutoTokenizer  # noqa: E402

LLAMA = "/data/bobble-train/llama.cpp"
KEEP = ["config.json", "configuration_spark.py", "modeling_spark.py", "chat_template.jinja", "generation_config.json",
        "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "vocab.json", "merges.txt"]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--lora", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--name", default="Spark-X2.6-4B-harness")
    args = ap.parse_args()
    merged = os.path.join(args.out, "merged")
    os.makedirs(merged, exist_ok=True)

    base = AutoModelForCausalLM.from_pretrained(args.base, dtype=torch.bfloat16, trust_remote_code=True, device_map="cpu")
    model = PeftModel.from_pretrained(base, args.lora).merge_and_unload()
    model.save_pretrained(merged, safe_serialization=True, max_shard_size="2GB")
    AutoTokenizer.from_pretrained(args.base, trust_remote_code=True).save_pretrained(merged)
    for f in KEEP:
        src = os.path.join(args.base, f + ".orig") if f == "configuration_spark.py" and os.path.exists(os.path.join(args.base, f + ".orig")) else os.path.join(args.base, f)
        if os.path.exists(src):
            shutil.copy(src, os.path.join(merged, f))
    print("merged →", merged, flush=True)

    bf16 = os.path.join(args.out, f"{args.name}-BF16.gguf")
    q8 = os.path.join(args.out, f"{args.name}-Q8_0.gguf")
    env = {**os.environ, "PYTHONPATH": os.path.join(LLAMA, "gguf-py")}
    subprocess.run([sys.executable, os.path.join(LLAMA, "convert_hf_to_gguf.py"), merged, "--outfile", bf16, "--outtype", "bf16"], check=True, env=env)
    subprocess.run([os.path.join(LLAMA, "build/bin/llama-quantize"), bf16, q8, "Q8_0"], check=True)
    os.remove(bf16)
    print("gguf →", q8, flush=True)


if __name__ == "__main__":
    main()
