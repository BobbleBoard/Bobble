"""
Where the pipeline may WRITE while it works, and whether it may reach the web.

The scripts used to drop `raw_*.txt`, `spec_*.json`, `ops.json` and a photo
cache next to themselves. Fine for a bare testbed; wrong inside the app, where
this directory ships read-only in the signed bundle and is shared by every
conversation. Everything transient goes under `scratch_dir()` instead — the app
points it at its own cache; a bare run gets the system temp dir.

Offline is the DEFAULT. Bobble promises that nothing typed into it leaves the
Mac, and a hero slide fetching a stock photo over the network breaks that
promise for a texture the palette then paints over anyway. `PI_OFFICE_GEN_OFFLINE=0`
opts back in for the testbed.
"""
from __future__ import annotations

import os
import tempfile
from pathlib import Path


def scratch_dir() -> Path:
    raw = os.environ.get("PI_OFFICE_GEN_SCRATCH")
    p = Path(raw) if raw else Path(tempfile.gettempdir()) / "office-gen"
    p.mkdir(parents=True, exist_ok=True)
    return p


def offline() -> bool:
    return os.environ.get("PI_OFFICE_GEN_OFFLINE", "1") != "0"


def post_json(url: str, payload: dict, timeout: float = 600) -> dict:
    """POST to the LOCAL model server, bypassing any system proxy.

    MEASURED: with a proxy configured in macOS network settings, urllib routes
    127.0.0.1 through it and the request comes back "connection refused" while
    the server is demonstrably up — the same trap the gen workers hit. An opener
    with an empty ProxyHandler ignores the system settings entirely.
    """
    import json
    import urllib.error
    import urllib.request

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def send(body: dict) -> dict:
        req = urllib.request.Request(
            url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}
        )
        with opener.open(req, timeout=timeout) as r:
            return json.loads(r.read())

    # A SERVER THAT REFUSES THE REQUEST'S SHAPE, NOT ITS CONTENT. MEASURED 2026-11-08:
    # Nanbeige 4.2 3B on llama.cpp b11756 answered every office call "HTTP Error 400:
    # Bad Request" (Spark 4B on the same build took the same request), and the model
    # retried the same brief over and over, unaware nothing it changed could matter.
    # The JSON mode and the template switch are the parts a server can refuse for a
    # template it cannot constrain; without them the reply is still JSON-parsed (and
    # salvaged) by the caller. The server's own reason goes into the error at the end.
    tries = [payload]
    if "response_format" in payload:
        tries.append({k: v for k, v in payload.items() if k != "response_format"})
    if "chat_template_kwargs" in payload:
        tries.append({k: v for k, v in tries[-1].items() if k != "chat_template_kwargs"})
    last: Exception | None = None
    for body in tries:
        try:
            return send(body)
        except urllib.error.HTTPError as err:
            if err.code != 400:
                raise
            try:
                reason = err.read().decode("utf8", "replace")[:300]
            except Exception:  # noqa: BLE001
                reason = ""
            last = RuntimeError(f"the model server refused the request (HTTP 400): {reason or err.reason}")
    raise last  # type: ignore[misc]
