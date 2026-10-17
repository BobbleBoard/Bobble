"""Strict tool tasks through DiffusionGemma on MLX (mlx-vlm). usage: dg_mlx_tool_bench.py MODEL_DIR LABEL RUNS [GEN_LEN] [TEMP]"""
import json, re, sys, time
from pathlib import Path
import mlx.core as mx
from mlx_vlm import load
HERE = Path(__file__).parent; sys.path.insert(0, str(HERE))
from tasks_common import TOOLS, SYSTEM, TASKS, judge
MODEL, LABEL, RUNS = str(Path(sys.argv[1]).resolve()), sys.argv[2], int(sys.argv[3])
GEN = int(sys.argv[4]) if len(sys.argv) > 4 else 512
TEMP = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0
Q = '<|"|>'
CALL = re.compile(r"<\|tool_call>\s*call:([\w\-]+)(\{.*?\})\s*<tool_call\|>", re.S)
def gemma_args(body):
    parts, out = body.split(Q), []
    for k, p in enumerate(parts):
        out.append(json.dumps(p) if k % 2 else re.sub(r"([{,]\s*)([A-Za-z_]\w*)\s*:", r'\1"\2":', p))
    return json.loads("".join(out))
def to_resp(text):
    calls = []
    for name, body in CALL.findall(text):
        try: calls.append({"function": {"name": name, "arguments": json.dumps(gemma_args(body))}})
        except Exception: calls.append({"function": {"name": name, "arguments": "{bad"}})
    content = CALL.sub("", text)
    if not calls and "<|tool_call>" in text: content = text
    return {"choices": [{"message": {"tool_calls": calls, "content": content}}]}
model, processor = load(MODEL); tok = getattr(processor, "tokenizer", processor)
tally, rows, t0 = {}, [], time.time()
for run in range(RUNS):
    for i, prompt in enumerate(TASKS):
        s = tok.apply_chat_template([{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}], tools=TOOLS, add_generation_prompt=True, tokenize=False)
        ids = mx.array([tok.encode(s, add_special_tokens=False)])
        stats = {}; t = time.time()
        out = model.generate(ids, temperature=TEMP, gen_length=GEN, tokenizer=tok, processor=processor, stats=stats); mx.eval(out)
        dt = time.time() - t
        toks = out.tolist()[0]; text = tok.decode(toks)
        verdict, note, c = judge(to_resp(text), None, i)
        tally[verdict] = tally.get(verdict, 0) + 1
        rows.append({"run": run, "task": i, "verdict": verdict, "note": note, "call": c, "tokens": len(toks), "steps": stats.get("diffusion_denoising_steps"), "s": round(dt, 2), "raw": text[-600:]})
        print(f"{LABEL} run{run} task{i}: {verdict:9s} {len(toks)} tok {stats.get('diffusion_denoising_steps')} steps {dt:5.2f}s  {note[:90]}", flush=True)
peak = mx.get_peak_memory() / 1e9 if hasattr(mx, "get_peak_memory") else None
json.dump({"label": LABEL, "tally": tally, "rows": rows, "minutes": round((time.time() - t0) / 60, 2), "peak_gb": peak}, open(HERE / f"tools-{LABEL}.json", "w"), indent=1)
print(LABEL, "TALLY", json.dumps(tally), f"{(time.time() - t0) / 60:.2f} min", f"peak {peak:.1f} GB" if peak else "")
