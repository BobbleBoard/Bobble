"""Multi-turn agent loop: real tools in a throwaway sandbox, graded on the final files.

Backends:
  server PORT      an OpenAI-compatible llama-server (--jinja), tools via the API
  dgmlx  MODEL_DIR DiffusionGemma through mlx-vlm, the model's own template, <|tool_call> parsing

usage: agent_loop.py BACKEND TARGET LABEL RUNS [TEMP]
bash is limited to an allowlist of read/run commands inside the sandbox, 10 s timeout, no shell operators
that write outside it. Every task gets 8 model turns at most.
"""
import json, os, re, shlex, shutil, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path

HERE = Path(__file__).parent; sys.path.insert(0, str(HERE))
from tasks_common import TOOLS

BACKEND, TARGET, LABEL, RUNS = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
TEMP = float(sys.argv[5]) if len(sys.argv) > 5 else 1.0
SYSTEM = ("You are a coding agent working in the user's project folder (the current directory). Use the tools to act. "
          "When the task is done, reply with a short final answer and no tool call.")
ALLOW = {"python3", "python", "ls", "cat", "grep", "wc", "head", "tail", "echo", "find", "sort", "uniq", "awk", "cut", "pwd", "diff"}

CSV = "id,status,ms\n" + "\n".join(f"{i},{s},{100 + i * 7}" for i, s in enumerate(
    ["ok", "failed", "ok", "ok", "failed", "timeout", "ok", "failed", "ok", "ok", "ok", "failed", "timeout", "ok", "failed", "ok", "ok", "failed", "ok", "ok"], 1)) + "\n"
TASKS = [
    {"name": "fizz", "prompt": "Create fizz.py that prints FizzBuzz for the numbers 1 to 15, one per line, run it, and tell me what the last line it printed is.",
     "files": {}, "check": "fizz"},
    {"name": "bugfix", "prompt": "The tests in test_calc.py fail. Find the bug in calc.py, fix it, and run the tests to confirm they pass.",
     "files": {"calc.py": "def add(a, b):\n    return a - b\n\n\ndef mul(a, b):\n    return a * b\n",
               "test_calc.py": "from calc import add, mul\n\nassert add(2, 3) == 5, 'add is wrong'\nassert mul(4, 5) == 20, 'mul is wrong'\nprint('all tests passed')\n"},
     "check": "bugfix"},
    {"name": "count", "prompt": "Count how many rows in data.csv have the status failed, and write just that number to result.txt.",
     "files": {"data.csv": CSV}, "check": "count"},
]
FIZZ = "\n".join("FizzBuzz" if n % 15 == 0 else "Fizz" if n % 3 == 0 else "Buzz" if n % 5 == 0 else str(n) for n in range(1, 16))


def grade(task, box, final):
    if task["check"] == "fizz":
        f = box / "fizz.py"
        if not f.exists(): return False, "no fizz.py"
        out = subprocess.run(["python3", "fizz.py"], cwd=box, capture_output=True, text=True, timeout=10).stdout.strip()
        if out != FIZZ: return False, f"wrong output: {out[-60:]!r}"
        return ("FizzBuzz" in (final or "")), "ran right; final answer " + ("names FizzBuzz" if "FizzBuzz" in (final or "") else "misses FizzBuzz")
    if task["check"] == "bugfix":
        r = subprocess.run(["python3", "test_calc.py"], cwd=box, capture_output=True, text=True, timeout=10)
        tests_ok = r.returncode == 0 and "all tests passed" in r.stdout
        intact = (box / "test_calc.py").read_text() == task["files"]["test_calc.py"]
        return tests_ok and intact, ("tests pass" if tests_ok else "tests fail") + ("" if intact else " (test file changed!)")
    if task["check"] == "count":
        f = box / "result.txt"
        if not f.exists(): return False, "no result.txt"
        v = f.read_text().strip()
        return v == "6", f"result.txt = {v!r} (want 6)"


def run_tool(name, args, box):
    try:
        if name == "read":
            p = (box / args["path"]).resolve()
            if box not in p.parents and p != box: return "error: outside the project folder"
            return p.read_text()[:4000] if p.exists() else f"error: {args['path']} does not exist"
        if name == "write":
            p = (box / args["path"]).resolve()
            if box not in p.parents: return "error: outside the project folder"
            p.parent.mkdir(parents=True, exist_ok=True); p.write_text(args["content"]); return f"Wrote {args['path']} ({len(args['content'])} bytes)"
        if name == "edit":
            p = (box / args["path"]).resolve()
            if not p.exists(): return f"error: {args['path']} does not exist"
            t = p.read_text()
            if args["old_text"] not in t: return "error: old_text not found in the file"
            p.write_text(t.replace(args["old_text"], args["new_text"], 1)); return f"Edited {args['path']}"
        if name == "bash":
            cmd = args["command"]
            if re.search(r"[;&`$]|\|\||>|<|\.\.", cmd.replace("2>&1", "")):
                parts = [cmd]
            else:
                parts = [c.strip() for c in cmd.split("|")]
            for part in parts:
                w = shlex.split(part)[0] if part.strip() else ""
                if w not in ALLOW or re.search(r"[;&`$>]|\.\.", part.replace("2>&1", "")):
                    return f"error: command not allowed in this test sandbox: {cmd[:80]}"
            r = subprocess.run(cmd, shell=True, cwd=box, capture_output=True, text=True, timeout=10, env={"PATH": "/usr/bin:/bin:/opt/homebrew/bin", "HOME": str(box)})
            return ((r.stdout + r.stderr)[-3000:] or "(no output)") + ("" if r.returncode == 0 else f"\n[exit code {r.returncode}]")
        return f"error: unknown tool {name}"
    except Exception as e:
        return f"error: {type(e).__name__}: {e}"


