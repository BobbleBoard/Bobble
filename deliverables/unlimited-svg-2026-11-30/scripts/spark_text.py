"""The fast chat model writing an SVG by hand from a text prompt (what a text-only chat model does today).

    python spark_text.py LLAMA_SERVER GGUF OUT_DIR PROMPTS_JSON

Spark-X2.6 4B (Q6_K, the app's fast default) under the app's llama-server
build, one shot per prompt through /v1/chat/completions, thinking capped at
2,048 tokens, answer up to 8,192. PROMPTS_JSON: [{id, text}]. Writes
OUT_DIR/<id>.svg, <id>.raw.txt and results.jsonl (tokens, tok/s, seconds).
"""
from __future__ import annotations

import json
import re
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from xml.etree import ElementTree

ASK = "Draw this as an SVG: {text} Reply with only the SVG code, starting with <svg and ending with </svg>."


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def post(url: str, body: dict, timeout: float) -> dict:
    req = urllib.request.Request(url, json.dumps(body).encode(), {"content-type": "application/json"})
    # A direct loopback call: no proxy (urllib would route 127.0.0.1 through one).
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req, timeout=timeout) as r:
        return json.loads(r.read())


def main() -> None:
    server, gguf, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    prompts = json.loads(Path(sys.argv[4]).read_text())
    out.mkdir(parents=True, exist_ok=True)
    port = free_port()
    proc = subprocess.Popen([server, "-m", gguf, "--host", "127.0.0.1", "--port", str(port), "-c", "16384",
                             "-ngl", "99", "--parallel", "1", "--reasoning-budget", "2048"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}"
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for _ in range(240):
            try:
                with opener.open(f"{base}/health", timeout=2) as r:
                    if json.loads(r.read()).get("status") == "ok":
                        break
            except Exception:
                time.sleep(0.5)
        for p in prompts:
            t0 = time.time()
            res = post(f"{base}/v1/chat/completions", {
                "messages": [{"role": "user", "content": ASK.format(text=p["text"])}],
                "max_tokens": 10240, "temperature": 0.6, "top_p": 0.95, "seed": 7,
            }, timeout=1800)
            secs = time.time() - t0
            text = res["choices"][0]["message"].get("content") or ""
            (out / f"{p['id']}.raw.txt").write_text(text, encoding="utf-8")
            m = re.search(r"<svg\b.*?</svg>", text, re.DOTALL)
            valid = False
            if m is not None:
                try:
                    ElementTree.fromstring(m.group())
                    valid = True
                except ElementTree.ParseError:
                    pass
                (out / f"{p['id']}.svg").write_text(m.group(), encoding="utf-8")
            t = res.get("timings", {})
            row = {"name": p["id"], "model": "Spark-X2.6-4B", "quant": "Q6_K", "tokens": res["usage"]["completion_tokens"],
                   "tok_s": round(t.get("predicted_per_second", 0.0), 1), "total_s": round(secs, 1),
                   "svg_complete": m is not None, "xml_valid": valid}
            with (out / "results.jsonl").open("a") as f:
                f.write(json.dumps(row) + "\n")
            print(json.dumps(row), flush=True)
    finally:
        proc.terminate()
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    main()
