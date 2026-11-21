"""SenseNova-Loop-9B on this Mac: speed (prefill, decode, concurrency, memory) and a quick
range of tasks, through mlx-lm with the NetProjects port (reviewed: pure model code).

The user (2026-11-17): "get the max speed numbers you can on this however it's possible
and check how good and fast this is, I have high hopes for this one on a range of tasks."

    python sensenova_bench.py --model <dir> --out <dir> [--skip-quality] [--skip-speed]

Writes speed.json, quality.jsonl (each task's prompt, output, timing, and the check's
verdict) and the made files (page.html, drawing.svg) for a look.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

try:  # only the MLX path needs these; openai_battery.py reuses the tasks on any machine
    import mlx.core as mx
    from mlx_lm import batch_generate, load, stream_generate
    from mlx_lm.sample_utils import make_sampler
except ImportError:
    mx = batch_generate = load = stream_generate = make_sampler = None

# The repo whose markdown is the long prompts' filler. On another machine set
# BOBBLE_REPO to a checkout: never let it fall back to a folder that is not the repo.
REPO = Path(os.environ.get('BOBBLE_REPO') or Path(__file__).resolve().parents[2])
if not (REPO / 'pnpm-workspace.yaml').exists():
    raise SystemExit(f'{REPO} is not the repo checkout; set BOBBLE_REPO')
# Words of filler in the needle prompt: 22000 is ~38K tokens; 15000 fits a 32K window.
NEEDLE_WORDS = int(os.environ.get('NEEDLE_WORDS', '22000'))


def filler_words() -> list[str]:
    """Real prose for the long prompts: the repo's own markdown."""
    text = ' '.join(p.read_text(errors='ignore') for p in sorted(REPO.glob('*.md')) + sorted((REPO / 'docs').rglob('*.md')))
    return text.split()


def chat(tok, user: str, think: bool, tools=None) -> str:
    kw = {'tools': tools} if tools else {}
    return tok.apply_chat_template([{'role': 'user', 'content': user}], add_generation_prompt=True,
                                   tokenize=False, enable_thinking=think, **kw)


def run(model, tok, prompt: str, max_tokens: int, temp: float = 0.0):
    sampler = make_sampler(temp=temp, top_p=0.95 if temp > 0 else 1.0)
    text, last = '', None
    t0 = time.perf_counter()
    first = None
    for r in stream_generate(model, tok, prompt, max_tokens=max_tokens, sampler=sampler):
        if first is None:
            first = time.perf_counter() - t0
        text += r.text
        last = r
    return {
        'text': text,
        'secs': round(time.perf_counter() - t0, 2),
        'ttft': round(first or 0, 2),
        'prompt_tokens': last.prompt_tokens,
        'prompt_tps': round(last.prompt_tps, 1),
        'gen_tokens': last.generation_tokens,
        'gen_tps': round(last.generation_tps, 1),
        'peak_gb': round(last.peak_memory, 2),
        'finish': last.finish_reason,
    }


