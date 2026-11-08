"""post_json against a server that refuses the request's shape (2026-11-08: Nanbeige 4.2
3B on llama.cpp answered every office call HTTP 400). A local stand-in server refuses
JSON mode; the call must come back without it, and a refusal of everything must name
the server's reason."""
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from scratch import post_json  # noqa: E402

SEEN: list[dict] = []


class Refuses(BaseHTTPRequestHandler):
    refuse_all = False

    def do_POST(self):  # noqa: N802
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        SEEN.append(body)
        if self.refuse_all or "response_format" in body:
            self.send_response(400)
            self.end_headers()
            self.wfile.write(b'{"error":{"message":"Unable to generate parser for this template"}}')
            return
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps({"choices": [{"message": {"content": "{\"ok\": 1}"}}]}).encode())

    def log_message(self, *_):
        pass


def serve(refuse_all=False):
    Refuses.refuse_all = refuse_all
    srv = HTTPServer(("127.0.0.1", 0), Refuses)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def test_a_refused_json_mode_is_sent_again_without_it():
    SEEN.clear()
    srv = serve()
    try:
        out = post_json(f"http://127.0.0.1:{srv.server_port}/v1/chat/completions",
                        {"messages": [], "response_format": {"type": "json_object"},
                         "chat_template_kwargs": {"enable_thinking": False}})
    finally:
        srv.shutdown()
    assert out["choices"][0]["message"]["content"] == '{"ok": 1}'
    assert "response_format" in SEEN[0] and "response_format" not in SEEN[1]
    assert "chat_template_kwargs" in SEEN[1]


def test_a_refusal_of_every_shape_names_the_servers_reason():
    srv = serve(refuse_all=True)
    try:
        post_json(f"http://127.0.0.1:{srv.server_port}/v1/chat/completions",
                  {"messages": [], "response_format": {"type": "json_object"}})
        raise AssertionError("expected a refusal")
    except RuntimeError as err:
        assert "HTTP 400" in str(err) and "Unable to generate parser" in str(err)
    finally:
        srv.shutdown()
