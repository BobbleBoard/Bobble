"""The tool-bench tasks through DiffusionGemma 26B-A4B (llama.cpp PR #24423, llama-diffusion-cli).

The model's own chat template renders the tools (Gemma 4 declarations); the reply's
<|tool_call>call:NAME{key:<|"|>v<|"|>}<tool_call|> blocks are parsed into the same shape the
llama-server judge reads. usage: dg_tool_bench.py MODEL.gguf LABEL RUNS [N_PREDICT]
"""
import json, re, subprocess, sys, time
from pathlib import Path
import jinja2
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
from tasks_common import TOOLS, SYSTEM, TASKS, judge

MODEL, LABEL, RUNS = sys.argv[1], sys.argv[2], int(sys.argv[3])
NPRED = int(sys.argv[4]) if len(sys.argv) > 4 else 512
CLI = str(HERE / "llama-upstream/build/bin/llama-diffusion-cli")

env = jinja2.Environment(trim_blocks=True, lstrip_blocks=True, extensions=["jinja2.ext.loopcontrols"])
env.globals["raise_exception"] = lambda m: (_ for _ in ()).throw(Exception(m))
env.filters["tojson"] = lambda x, **k: json.dumps(x, ensure_ascii=False)
TPL = env.from_string((HERE / "dg-tok/chat_template.jinja").read_text())
Q = '<|"|>'
CALL = re.compile(r"<\|tool_call>\s*call:([\w\-]+)(\{.*?\})\s*<tool_call\|>", re.S)


def gemma_args(body):
    """{key:<|"|>v<|"|>,n:3} -> dict. Strings first, so their contents are never rewritten."""
    parts, out, i = body.split(Q), [], 0
    for k, p in enumerate(parts):
        out.append(json.dumps(p) if k % 2 else re.sub(r"([{,]\s*)([A-Za-z_]\w*)\s*:", r'\1"\2":', p))
    return json.loads("".join(out))


def to_resp(text):
    calls = []
    for name, body in CALL.findall(text):
        try:
            calls.append({"function": {"name": name, "arguments": json.dumps(gemma_args(body))}})
        except Exception:
            calls.append({"function": {"name": name, "arguments": "{bad"}})
    content = CALL.sub("", text)
    if not calls and "<|tool_call>" in text:
        content = text
    return {"choices": [{"message": {"tool_calls": calls, "content": content}}]}


tally, rows, t0 = {}, [], time.time()
for run in range(RUNS):
    for i, prompt in enumerate(TASKS):
        msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]
        text_in = TPL.render(messages=msgs, tools=TOOLS, add_generation_prompt=True, bos_token="")
        t = time.time()
        p = subprocess.run([CLI, "-m", MODEL, "-ngl", "99", "-n", str(NPRED), "--temp", "1.0", "--seed", str(run * 100 + i),
                            "-c", "2048", "-ub", "256", "-b", "256", "-p", text_in], capture_output=True, text=True, timeout=900, env={**__import__("os").environ, "DIFFUSION_RAW_PROMPT": "1"})
        dt = time.time() - t
        log = p.stdout + p.stderr
        m = re.search(r"throughput: ([\d.]+) tok/s \((\d+) tok", log)
        tps, ntok = (float(m.group(1)), int(m.group(2))) if m else (None, None)
        # the reply is the text the CLI printed after the prompt
        reply = p.stdout.split(text_in[-60:])[-1] if text_in[-60:] in p.stdout else p.stdout
        verdict, note, c = judge(to_resp(reply), None if p.returncode == 0 else f"rc={p.returncode}", i)
        tally[verdict] = tally.get(verdict, 0) + 1
        rows.append({"run": run, "task": i, "verdict": verdict, "note": note, "call": c, "tokens": ntok, "tps": tps, "s": round(dt, 1),
                     "raw": reply[-700:]})
        print(f"{LABEL} run{run} task{i}: {verdict:9s} {ntok} tok {dt:5.1f}s tps={tps}  {note[:100]}", flush=True)
json.dump({"label": LABEL, "tally": tally, "rows": rows, "minutes": round((time.time() - t0) / 60, 1)},
          open(HERE / f"tools-{LABEL}.json", "w"), indent=1)
print(LABEL, "TALLY", json.dumps(tally), f"{(time.time() - t0) / 60:.1f} min")