# ---------- backends: each returns (text, [ (id, name, args) ], malformed:bool) ----------
if BACKEND == "server":
    urllib.request.install_opener(urllib.request.build_opener(urllib.request.ProxyHandler({})))

    def step(messages):
        body = {"messages": messages, "tools": TOOLS, "temperature": TEMP, "top_p": 0.95, "top_k": 20, "min_p": 0.05,
                "max_tokens": 6000, "chat_template_kwargs": {"reasoning_effort": "medium"}}
        req = urllib.request.Request(f"http://127.0.0.1:{TARGET}/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            r = json.load(urllib.request.urlopen(req, timeout=900))
        except Exception as e:
            return "", [], True, None
        m = r["choices"][0]["message"]; calls = []
        bad = False
        for c in m.get("tool_calls") or []:
            try: calls.append((c.get("id") or f"c{len(calls)}", c["function"]["name"], json.loads(c["function"]["arguments"] or "{}")))
            except Exception: bad = True
        return m.get("content") or "", calls, bad, m

    def add_assistant(messages, text, calls, raw):
        messages.append({"role": "assistant", "content": text or "", "tool_calls": [
            {"id": i, "type": "function", "function": {"name": n, "arguments": json.dumps(a)}} for i, n, a in calls]} if calls else {"role": "assistant", "content": text or ""})

    def add_result(messages, cid, name, result):
        messages.append({"role": "tool", "tool_call_id": cid, "name": name, "content": result})
else:
    import mlx.core as mx
    from mlx_vlm import load
    model, processor = load(str(Path(TARGET).resolve())); tok = getattr(processor, "tokenizer", processor)
    Q = '<|"|>'; CALL = re.compile(r"<\|tool_call>\s*call:([\w\-]+)(\{.*?\})\s*<tool_call\|>", re.S)

    def gemma_args(body):
        parts, out = body.split(Q), []
        for k, p in enumerate(parts):
            out.append(json.dumps(p) if k % 2 else re.sub(r"([{,]\s*)([A-Za-z_]\w*)\s*:", r'\1"\2":', p))
        return json.loads("".join(out))

    def step(messages):
        s = tok.apply_chat_template(messages, tools=TOOLS, add_generation_prompt=True, tokenize=False)
        ids = mx.array([tok.encode(s, add_special_tokens=False)])
        out = model.generate(ids, temperature=TEMP, gen_length=1024, tokenizer=tok, processor=processor); mx.eval(out)
        text = tok.decode(out.tolist()[0])
        calls, bad = [], False
        for k, (n, b) in enumerate(CALL.findall(text)):
            try: calls.append((f"c{k}", n, gemma_args(b)))
            except Exception: bad = True
        if not calls and "<|tool_call>" in text: bad = True
        final = re.sub(r"<\|channel>.*?<channel\|>", "", CALL.sub("", text), flags=re.S)
        final = re.sub(r"<[|/]?[a-z_]+\|?>", "", final).strip()
        return final, calls, bad, None

    def add_assistant(messages, text, calls, raw):
        messages.append({"role": "assistant", "content": text or "", "tool_calls": [
            {"id": i, "type": "function", "function": {"name": n, "arguments": a}} for i, n, a in calls]} if calls else {"role": "assistant", "content": text or ""})

    def add_result(messages, cid, name, result):
        messages.append({"role": "tool", "tool_call_id": cid, "name": name, "content": result})

results, t_all = [], time.time()
for run in range(RUNS):
    for task in TASKS:
        box = Path(tempfile.mkdtemp(prefix=f"agent-{task['name']}-")).resolve()
        for f, c in task["files"].items(): (box / f).write_text(c)
        messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": task["prompt"]}]
        t0 = time.time(); turns = malformed = calls_n = 0; final = None; trace = []
        while turns < 8:
            turns += 1
            text, calls, bad, raw = step(messages)
            malformed += int(bad)
            if not calls:
                final = text; trace.append(("final", text[:120])); break
            add_assistant(messages, text, calls, raw)
            for cid, name, args in calls:
                calls_n += 1
                res = run_tool(name, args, box); add_result(messages, cid, name, res)
                trace.append((name, json.dumps(args)[:100], res[:80]))
        ok, why = grade(task, box, final)
        dt = time.time() - t0
        results.append({"run": run, "task": task["name"], "ok": ok, "why": why, "turns": turns, "tool_calls": calls_n, "malformed": malformed, "s": round(dt, 1), "final": (final or "")[:200], "trace": trace})
        print(f"{LABEL} run{run} {task['name']:7s}: {'PASS' if ok else 'FAIL'} {dt:6.1f}s turns={turns} calls={calls_n} malformed={malformed}  {why}", flush=True)
        shutil.rmtree(box, ignore_errors=True)
passed = sum(r["ok"] for r in results)
json.dump({"label": LABEL, "passed": passed, "total": len(results), "minutes": round((time.time() - t_all) / 60, 1), "results": results}, open(HERE / f"agent-{LABEL}.json", "w"), indent=1)
print(LABEL, f"PASSED {passed}/{len(results)}", f"{(time.time() - t_all) / 60:.1f} min", f"malformed {sum(r['malformed'] for r in results)}")
