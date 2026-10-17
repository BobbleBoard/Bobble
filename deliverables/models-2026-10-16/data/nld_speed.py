"""Nemotron-Labs-Diffusion on MLX: AR vs diffusion vs linear self-speculation (with/without the LoRA drafter).
usage: nld_speed.py MODEL_DIR [MAX_NEW]   — prints tokens, seconds, tok/s and NFE (forward passes) per mode."""
import json, sys, time
from pathlib import Path
import mlx.core as mx
from mlx_vlm import load

MODEL = str(Path(sys.argv[1]).resolve()); N = int(sys.argv[2]) if len(sys.argv) > 2 else 512
model, processor = load(MODEL, trust_remote_code=True)
tok = getattr(processor, "tokenizer", processor)
lm = model.language_model
lm.model_path = MODEL
PROMPTS = {
    "code": "Write a Python function that parses an ISO-8601 duration string such as P3DT4H5M6S into total seconds. Handle weeks, days, hours, minutes and fractional seconds, raise ValueError on bad input, and include five pytest tests.",
    "prose": "In about 300 words, explain to a curious twelve-year-old why the sky is blue during the day and red at sunset.",
}
eos = tok.eos_token_id


def ids_for(text):
    s = tok.apply_chat_template([{"role": "user", "content": text}], add_generation_prompt=True, tokenize=False)
    return mx.array([tok.encode(s, add_special_tokens=False)])


def count_new(out, n_prompt):
    arr = out[0] if isinstance(out, tuple) else out
    arr = arr.tolist()
    row = arr[0] if arr and isinstance(arr[0], list) else arr
    new = row[n_prompt:] if len(row) > n_prompt else row
    if eos in new:
        new = new[: new.index(eos)]
    mask = getattr(lm.config, "mask_token_id", None)
    new = [t for t in new if t != mask]
    return new


res = {}
for name, text in PROMPTS.items():
    inp = ids_for(text); n_prompt = inp.shape[1]
    for mode in ["ar", "diffusion", "spec", "spec+lora"]:
        stats = {}
        t = time.time()
        if mode == "ar":
            out = lm.ar_generate(inp, max_new_tokens=N, eos_token_id=eos, stats=stats)
        elif mode == "diffusion":
            out = lm.generate(inp, gen_length=N, block_length=32, threshold=0.9, eos_early_stop=True, eos_id=eos, stats=stats)
        else:
            lm.set_linear_spec_lora_enabled(False) if mode == "spec" and lm._linear_spec_lora_loaded else None
            if mode == "spec+lora" and not lm._linear_spec_lora_loaded:
                lm.load_linear_spec_lora(Path(MODEL) / "linear_spec_lora")
            out = lm.linear_spec_generate(inp, max_new_tokens=N, block_length=32, eos_token_id=eos, stats=stats)
        mx.eval(out[0] if isinstance(out, tuple) else out)
        dt = time.time() - t
        nfe = out[1] if isinstance(out, tuple) and len(out) > 1 else stats.get("nfe")
        new = count_new(out, n_prompt)
        res[f"{name}/{mode}"] = {"tokens": len(new), "s": round(dt, 1), "tps": round(len(new) / dt, 1), "nfe": nfe,
                                 "tok_per_forward": round(len(new) / nfe, 2) if nfe else None}
        print(name, mode, json.dumps(res[f"{name}/{mode}"]), "|", tok.decode(new[:40]).replace("\n", " ")[:120], flush=True)
json.dump(res, open(Path(__file__).parent / f"nld-speed-{Path(MODEL).name}.json", "w"), indent=1)
