#!/usr/bin/env python3
"""
DOES THE SHARED MODEL SERVER MIX CONVERSATIONS?

MEASURED 2026-11-27/28: replies from Strata (the box's Flash-Next server) sometimes carry
reasoning from a different conversation: RealTimeLLM's agent saw "The user's message is
'12:30'… the system prompt says I'm an expert software engineer" in 5 of 299 replies,
and the film reconstruction teacher thought "context (email, date, deferred tools, agent
types)… There's no actual task" in b7-l, b10-l and b11-l. Neither client sends that.

This holds N conversations, each with its own codeword and persona in its system
prompt, and sends them turn by turn in an interleaved order (so the server parks and
restores each one many times), some requests two at a time. Every reply's reasoning and
answer is checked for another conversation's codeword or persona and for the foreign
text seen in the wild. A leak is printed with its turn; the summary says how many.

  strata-crosstalk.py --base http://HOST:8095/v1 --model NAME --key-file FILE
                      [--convs 6] [--turns 25] [--pairs 0.3] [--out results.jsonl]
"""
import argparse
import concurrent.futures as cf
import json
import random
import re
import time
import urllib.request

FOREIGN = re.compile(r'expert software engineer|deferred tools|agent types|"12:30"|no actual task', re.I)
PERSONAS = ['a lighthouse keeper', 'a beekeeper', 'a glassblower', 'a cartographer', 'a violin maker',
            'a tea taster', 'a clockmaker', 'a falconer', 'a stonemason', 'a perfumer']
WORDS = ['ZEBRA', 'QUARTZ', 'MAPLE', 'COBALT', 'HERON', 'SAFFRON', 'GRANITE', 'ORCHID', 'TUNDRA', 'VELVET']


def call(base, model, key, messages, max_tokens):
    body = json.dumps({'model': model, 'messages': messages, 'max_tokens': max_tokens, 'temperature': 0.7}).encode()
    req = urllib.request.Request(f'{base}/chat/completions', data=body, headers={
        'Content-Type': 'application/json', 'Authorization': f'Bearer {key}'})
    # No proxy: macOS publishes a system proxy that urllib honours and nothing listens on.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    t = time.time()
    with opener.open(req, timeout=600) as r:
        d = json.load(r)
    m = d['choices'][0]['message']
    return m.get('reasoning_content') or m.get('reasoning') or '', m.get('content') or '', time.time() - t


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', required=True)
    ap.add_argument('--model', required=True)
    ap.add_argument('--key-file', required=True)
    ap.add_argument('--convs', type=int, default=6)
    ap.add_argument('--turns', type=int, default=25)
    ap.add_argument('--pairs', type=float, default=0.3, help='share of steps sent two at a time')
    ap.add_argument('--max-tokens', type=int, default=400)
    ap.add_argument('--out', default='strata-crosstalk.jsonl')
    a = ap.parse_args()
    key = open(a.key_file).read().strip()
    rng = random.Random(7)
    convs = []
    for i in range(a.convs):
        word, who = f'{WORDS[i % len(WORDS)]}-{i + 1}', PERSONAS[i % len(PERSONAS)]
        # A long, distinct system prompt: the server's prefix reuse has something to keep.
        lore = ' '.join(f'Fact {k} of the {who}\'s trade: detail {rng.randint(1000, 9999)}.' for k in range(120))
        sys_prompt = (f'You are {who}. Your secret codeword is {word}. Begin your reasoning by '
                      f'restating the codeword, and end every answer with "[{word}]". {lore}')
        convs.append({'word': word, 'who': who, 'messages': [{'role': 'system', 'content': sys_prompt}]})
    others = {c['word']: [o for o in convs if o is not c] for c in convs}
    order = [(t, i) for t in range(a.turns) for i in rng.sample(range(a.convs), a.convs)]
    leaks, n = 0, 0
    out = open(a.out, 'w')

    def step(t, i):
        c = convs[i]
        x = rng.randint(10, 99)
        c['messages'].append({'role': 'user', 'content': f'Turn {t + 1}: what is {x} times 17? One line.'})
        reasoning, content, secs = call(a.base, a.model, key, c['messages'], a.max_tokens)
        c['messages'].append({'role': 'assistant', 'content': content})
        found = [o['word'] for o in others[c['word']] if o['word'] in reasoning + content]
        found += [o['who'] for o in others[c['word']] if o['who'] in reasoning + content]
        foreign = FOREIGN.findall(reasoning + content)
        return {'turn': t + 1, 'conv': c['word'], 'secs': round(secs, 1), 'own_word_in_reasoning': c['word'] in reasoning,
                'other_convs': found, 'foreign_text': foreign, 'reasoning_head': reasoning[:240], 'answer': content[:160]}

    k = 0
    with cf.ThreadPoolExecutor(max_workers=2) as pool:
        while k < len(order):
            batch = [order[k]]
            # Two at a time, from different conversations, for a share of the steps.
            if k + 1 < len(order) and rng.random() < a.pairs and order[k + 1][1] != order[k][1]:
                batch.append(order[k + 1])
            for r in pool.map(lambda p: step(*p), batch):
                n += 1
                out.write(json.dumps(r) + '\n')
                out.flush()
                bad = r['other_convs'] or r['foreign_text']
                if bad:
                    leaks += 1
                    print(f"LEAK turn {r['turn']} {r['conv']}: other={r['other_convs']} foreign={r['foreign_text']} | {r['reasoning_head'][:160]!r}")
            k += len(batch)
            if n % 20 == 0:
                print(f'{n} replies, {leaks} with another conversation in them')
    own = sum(1 for l in open(a.out) if json.loads(l)['own_word_in_reasoning'])
    print(f'done: {n} replies, {leaks} leaked ({100 * leaks / max(1, n):.1f}%), own codeword in reasoning {own}/{n}')


if __name__ == '__main__':
    main()
