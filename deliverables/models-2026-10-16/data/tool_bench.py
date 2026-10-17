"""Tool-call reliability against a llama-server, strict judge (tasks_common). usage: tool_bench.py PORT LABEL RUNS [KWARGS_JSON]"""
import json, sys, time, urllib.error, urllib.request
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from tasks_common import TOOLS, SYSTEM, TASKS, judge
urllib.request.install_opener(urllib.request.build_opener(urllib.request.ProxyHandler({})))
PORT, LABEL, RUNS = int(sys.argv[1]), sys.argv[2], int(sys.argv[3])
KW = json.loads(sys.argv[4]) if len(sys.argv) > 4 else {"reasoning_effort": "medium"}

def call(messages):
    body = {"messages": messages, "tools": TOOLS, "temperature": 1.0, "top_p": 0.95, "top_k": 20, "min_p": 0.05,
            "max_tokens": 6000, "chat_template_kwargs": KW}
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(req, timeout=900)), None
    except urllib.error.HTTPError as e:
        return None, f"HTTP {e.code}: {e.read()[:200]!r}"

tally, rows, t0 = {}, [], time.time()
for run in range(RUNS):
    for i, prompt in enumerate(TASKS):
        t = time.time()
        resp, err = call([{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}])
        verdict, note, c = judge(resp, err, i)
        toks = (resp or {}).get("usage", {}).get("completion_tokens")
        tally[verdict] = tally.get(verdict, 0) + 1
        rows.append({"run": run, "task": i, "verdict": verdict, "note": note, "call": c, "tokens": toks, "s": round(time.time() - t, 1)})
        print(f"{LABEL} run{run} task{i}: {verdict:9s} {toks} tok {time.time() - t:5.1f}s  {note[:110]}", flush=True)
json.dump({"label": LABEL, "tally": tally, "rows": rows, "minutes": round((time.time() - t0) / 60, 1)}, open(f"tools-{LABEL}.json", "w"), indent=1)
print(LABEL, "TALLY", json.dumps(tally), f"{(time.time() - t0) / 60:.1f} min")
