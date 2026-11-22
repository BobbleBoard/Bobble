"""The same requests against any OpenAI-compatible server, so engines sit side by side.

    python engine_speed.py --url http://HOST:PORT --label strata [--key-file F] [--reps 2] [--out results.jsonl]

Per request: time to first token (streamed), output tokens from the server's own usage (a
speculative engine streams several tokens per chunk, so chunks are not tokens), and decode
tok/s = output tokens / (end - first token). Three requests: prose, code (drafters differ on
code), and a ~14K-token prompt for prefill. Temperature 0 and 1.0 (drafting acceptance moves
with temperature). Thinking off.
"""
from __future__ import annotations

import argparse
import json
import time
import urllib.request
from pathlib import Path

OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

PROSE = 'Write a 400-word explanation of how a heat pump works, for a homeowner.'
CODE = ('Write a Python module that parses ISO-8601 durations like P1DT2H30M5S into seconds, '
        'with a docstring and pytest tests covering edge cases.')
LONG = ('Summarise the notes below in five bullet points.\n\n' +
        ' '.join(f'Note {i}: sensor {i % 17} reported moisture {i % 7}% at {i % 24}:00 and the hub '
                 f'forwarded the alert to the owner within {i % 9 + 1} seconds.' for i in range(520)))


def one(url: str, key: str | None, prompt: str, max_tokens: int, temp: float) -> dict:
    body = {'model': 'x', 'messages': [{'role': 'user', 'content': prompt}], 'max_tokens': max_tokens,
            'temperature': temp, 'stream': True, 'stream_options': {'include_usage': True},
            'chat_template_kwargs': {'enable_thinking': False}}
    headers = {'Content-Type': 'application/json'}
    if key:
        headers['Authorization'] = f'Bearer {key}'
    req = urllib.request.Request(url.rstrip('/') + '/v1/chat/completions', data=json.dumps(body).encode(),
                                 headers=headers)
    t0 = time.perf_counter()
    first = None
    usage = {}
    chunks = 0
    with OPENER.open(req, timeout=1800) as r:
        for raw in r:
            line = raw.decode('utf-8', 'replace').strip()
            if not line.startswith('data:') or line.endswith('[DONE]'):
                continue
            d = json.loads(line[5:])
            if d.get('usage'):
                usage = d['usage']
            for ch in d.get('choices') or []:
                delta = ch.get('delta') or {}
                if delta.get('content') or delta.get('reasoning_content'):
                    if first is None:
                        first = time.perf_counter()
                    chunks += 1
    end = time.perf_counter()
    out = usage.get('completion_tokens') or chunks
    return {'ttft': round((first or end) - t0, 2), 'out': out, 'prompt': usage.get('prompt_tokens'),
            'tps': round(out / max(1e-6, end - (first or t0)), 1), 'secs': round(end - t0, 1)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', required=True)
    ap.add_argument('--label', required=True)
    ap.add_argument('--key-file')
    ap.add_argument('--reps', type=int, default=2)
    ap.add_argument('--out', default='engine_speed.jsonl')
    a = ap.parse_args()
    key = Path(a.key_file).read_text().strip() if a.key_file else None
    one(a.url, key, 'Say hi.', 8, 0.0)  # warm
    for name, prompt, mt in (('prose', PROSE, 700), ('code', CODE, 900), ('long', LONG, 200)):
        for temp in (0.0, 1.0):
            for rep in range(a.reps):
                r = one(a.url, key, prompt, mt, temp)
                row = {'label': a.label, 'task': name, 'temp': temp, 'rep': rep, **r}
                print(json.dumps(row), flush=True)
                with open(a.out, 'a') as f:
                    f.write(json.dumps(row) + '\n')


if __name__ == '__main__':
    main()
