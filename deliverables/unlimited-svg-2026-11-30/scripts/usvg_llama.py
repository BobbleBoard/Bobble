"""Unlimited-SVG as a GGUF under the app's own llama-server (the way OmniSVG runs).

    python usvg_llama.py LLAMA_SERVER GGUF MMPROJ OUT_DIR IMAGE... [--tag TAG] [--max-new N] [--temp T]

One server for the batch (the app would start one per job, ~seconds). The
picture is prepared as the authors do (flattened onto white, padded square on
grey 127 at 2048) and sent with `<image> SVG:` as a raw /completion, greedy, with
the media marker pinned (LLAMA_MEDIA_MARKER) and the picture inside the prompt
object, where llama-server reads it. llama.cpp's DeepSeek-OCR preprocessor has
two global sizes, 1024 and 1280, picked by the picture's area: a 2048 square
goes in at 1280 (421 image tokens), not the 2048 (1,057) the model was made
for. Writes OUT_DIR/<name>.svg, <name>.raw.txt, results.jsonl.
"""
from __future__ import annotations

import base64
import io
import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from xml.etree import ElementTree

from PIL import Image, ImageOps

MARKER = "<__media__>"


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def prepared_b64(path: str) -> str:
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode in ("RGBA", "LA", "PA") or "transparency" in im.info:
            rgba = im.convert("RGBA")
            white = Image.new("RGB", rgba.size, (255, 255, 255))
            white.paste(rgba, mask=rgba.getchannel("A"))
            im = white
        im = ImageOps.pad(im.convert("RGB"), (2048, 2048), method=Image.Resampling.BICUBIC, color=(127, 127, 127))
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        return base64.b64encode(buf.getvalue()).decode()


def main() -> None:
    args = sys.argv[1:]
    tag = ""
    max_new = 30000
    if "--tag" in args:
        i = args.index("--tag"); tag = args[i + 1]; del args[i : i + 2]
    temp = 0.0
    if "--temp" in args:
        i = args.index("--temp"); temp = float(args[i + 1]); del args[i : i + 2]
    if "--max-new" in args:
        i = args.index("--max-new"); max_new = int(args[i + 1]); del args[i : i + 2]
    server, gguf, mmproj, out = args[0], args[1], args[2], Path(args[3])
    images = args[4:]
    out.mkdir(parents=True, exist_ok=True)
    port = free_port()
    log = open(out / "server.log", "w")
    t0 = time.time()
    proc = subprocess.Popen([server, "-m", gguf, "--mmproj", mmproj, "--host", "127.0.0.1", "--port", str(port),
                             "-c", "32768", "-ngl", "99", "--parallel", "1"],
                            stdout=log, stderr=subprocess.STDOUT, env={**os.environ, "LLAMA_MEDIA_MARKER": MARKER})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    base = f"http://127.0.0.1:{port}"
    try:
        for _ in range(600):
            try:
                with opener.open(f"{base}/health", timeout=2) as r:
                    if json.loads(r.read()).get("status") == "ok":
                        break
            except Exception:
                time.sleep(0.5)
        load_s = time.time() - t0
        for img in images:
            name = Path(img).stem + (f".{tag}" if tag else "")
            body = {"prompt": {"prompt_string": f"{MARKER} SVG:", "multimodal_data": [prepared_b64(img)]},
                    "n_predict": max_new, "repeat_penalty": 1.0, "seed": 7,
                    **({"temperature": temp, "top_k": 0, "top_p": 1.0, "min_p": 0.0} if temp > 0 else {"temperature": 0, "top_k": 1}),
                    "cache_prompt": False, "return_tokens": False}
            t1 = time.time()
            req = urllib.request.Request(f"{base}/completion", json.dumps(body).encode(), {"content-type": "application/json"})
            with opener.open(req, timeout=3600) as r:
                res = json.loads(r.read())
            secs = time.time() - t1
            text = res.get("content", "")
            (out / f"{name}.raw.txt").write_text(text, encoding="utf-8")
            m = re.search(r"<svg\b.*?</svg>", text, re.DOTALL)
            valid = False
            if m is not None:
                try:
                    ElementTree.fromstring(m.group())
                    valid = True
                except ElementTree.ParseError:
                    pass
                (out / f"{name}.svg").write_text(m.group(), encoding="utf-8")
            t = res.get("timings", {})
            row = {"image": Path(img).name, "name": name, "temp": temp, "quant": "Q8_0 + mmproj F16", "device": "metal (llama.cpp b10603)",
                   "prompt_tokens": t.get("prompt_n"), "tokens": t.get("predicted_n"),
                   "prefill_s": round(t.get("prompt_ms", 0) / 1000, 2), "tok_s": round(t.get("predicted_per_second", 0), 1),
                   "total_s": round(secs, 1), "stop": res.get("stop_type", ""), "svg_complete": m is not None,
                   "xml_valid": valid, "load_s": round(load_s, 1)}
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
