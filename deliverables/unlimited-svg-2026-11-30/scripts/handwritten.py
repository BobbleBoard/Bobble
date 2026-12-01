"""The chat model's own hand-written trace: a vision chat model looks at the picture and writes SVG.

    python handwritten.py MODEL_DIR OUT_DIR IMAGE...

Run with the app's MLX vision engine (engines/rapid-mlx-vision, mlx-vlm). The
model is Qwen3.5 4B at 6-bit (MLX), the catalog's vision pick at the 4B size;
Spark-X2.6 4B, the fast default, has no vision tower and cannot see a picture.
One shot, thinking off, Qwen's recommended non-thinking sampler (temperature 0.7,
top-p 0.8, top-k 20, presence penalty 1.5), up to 8,192 tokens. (Greedy was tried
first and is not how a chat runs: the 4B repeated one curve fragment to the cap.) Writes OUT_DIR/<name>.svg,
<name>.raw.txt and one JSON line per picture in OUT_DIR/results.jsonl
(tokens, tok/s, seconds, mlx peak memory).
"""
from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path
from xml.etree import ElementTree

import mlx.core as mx
from mlx_vlm import generate, load
from mlx_vlm.prompt_utils import apply_chat_template

PROMPT = (
    "Trace this picture as an SVG drawing. Reproduce its shapes, colours, layout and any text "
    "as closely as you can, with a viewBox matching the picture's proportions. Reply with only "
    "the SVG code, starting with <svg and ending with </svg>."
)


def main() -> None:
    model_dir, out_dir, images = sys.argv[1], Path(sys.argv[2]), sys.argv[3:]
    out_dir.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    model, processor = load(model_dir)
    load_s = time.time() - t0
    for img in images:
        name = Path(img).stem
        mx.reset_peak_memory()
        prompt = apply_chat_template(processor, model.config, PROMPT, num_images=1, enable_thinking=False)
        t1 = time.time()
        res = generate(model, processor, prompt, image=[img], max_tokens=8192, temperature=0.7, top_p=0.8, top_k=20,
                       presence_penalty=1.5, seed=7, verbose=False)
        secs = time.time() - t1
        text = res.text if hasattr(res, "text") else str(res)
        (out_dir / f"{name}.raw.txt").write_text(text, encoding="utf-8")
        m = re.search(r"<svg\b.*?</svg>", text, re.DOTALL)
        valid = False
        if m is not None:
            try:
                ElementTree.fromstring(m.group())
                valid = True
            except ElementTree.ParseError:
                pass
            (out_dir / f"{name}.svg").write_text(m.group(), encoding="utf-8")
        row = {
            "image": Path(img).name, "name": name, "model": "Qwen3.5-4B", "quant": "MLX 6-bit (g64)",
            "tokens": getattr(res, "generation_tokens", None),
            "prompt_tokens": getattr(res, "prompt_tokens", None),
            "tok_s": round(getattr(res, "generation_tps", 0.0), 1),
            "total_s": round(secs, 1), "svg_complete": m is not None, "xml_valid": valid,
            "peak_gb": round(mx.get_peak_memory() / 1024**3, 2), "load_s": round(load_s, 1),
        }
        with (out_dir / "results.jsonl").open("a") as f:
            f.write(json.dumps(row) + "\n")
        print(json.dumps(row), flush=True)


if __name__ == "__main__":
    main()
