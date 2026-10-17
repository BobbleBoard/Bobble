"""The tool-bench tasks through LLaDA2.2-mini (MLX, diffusion) — same tasks, same judge.
usage: llada_tool_bench.py MODEL_DIR LABEL RUNS"""
import json, re, sys, time
from pathlib import Path
MODEL = Path(sys.argv[1]).resolve(); LABEL = sys.argv[2]; RUNS = int(sys.argv[3])
sys.path.insert(0, str(MODEL)); sys.path.insert(0, str(Path(__file__).parent))
import llada22_mlx  # noqa
from mlx_vlm import load, generate
from tasks_common import TOOLS, SYSTEM, TASKS, judge
model, processor = load(str(MODEL), trust_remote_code=True)
tok = getattr(processor, "tokenizer", processor)
CALL = re.compile(r"<\|tool_call_begin\|>\s*(?:functions\.)?([\w\-]+)(?::\d+)?\s*<\|tool_call_argument_begin\|>(.*?)<\|tool_call_end\|>", re.S)

def to_resp(text):
    calls = [{"function": {"name": n, "arguments": a.strip()}} for n, a in CALL.findall(text)]
    content = CALL.sub("", text)
    content = re.sub(r"<\|tool_calls_section_(begin|end)\|>", "", content)
    if not calls and "<|tool_call" in text:
        content = text  # markup with no parseable call -> judged malformed
    return {"choices": [{"message": {"tool_calls": calls, "content": content}}]}

tally, rows, t0 = {}, [], time.time()
for run in range(RUNS):
    for i, prompt in enumerate(TASKS):
        msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]
        text_in = tok.apply_chat_template(msgs, tools=TOOLS, add_generation_prompt=True, tokenize=False)
        t = time.time()
        out = generate(model, processor, text_in, max_tokens=1024, temperature=1.0, verbose=False)
        dt = time.time() - t
        text = out.text if hasattr(out, "text") else str(out)
        ntok = getattr(out, "generation_tokens", None)
        verdict, note, c = judge(to_resp(text), None, i)
        tally[verdict] = tally.get(verdict, 0) + 1
        rows.append({"run": run, "task": i, "verdict": verdict, "note": note, "call": c, "tokens": ntok, "s": round(dt, 1), "raw": text[:600]})
        tps = getattr(out, "generation_tps", None)
        print(f"{LABEL} run{run} task{i}: {verdict:9s} {ntok} tok {dt:5.1f}s tps={tps}  {note[:100]}", flush=True)
json.dump({"label": LABEL, "tally": tally, "rows": rows, "minutes": round((time.time() - t0) / 60, 1)}, open(f"tools-{LABEL}.json", "w"), indent=1)
print(LABEL, "TALLY", json.dumps(tally), f"{(time.time() - t0) / 60:.1f} min")
