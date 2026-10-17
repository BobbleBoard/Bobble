"""DiffusionGemma on MLX (mlx-vlm): tokens, seconds, denoising steps, tokens per forward.
usage: dg_mlx_speed.py MODEL_DIR LABEL [GEN_LEN] [TEMP]"""
import json, sys, time
from pathlib import Path
import mlx.core as mx
from mlx_vlm import load

MODEL, LABEL = str(Path(sys.argv[1]).resolve()), sys.argv[2]
GEN = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
TEMP = float(sys.argv[4]) if len(sys.argv) > 4 else 0.0
model, processor = load(MODEL)
tok = getattr(processor, "tokenizer", processor)
PROMPTS = {
    "code": "Write a Python function that parses an ISO-8601 duration string such as P3DT4H5M6S into total seconds. Handle weeks, days, hours, minutes and fractional seconds, raise ValueError on bad input, and include five pytest tests.",
    "prose": "In about 300 words, explain to a curious twelve-year-old why the sky is blue during the day and red at sunset.",
    "math": "Natalia sold clips to 48 of her friends in April, and then she sold half as many clips in May. How many clips did Natalia sell altogether in April and May? Think step by step.",
}
res = {}
for name, text in PROMPTS.items():
    s = tok.apply_chat_template([{"role": "user", "content": text}], add_generation_prompt=True, tokenize=False)
    ids = mx.array([tok.encode(s, add_special_tokens=False)])
    stats = {}
    t = time.time()
    out = model.generate(ids, temperature=TEMP, gen_length=GEN, tokenizer=tok, processor=processor, stats=stats)
    mx.eval(out)
    dt = time.time() - t
    toks = out.tolist()[0]
    steps = stats.get("diffusion_denoising_steps")
    res[name] = {"tokens": len(toks), "s": round(dt, 1), "tps": round(len(toks) / dt, 1), "steps": steps,
                 "tok_per_step": round(len(toks) / steps, 2) if steps else None,
                 "canvas": stats.get("diffusion_canvas_tokens"), "work": stats.get("diffusion_work_tokens")}
    text_out = tok.decode(toks)
    res[name]["tail"] = text_out[-160:]
    print(LABEL, name, json.dumps({k: v for k, v in res[name].items() if k != "tail"}), "|", text_out[:100].replace("\n", " "), flush=True)
json.dump(res, open(Path(__file__).parent / f"dg-mlx-speed-{LABEL}.json", "w"), indent=1)
