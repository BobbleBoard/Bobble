"""A vision critic on a local VLM (mlx-vlm): looks at a render and puts words to what is
wrong, part by part, with fixes and a pick — the shape the user asked the thought traces
to have ("<this> is what's wrong with <this part>, some fixes are possibly
<possibilities>, I think I'll go with <one> because <why>").

    python vision_critic.py --model <dir> --out <dir> img1.png img2.png ...
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import mlx.core as mx
from mlx_vlm import generate, load
from mlx_vlm.prompt_utils import apply_chat_template

ASK = """You are a senior visual designer reviewing a screenshot of a web page.
Find the real problems: anything that looks generic, templated or machine-made, and plain
faults (alignment, hierarchy, spacing, contrast, orphaned or uneven layout, repeated
content, odd or wrong copy, missing pieces the page needs).

For each problem write one item in exactly this form:
Part: <which part of the page>
Wrong: <exactly what is wrong, as it looks in the image>
Fixes: <two or three concrete fixes>
Pick: <the fix you would choose> because <why>

Most important first, at most six items. No praise. Only what is actually in the image."""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--think', action='store_true')
    ap.add_argument('--max-tokens', type=int, default=1500)
    ap.add_argument('images', nargs='+')
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.perf_counter()
    model, processor = load(a.model)
    print(f'loaded in {time.perf_counter() - t0:.1f}s, {mx.get_active_memory() / 1e9:.2f} GB', flush=True)
    rows = []
    for img in a.images:
        prompt = apply_chat_template(processor, model.config, ASK, num_images=1, enable_thinking=a.think)
        t = time.perf_counter()
        r = generate(model, processor, prompt, image=[img], max_tokens=a.max_tokens, temperature=0.0, verbose=False)
        row = {'image': Path(img).name, 'secs': round(time.perf_counter() - t, 1), 'prompt_tokens': r.prompt_tokens,
               'prompt_tps': round(r.prompt_tps, 1), 'gen_tokens': r.generation_tokens, 'gen_tps': round(r.generation_tps, 1),
               'peak_gb': round(r.peak_memory, 2), 'critique': r.text.split('</think>')[-1].strip()}
        rows.append(row)
        print(json.dumps({k: v for k, v in row.items() if k != 'critique'}), flush=True)
        (out / (Path(img).stem + ('-think' if a.think else '') + '.md')).write_text(row['critique'] + '\n')
        mx.clear_cache()
    (out / ('critic-think.json' if a.think else 'critic.json')).write_text(json.dumps(rows, indent=1))


if __name__ == '__main__':
    main()
