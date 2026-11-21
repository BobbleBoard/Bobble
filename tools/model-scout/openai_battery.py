"""The same task range as sensenova_bench.py, against any OpenAI-compatible server
(llama-server for Spark), so the numbers sit side by side.

    python openai_battery.py --url http://127.0.0.1:8099 --out <dir> [--set easy|hard|all]

Checks and prompts are imported from sensenova_bench.py; tok/s come from the server's
own `timings` (llama-server) when present.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import sensenova_bench as sb  # noqa: E402

# urllib would send 127.0.0.1 through a configured proxy (local-bench trap): no proxies.
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def ask(url: str, prompt: str, think: bool, max_tokens: int, tools=None, temp: float = 0.0) -> dict:
    body = {'messages': [{'role': 'user', 'content': prompt}], 'max_tokens': max_tokens, 'temperature': temp,
            'top_p': 0.95 if temp > 0 else 1.0, 'chat_template_kwargs': {'enable_thinking': think}}
    if tools:
        body['tools'] = tools
    req = urllib.request.Request(url + '/v1/chat/completions', data=json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json'})
    t0 = time.perf_counter()
    with OPENER.open(req, timeout=3600) as r:
        res = json.load(r)
    secs = time.perf_counter() - t0
    msg = res['choices'][0]['message']
    tm = res.get('timings') or {}
    text = msg.get('content') or ''
    if msg.get('tool_calls'):
        text += '\n' + json.dumps(msg['tool_calls'])
    return {
        'text': text, 'reasoning': msg.get('reasoning_content') or '', 'secs': round(secs, 2),
        'prompt_tokens': res['usage']['prompt_tokens'], 'gen_tokens': res['usage']['completion_tokens'],
        'prompt_tps': round(tm.get('prompt_per_second', 0), 1), 'gen_tps': round(tm.get('predicted_per_second', 0), 1),
        'finish': res['choices'][0].get('finish_reason'),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--set', default='all', choices=['easy', 'hard', 'all'])
    ap.add_argument('--only', default='', help='comma-separated task names; appends to quality.jsonl')
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    tasks = sb.HARD if a.set == 'hard' else sb.TASKS + sb.HARD if a.set == 'all' else sb.TASKS
    if a.only:
        tasks = [t for t in tasks if t[0] in a.only.split(',')]
    else:
        (out / 'quality.jsonl').unlink(missing_ok=True)
    for name, prompt, think, check, max_tokens in tasks:
        if name == 'needle':
            prompt = sb.needle_prompt(None)
        try:
            r = ask(a.url, prompt, think, max_tokens, tools=sb.TOOLS if name == 'tool-call' else None,
                    temp=0.6 if think else 0.0)
        except Exception as e:  # one refused request is that task's failure, not the run's end
            print(name, 'ERROR', str(e)[:160], flush=True)
            with open(out / 'quality.jsonl', 'a') as f:
                f.write(json.dumps({'task': name, 'thinking': think, 'pass': False, 'error': str(e)[:400]}) + '\n')
            continue
        ans = sb.answer_of(r['text'])
        (out / 'raw').mkdir(exist_ok=True)
        (out / 'raw' / f'{name}.txt').write_text(r['reasoning'] + '\n</think>\n' + r['text'])
        verdict = None
        if check is not None:
            verdict = bool(sb.re.search(check, ans, sb.re.I | sb.re.M))
        for task, fname, tests in (('code', 'parse_duration.py', sb.CODE_TESTS), ('code-hard', 'calc.py', sb.CALC_TESTS)):
            if name == task:
                code = sb.block(ans, 'python')
                verdict = False
                if code:
                    (out / fname).write_text(code + '\n' + tests)
                    pr = subprocess.run([sys.executable, str(out / fname)], capture_output=True, text=True, timeout=30)
                    verdict = 'ALL PASS' in pr.stdout
                    r['test_output'] = (pr.stdout + pr.stderr)[-400:]
        if name == 'constraint':
            verdict = sb.constraint_ok(ans)
        if name in ('page', 'page-direct'):
            html = sb.block(ans, 'html')
            if html:
                (out / f'{name}.html').write_text(html)
            verdict = html is not None
        if name == 'svg':
            svg = sb.block(ans, 'svg') or sb.block(ans, 'xml')
            if svg:
                (out / 'drawing.svg').write_text(svg)
            verdict = svg is not None
        row = {'task': name, 'thinking': think, 'pass': verdict, **{k: r[k] for k in r if k not in ('text', 'reasoning')},
               'answer': ans[:4000], 'thinking_chars': len(r['reasoning'])}
        print(name, 'pass' if verdict else 'FAIL' if verdict is False else '-',
              f"{r['gen_tokens']} tok {r['secs']}s {r['gen_tps']} tok/s", flush=True)
        with open(out / 'quality.jsonl', 'a') as f:
            f.write(json.dumps(row) + '\n')


if __name__ == '__main__':
    main()
