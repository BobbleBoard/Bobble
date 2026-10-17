import json, sys, time
from pathlib import Path
import mlx.core as mx
from mlx_vlm import load
MODEL = str(Path(sys.argv[1]).resolve())
model, processor = load(MODEL, trust_remote_code=True); tok = getattr(processor, "tokenizer", processor); lm = model.language_model
lm.load_linear_spec_lora(Path(MODEL) / "linear_spec_lora")
P = "Write a Python function that parses an ISO-8601 duration string such as P3DT4H5M6S into total seconds. Handle weeks, days, hours, minutes and fractional seconds, raise ValueError on bad input, and include five pytest tests."
s = tok.apply_chat_template([{"role": "user", "content": P}], add_generation_prompt=True, tokenize=False)
inp = mx.array([tok.encode(s, add_special_tokens=False)]); n0 = inp.shape[1]
for bl in [4, 8, 16, 32]:
    t = time.time(); out = lm.linear_spec_generate(inp, max_new_tokens=384, block_length=bl, eos_token_id=tok.eos_token_id); mx.eval(out[0])
    dt = time.time() - t; n = len(out[0].tolist()[0]) - n0
    print(f"block {bl}: {n} tok {dt:.1f}s {n/dt:.1f} tok/s nfe={out[1]} tok/fwd={n/out[1]:.2f}", flush=True)