def speed(model, tok) -> dict:
    out: dict = {'prefill': [], 'decode': [], 'batch': []}
    words = filler_words()
    words = (words * (1 + 40000 // max(1, len(words))))
    run(model, tok, chat(tok, 'Say hi.', False), 8)  # warm-up (compile, caches)
    for n in (512, 2048, 8192, 32768):
        # About n tokens of real prose, then one question about it.
        body = ' '.join(words[: int(n * 0.75)])
        p = chat(tok, body + '\n\nIn one sentence, what is this text about?', False)
        r = run(model, tok, p, 32)
        out['prefill'].append({k: r[k] for k in ('prompt_tokens', 'prompt_tps', 'ttft', 'peak_gb')})
        print('prefill', out['prefill'][-1], flush=True)
        mx.clear_cache()
    for think in (False, True):
        p = chat(tok, 'Write a 300-word story about a lighthouse keeper who finds a message in a bottle.', think)
        r = run(model, tok, p, 400)
        out['decode'].append({'thinking': think, **{k: r[k] for k in ('gen_tokens', 'gen_tps', 'peak_gb')}})
        print('decode', out['decode'][-1], flush=True)
    stories = ['a lighthouse keeper', 'a night-shift baker', 'a lost robot', 'a city fox', 'a retired astronaut', 'a beekeeper']
    for b in (1, 2, 3, 4, 6):
        prompts = [tok.apply_chat_template([{'role': 'user', 'content': f'Write a 250-word story about {s}.'}],
                                           add_generation_prompt=True, enable_thinking=False) for s in stories[:b]]
        t0 = time.perf_counter()
        res = batch_generate(model, tok, prompts, max_tokens=300, verbose=False)
        dt = time.perf_counter() - t0
        n = sum(len(tok.encode(t)) for t in res.texts)
        out['batch'].append({'streams': b, 'tokens': n, 'secs': round(dt, 2), 'aggregate_tps': round(n / dt, 1),
                             'per_stream_tps': round(n / dt / b, 1), 'peak_gb': round(mx.get_peak_memory() / 1e9, 2)})
        print('batch', out['batch'][-1], flush=True)
        mx.clear_cache()
    return out


# ---- a range of tasks, each with a check where one exists --------------------

TOOLS = [{'type': 'function', 'function': {
    'name': 'get_weather', 'description': 'Current weather for a city.',
    'parameters': {'type': 'object', 'properties': {'city': {'type': 'string'}, 'unit': {'type': 'string', 'enum': ['c', 'f']}},
                   'required': ['city']}}}]

TASKS = [
    ('knowledge', 'Which element has the chemical symbol W, and what is its melting point roughly in °C?', False, r'tungsten', 300),
    ('reasoning', 'A bat and a ball cost $1.10 in total. The bat costs $1.00 more than the ball. How much does the ball cost? Answer with the amount.', True, r'0?\.05|5 cents|five cents', 4000),
    ('reasoning-2', 'Tom is taller than Ana. Ana is taller than Lee. Lee is taller than Kim. Who is the second shortest?', True, r'\bLee\b', 4000),
    ('math', 'A shop raises a price by 20% and then cuts the new price by 20%. If the original price was $50, what is the final price? Give just the number.', True, r'\b48\b', 4000),
    ('format', 'Give exactly three bullet points on why sleep matters. Nothing else.', False, r'^\s*(?:[-*•][^\n]*\n+\s*){2}[-*•][^\n]*\s*$', 300),
    ('json', 'Reply with only a JSON object with keys "city" and "country" for where the Colosseum is. No other text.', False, r'^\s*(?:```(?:json)?\s*)?\{\s*"city"\s*:\s*"Rome"\s*,\s*"country"\s*:\s*"Italy"\s*\}\s*(?:```)?\s*$', 200),
    ('tool-call', "What's the weather in Lisbon right now, in Celsius?", False, r'get_weather', 400),
    ('code', 'Write a Python function parse_duration(s) that turns strings like "1h30m", "45s", "2h", "1h2m3s" into total seconds (int), and raises ValueError on anything else, including an empty string. Only the code, in one ```python block.', True, None, 6000),
    ('writing', 'Write a two-sentence apology to a customer whose order arrived three days late, offering a 15% discount on their next order.', False, r'sorry|apologi', 300),
    ('page', 'Make a complete single-file landing page (HTML with CSS in a <style> tag, no external files) for Tidewell, a smart water-leak sensor for homes: what it does, how it works in three steps, and a pre-order button. Make it look genuinely well designed, not generic. Only the HTML, in one ```html block.', True, None, 12000),
    ('svg', 'Draw a bicycle as a clean, flat SVG illustration (viewBox 0 0 400 260). Only the SVG, in one ```svg block.', True, None, 8000),
]

# Harder: these separate models that all pass the set above.
HARD = [
    ('math-hard', 'Find the number of ordered pairs of positive integers (a, b) such that a + b = 1000 and neither a nor b has a zero digit. End with the answer on its own line.', True, r'\b738\b', 16000),
    ('code-hard', 'Write a Python function calc(expr) that evaluates an arithmetic expression string with integers, + - * /, unary minus, and parentheses, with the usual precedence; / is true division. Do not use eval, exec or ast. Raise ValueError for malformed input (unbalanced parentheses, a dangling operator, empty input). Only the code, in one ```python block.', True, None, 16000),
    ('constraint', 'Write a four-line poem about rain in which every line starts with the letter S and the last word of every line rhymes with "day". Only the poem.', True, None, 4000),
    ('needle', None, False, r'MARIGOLD-4471', 64),
    ('page-direct', TASKS[9][1], False, None, 12000),
]

CALC_TESTS = '''
import math
cases = {"1+2*3": 7, "(1+2)*3": 9, "-3+5": 2, "2*-3": -6, "-(2+3)*2": -10, "10/4": 2.5, "2-3-4": -5, "8/2/2": 2, "  7 * ( 2 + 1 ) ": 21, "--4": 4}
for e, want in cases.items():
    got = calc(e)
    assert math.isclose(got, want), (e, got, want)
for bad in ["", "1+", "(1+2", "1+2)", "*3", "2**", "()"]:
    try:
        calc(bad)
    except ValueError:
        pass
    except ZeroDivisionError:
        raise AssertionError("wrong error for " + repr(bad))
    else:
        raise AssertionError("no ValueError for " + repr(bad))
print("ALL PASS")
'''


def needle_prompt(tok) -> str:
    words = filler_words()
    words = (words * (1 + 30000 // max(1, len(words))))[:NEEDLE_WORDS]
    words.insert(len(words) * 2 // 3, 'The pass code for the archive room is MARIGOLD-4471.')
    return ' '.join(words) + '\n\nWhat is the pass code for the archive room? Reply with the code only.'


def constraint_ok(ans: str) -> bool:
    lines = [ln.strip() for ln in ans.strip().splitlines() if ln.strip()]
    if len(lines) != 4 or not all(ln.lstrip('*_\"\'').upper().startswith('S') for ln in lines):
        return False
    rhymes = ('ay', 'ey', 'eigh', 'ae')
    return all(re.sub(r'[^a-z]', '', ln.split()[-1].lower()).endswith(rhymes) for ln in lines)


CODE_TESTS = '''
cases = {"1h30m": 5400, "45s": 45, "2h": 7200, "1h2m3s": 3723, "10m": 600}
for s, want in cases.items():
    got = parse_duration(s)
    assert got == want, (s, got, want)
for bad in ["", "abc", "1x", "h1", "1h1h"]:
    try:
        parse_duration(bad)
    except ValueError:
        pass
    else:
        raise AssertionError("no ValueError for " + repr(bad))
print("ALL PASS")
'''


def answer_of(text: str) -> str:
    """The reply after any thinking."""
    return text.split('</think>')[-1].strip()


def block(text: str, lang: str) -> str | None:
    m = re.search(r'```' + lang + r'\s*\n(.*?)```', text, re.S)
    return m.group(1) if m else None


ONLY: set[str] = set()
MAX_TOKENS = 0


def quality(model, tok, out: Path, tasks=None) -> None:
    rows = []
    for name, prompt, think, check, max_tokens in tasks or TASKS:
        if ONLY and name not in ONLY:
            continue
        max_tokens = MAX_TOKENS or max_tokens
        if name == 'needle':
            prompt = needle_prompt(tok)
        p = chat(tok, prompt, think, tools=TOOLS if name == 'tool-call' else None)
        r = run(model, tok, p, max_tokens, temp=0.6 if think else 0.0)
        ans = answer_of(r['text'])
        (out / 'raw').mkdir(exist_ok=True)
        (out / 'raw' / f'{name}.txt').write_text(r['text'])
        verdict = None
        if check is not None:
            verdict = bool(re.search(check, ans, re.I | re.M))
        if name == 'code':
            code = block(ans, 'python')
            if code:
                (out / 'parse_duration.py').write_text(code + '\n' + CODE_TESTS)
                pr = subprocess.run([sys.executable, str(out / 'parse_duration.py')], capture_output=True, text=True, timeout=30)
                verdict = 'ALL PASS' in pr.stdout
                r['test_output'] = (pr.stdout + pr.stderr)[-400:]
            else:
                verdict = False
        if name == 'code-hard':
            code = block(ans, 'python')
            verdict = False
            if code:
                (out / 'calc.py').write_text(code + '\n' + CALC_TESTS)
                pr = subprocess.run([sys.executable, str(out / 'calc.py')], capture_output=True, text=True, timeout=30)
                verdict = 'ALL PASS' in pr.stdout
                r['test_output'] = (pr.stdout + pr.stderr)[-400:]
        if name == 'constraint':
            verdict = constraint_ok(ans)
        if name in ('page', 'page-direct'):
            html = block(ans, 'html')
            if html:
                (out / f'{name}.html').write_text(html)
            verdict = html is not None
        if name == 'svg':
            svg = block(ans, 'svg') or block(ans, 'xml')
            if svg:
                (out / 'drawing.svg').write_text(svg)
            verdict = svg is not None
        row = {'task': name, 'thinking': think, 'pass': verdict, **{k: r[k] for k in r if k != 'text'},
               'answer': ans[:4000], 'thinking_chars': len(r['text']) - len(ans)}
        if name == 'needle':
            row['answer'] = ans[:200]
        rows.append(row)
        print(name, 'pass' if verdict else 'FAIL' if verdict is False else '-', f"{r['gen_tokens']} tok {r['secs']}s {r['gen_tps']} tok/s", flush=True)
        with open(out / 'quality.jsonl', 'a') as f:
            f.write(json.dumps(row) + '\n')
        mx.clear_cache()


def kl_vs_default(model, tok, path: str) -> dict:
    """Next-token distributions with the current plan against the config's own (2 loops), on real prose."""
    inner = model.language_model.model
    execution_plan = type(inner).__init__.__globals__['execution_plan']
    cfg = json.loads((Path(path) / 'config.json').read_text())
    default = execution_plan(len(inner.layers), cfg['loop_settings'], cfg.get('mhc') or {})
    mine = inner.plan
    words = filler_words()
    same = n = 0
    kl_sum = 0.0
    for i in range(8):
        ids = mx.array(tok.encode(' '.join(words[i * 900:(i + 1) * 900]))[:512])[None]
        logp = []
        for plan in (default, mine):
            inner.plan = plan
            lg = model(ids).astype(mx.float32)
            logp.append(lg - mx.logsumexp(lg, axis=-1, keepdims=True))
        inner.plan = mine
        p, q = logp
        kl = (mx.exp(p) * (p - q)).sum(-1)
        same += int((p.argmax(-1) == q.argmax(-1)).sum().item())
        kl_sum += float(kl.sum().item())
        n += ids.shape[1]
        mx.clear_cache()
    return {'positions': n, 'same_top1': round(same / n, 4), 'mean_kl': round(kl_sum / n, 4), 'passes': len(mine), 'default_passes': len(default)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--skip-speed', action='store_true')
    ap.add_argument('--skip-quality', action='store_true')
    ap.add_argument('--set', default='easy', choices=['easy', 'hard', 'all'])
    ap.add_argument('--only', default='', help='comma-separated task names')
    ap.add_argument('--max-tokens', type=int, default=0, help='override every task budget')
    ap.add_argument('--kl', action='store_true', help='top-1 agreement and KL of this loop count against the default (2)')
    ap.add_argument('--loops', type=int, default=0, help='override the looped block count (default: the config, 2)')
    a = ap.parse_args()
    global ONLY, MAX_TOKENS
    ONLY = set(filter(None, a.only.split(',')))
    MAX_TOKENS = a.max_tokens
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.perf_counter()
    model, tok = load(a.model, trust_remote_code=True)
    if a.loops:
        # The looped block's repeat count is only a plan over shared weights (SenseNova's loop-scaling study ran 1-4).
        inner = model.language_model.model
        execution_plan = type(inner).__init__.__globals__['execution_plan']  # the port's module is not in sys.modules
        cfg = json.loads((Path(a.model) / 'config.json').read_text())
        loop = dict(cfg['loop_settings'], eval_count=a.loops, counts=[a.loops])
        inner.plan = execution_plan(len(inner.layers), loop, cfg.get('mhc') or {})
        print('loops', a.loops, 'layer passes', len(inner.plan), flush=True)
    print(f'loaded in {time.perf_counter() - t0:.1f}s, {mx.get_active_memory() / 1e9:.2f} GB', flush=True)
    if not a.skip_speed:
        s = speed(model, tok)
        s['load_secs'] = round(time.perf_counter() - t0, 1)
        (out / 'speed.json').write_text(json.dumps(s, indent=1))
    if a.kl:
        (out / 'kl.json').write_text(json.dumps(kl_vs_default(model, tok, a.model), indent=1))
    if not a.skip_quality:
        if not ONLY:
            (out / 'quality.jsonl').unlink(missing_ok=True)
        quality(model, tok, out, HARD if a.set == 'hard' else TASKS + HARD if a.set == 'all' else TASKS)


if __name__ == '__main__':
    main()
