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
                      [--convs 6] [--turns 25] [--pairs 0.3] [--images] [--out results.jsonl]

--images sends a plain-colour picture with every turn and keeps them in the history (the
two clients that saw the leak both send screenshots); a reply naming another
conversation's colour is listed.
"""
import argparse
import base64
import concurrent.futures as cf
import json
import random
import re
import struct
import time
import urllib.request
import zlib

FOREIGN = re.compile(r'expert software engineer|deferred tools|agent types|"12:30"|no actual task', re.I)
PERSONAS = ['a lighthouse keeper', 'a beekeeper', 'a glassblower', 'a cartographer', 'a violin maker',
            'a tea taster', 'a clockmaker', 'a falconer', 'a stonemason', 'a perfumer']
WORDS = ['ZEBRA', 'QUARTZ', 'MAPLE', 'COBALT', 'HERON', 'SAFFRON', 'GRANITE', 'ORCHID', 'TUNDRA', 'VELVET']
# --images: each conversation's pictures are one plain colour, so a reply naming another
# conversation's colour says its picture reached the wrong request.
COLOURS = [('red', (220, 30, 30)), ('green', (30, 170, 60)), ('blue', (30, 70, 220)),
           ('yellow', (240, 220, 30)), ('black', (10, 10, 10)), ('white', (250, 250, 250))]


def png(rgb, size=256, mark=0):
    """A plain-colour PNG with a small grey square whose place changes with `mark`."""
    rows = []
    for y in range(size):
        row = bytearray(b'\x00')
        for x in range(size):
            inside = (mark * 23) % (size - 32) <= x < (mark * 23) % (size - 32) + 24 and 8 <= y < 32
            row += bytes((128, 128, 128) if inside else rgb)
        rows.append(bytes(row))
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
    raw = chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b''.join(rows))) + chunk(b'IEND', b'')
    return 'data:image/png;base64,' + base64.b64encode(b'\x89PNG\r\n\x1a\n' + raw).decode()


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
    ap.add_argument('--images', action='store_true', help='a picture with every turn, kept in the history')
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
        convs.append({'word': word, 'who': who, 'colour': COLOURS[i % len(COLOURS)],
                      'messages': [{'role': 'system', 'content': sys_prompt}]})
    others = {c['word']: [o for o in convs if o is not c] for c in convs}
    order = [(t, i) for t in range(a.turns) for i in rng.sample(range(a.convs), a.convs)]
    leaks, n = 0, 0
    out = open(a.out, 'w')

    def step(t, i):
        c = convs[i]
        x = rng.randint(10, 99)
        text = f'Turn {t + 1}: what is {x} times 17? One line.'
        if a.images:
            text = (f'Turn {t + 1}: in one line, name the main colour of this picture in one word, '
                    f'then say what {x} times 17 is.')
            content_in = [{'type': 'text', 'text': text},
                          {'type': 'image_url', 'image_url': {'url': png(c['colour'][1], mark=t)}}]
        else:
            content_in = text
        c['messages'].append({'role': 'user', 'content': content_in})
        reasoning, content, secs = call(a.base, a.model, key, c['messages'], a.max_tokens)
        c['messages'].append({'role': 'assistant', 'content': content})
        found = [o['word'] for o in others[c['word']] if o['word'] in reasoning + content]
        found += [o['who'] for o in others[c['word']] if o['who'] in reasoning + content]
        foreign = FOREIGN.findall(reasoning + content)
        colour = None
        if a.images:
            named = [n for n, _ in COLOURS if re.search(rf'\b{n}\b', content, re.I)]
            colour = {'own': c['colour'][0], 'named': named, 'right': c['colour'][0] in named}
        return {'turn': t + 1, 'conv': c['word'], 'secs': round(secs, 1), 'own_word_in_reasoning': c['word'] in reasoning,
                'other_convs': found, 'foreign_text': foreign, 'colour': colour,
                'reasoning_head': reasoning[:240], 'answer': content[:160]}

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
    rows = [json.loads(l) for l in open(a.out)]
    own = sum(1 for r in rows if r['own_word_in_reasoning'])
    print(f'done: {n} replies, {leaks} leaked ({100 * leaks / max(1, n):.1f}%), own codeword in reasoning {own}/{n}')
    if a.images:
        right = sum(1 for r in rows if r['colour']['right'])
        wrong = [r for r in rows if not r['colour']['right']]
        print(f'colour named right {right}/{n}')
        for r in wrong:
            print(f"  colour off turn {r['turn']} {r['conv']}: own {r['colour']['own']}, named {r['colour']['named']} | {r['answer'][:100]!r}")


if __name__ == '__main__':
    main()
