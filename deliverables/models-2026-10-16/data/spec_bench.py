import json, sys, time, urllib.request
urllib.request.install_opener(urllib.request.build_opener(urllib.request.ProxyHandler({})))
PORT = int(sys.argv[1]); LABEL = sys.argv[2]
P = {
 "code": "Write a Python function that parses an ISO-8601 duration string such as P3DT4H5M6S into total seconds. Handle weeks, days, hours, minutes and fractional seconds, raise ValueError on bad input, and include five pytest tests.",
 "prose": "In about 300 words, explain to a curious twelve-year-old why the sky is blue during the day and red at sunset.",
}
out = {}
for name, text in P.items():
    body = {"messages": [{"role": "user", "content": text}], "temperature": 0, "max_tokens": 900,
            "chat_template_kwargs": {"enable_thinking": False}}
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json"})
    t0 = time.time(); r = json.load(urllib.request.urlopen(req, timeout=600)); dt = time.time() - t0
    tm = r.get("timings", {})
    out[name] = {"decode_tps": round(tm.get("predicted_per_second", 0), 1), "tokens": tm.get("predicted_n"),
                 "prefill_tps": round(tm.get("prompt_per_second", 0), 1), "draft_n": tm.get("draft_n"),
                 "draft_accepted": tm.get("draft_n_accepted"), "wall_s": round(dt, 1)}
    open(f"{LABEL}-{name}.txt", "w").write(r["choices"][0]["message"].get("content") or "")
print(LABEL, json.dumps(out))
