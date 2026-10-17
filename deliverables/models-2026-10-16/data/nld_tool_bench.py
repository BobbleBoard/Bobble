"""Strict tool tasks through Nemotron-Labs-Diffusion on MLX. usage: nld_tool_bench.py MODEL_DIR LABEL RUNS MODE(spec4|ar|diffusion) [TEMP]"""
import json, re, sys, time
from pathlib import Path
import mlx.core as mx
from mlx_vlm import load
HERE = Path(__file__).parent; sys.path.insert(0, str(HERE))
from tasks_common import TOOLS, SYSTEM, TASKS, judge
MODEL, LABEL, RUNS, MODE = str(Path(sys.argv[1]).resolve()), sys.argv[2], int(sys.argv[3]), sys.argv[4]
TEMP = float(sys.argv[5]) if len(sys.argv) > 5 else 1.0
model, processor = load(MODEL, trust_remote_code=True); tok = getattr(processor, "tokenizer", processor); lm = model.language_model
if MODE.startswith("spec"): lm.load_linear_spec_lora(Path(MODEL) / "linear_spec_lora")
CALL = re.compile(r"<tool_call>\s*(\{.*?\})\s*</tool_call>", re.S)
FUNC = re.compile(r"<function=([\w\-]+)>(.*?)</function>", re.S)
PARAM = re.compile(r"<parameter=([\w\-]+)>\n?(.*?)\n?</parameter>", re.S)
def to_resp(text):
    calls = []
    for name, body in FUNC.findall(text):
        calls.append({"function": {"name": name, "arguments": json.dumps({k: v for k, v in PARAM.findall(body)})}})
    if calls:
        return {"choices": [{"message": {"tool_calls": calls, "content": FUNC.sub("", text)}}]}
    for body in CALL.findall(text):
        try:
            o = json.loads(body); calls.append({"function": {"name": o.get("name"), "arguments": json.dumps(o.get("arguments", {}))}})
        except Exception:
            calls.append({"function": {"name": "?", "arguments": "{bad"}})
    content = CALL.sub("", text)
    if not calls and "<tool_call>" in text: content = text
    return {"choices": [{"message": {"tool_calls": calls, "content": content}}]}
eos = tok.eos_token_id
tally, rows, t0 = {}, [], time.time()
for run in range(RUNS):
    for i, prompt in enumerate(TASKS):
        s = tok.apply_chat_template([{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}], tools=TOOLS, add_generation_prompt=True, tokenize=False)
        inp = mx.array([tok.encode(s, add_special_tokens=False)]); n0 = inp.shape[1]
        t = time.time()
        if MODE == "spec4": out = lm.linear_spec_generate(inp, max_new_tokens=768, block_length=4, temperature=TEMP, eos_token_id=eos)[0]
        elif MODE == "ar": out = lm.ar_generate(inp, max_new_tokens=768, temperature=TEMP, eos_token_id=eos)[0]
        else: out = lm.generate(inp, gen_length=768, block_length=32, threshold=0.9, eos_early_stop=True, eos_id=eos, temperature=TEMP)
        mx.eval(out); dt = time.time() - t
        new = out.tolist()[0][n0:]
        if eos in new: new = new[: new.index(eos)]
        text = tok.decode(new)
        verdict, note, c = judge(to_resp(text), None, i)
        tally[verdict] = tally.get(verdict, 0) + 1
        rows.append({"run": run, "task": i, "verdict": verdict, "note": note, "call": c, "tokens": len(new), "s": round(dt, 2), "raw": text[-600:]})
        print(f"{LABEL} run{run} task{i}: {verdict:9s} {len(new)} tok {dt:5.1f}s  {note[:90]}", flush=True)
json.dump({"label": LABEL, "tally": tally, "rows": rows, "minutes": round((time.time() - t0) / 60, 2)}, open(HERE / f"tools-{LABEL}.json", "w"), indent=1)
print(LABEL, "TALLY", json.dumps(tally), f"{(time.time() - t0) / 60:.2f} min")
