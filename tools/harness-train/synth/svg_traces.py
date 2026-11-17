"""Artifact-anchored traces: a finished SVG, rebuilt as the max-effort loop that leads to it.

DO NOT TRAIN ITERATION ON THESE. The user (2026-11-17), reviewing them: "it will learn
that the correction is always right, which is not true in real tasks of course, it
won't actually learn to visually iterate if it's just a 50/50 on the first one being
bad and the correction is always a specific error and always right". A trace built
backwards from a known answer has no uncertainty: every edit is the right one, the
measurement is ceremony ("none found", carry on), the one mistake is canned, and it
teaches copying coordinates. Kept for the record and for `see`'s own testing; pilot
data comes from the model's own runs (boxgym, recheck.mjs, build_pilot3.py).

The user (2026-11-17): the tuned model should "steadily improve by iteration or focusing
on individual pieces … always doing something that has measurable use", with no
templates, and the data can come from high-quality artifacts "however interpolation needs
to be handled as they of course don't have traces". This is that interpolation for
drawings (tools/harness-train/MAX-EFFORT.md):

  1. the request, written from the artifact's own name;
  2. a whole rough version — the big shapes — written in one go;
  3. `look` (the REAL report on that file) — and when the first version came out wrong
     (a viewBox that crops it or leaves it tiny, injected on purpose in some traces),
     a fix of that one thing and `look` again;
  4. the parts, then the details, each one edit followed by `look`;
  5. present, and a closing line that states what was measured.

Every tool result is computed on the real intermediate file (look-batch.ts runs the
harness's own `look`). The short reasoning and progress lines are written by the 4B
itself from a description of the step, so nothing here is another model's voice.

Source: Microsoft Fluent Emoji (MIT), Flat style (and small Color ones).

    python3 svg_traces.py --src <fluentui-emoji> --out traces.jsonl --tools tools.json \
        --llm http://host:8080/v1 --n 600
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import random
import re
import subprocess
import sys
import threading
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
WORK = Path('/tmp/bobble-gym/synth')
COMMANDS = 'browser, mac, chrome, web, media, motion, svg, diagram, chart, math, office, 3d, blender, godot, coordinate, machine, look'
OFF = 'apple (`apple status` says how to turn it on), google (`google status` says how to turn it on)'
REVIEW = ('This is what the user will receive. Look at it now, as them: is it actually what they asked for? '
          'If anything is wrong, missing, empty or broken, FIX IT and present again — you still have the turn. '
          'Only say you are done once this preview is right.')

ASKS = [
    'Draw a {name} as an SVG and show it to me.',
    'Can you make me a flat {name} icon as an SVG?',
    'I need a simple {name} illustration in SVG for my app.',
    'Make an SVG drawing of a {name}, flat colours, and show me.',
    'Draw me a {name} icon (SVG), clean and flat.',
    'Could you draw a {name} as a vector icon? SVG please.',
    'Create a {name} SVG — simple, bold shapes.',
    'I want a little {name} drawing as an SVG file.',
]


def slug(s: str, n: int = 30) -> str:
    s = re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
    if len(s) <= n:
        return s
    cut = s[:n]
    return cut[: cut.rfind('-')] if '-' in cut else cut


# ---- the artifact, in pieces --------------------------------------------------

NUM = re.compile(r'-?\d*\.?\d+(?:e-?\d+)?')


def path_bbox(d: str) -> tuple[float, float, float, float] | None:
    """A rough box from a path's numbers (control points included — fine for ranking)."""
    nums = [float(x) for x in NUM.findall(d)]
    if len(nums) < 4:
        return None
    xs, ys = nums[0::2], nums[1::2]
    return min(xs), min(ys), max(xs), max(ys)


def pieces(svg: str):
    lines = svg.strip().split('\n')
    if len(lines) < 4 or not lines[0].startswith('<svg') or lines[-1].strip() != '</svg>':
        return None
    body = lines[1:-1]
    if len(body) < 5:
        return None  # too little to build in pieces
    if len(set(body)) != len(body):
        return None  # an edit needs every line to be unique
    if any(not re.match(r'^\s*<(path|circle|ellipse|rect|polygon)\b.*/>\s*$', ln) for ln in body):
        return None  # one element per line, no groups or defs: the Flat style
    areas = []
    for ln in body:
        m = re.search(r'\bd="([^"]+)"', ln)
        bb = path_bbox(m.group(1)) if m else None
        areas.append(0.0 if bb is None else max(0.0, (bb[2] - bb[0]) * (bb[3] - bb[1])))
    top = max(areas) or 1.0
    stage = ['A' if a >= 0.25 * top else 'B' if a >= 0.04 * top else 'C' for a in areas]
    if stage.count('A') == 0 or (stage.count('B') + stage.count('C')) == 0:
        return None
    return lines[0], body, stage


def assemble(head: str, body: list[str], keep: set[int]) -> str:
    return '\n'.join([head] + [ln for i, ln in enumerate(body) if i in keep] + ['</svg>']) + '\n'


def insert_edits(prev_keep: set[int], new: list[int], body: list[str], head: str) -> list[dict]:
    """The edits that insert `new` lines in their original order: each run of new lines goes
    after the nearest kept line above it (or after the <svg> line)."""
    edits: list[dict] = []
    runs: list[list[int]] = []
    for i in sorted(new):
        if runs and runs[-1][-1] == i - 1:
            runs[-1].append(i)
        else:
            runs.append([i])
    kept = set(prev_keep)
    for run in runs:
        anchor_i = max([k for k in kept if k < run[0]], default=None)
        anchor = head if anchor_i is None else body[anchor_i]
        edits.append({'oldText': anchor, 'newText': '\n'.join([anchor] + [body[i] for i in run])})
    # Edits are matched against the ORIGINAL file: two runs sharing one anchor merge.
    merged: dict[str, dict] = {}
    for e in edits:
        if e['oldText'] in merged:
            merged[e['oldText']]['newText'] += e['newText'][len(e['oldText']):]
        else:
            merged[e['oldText']] = e
    return list(merged.values())


# ---- look, through the harness's own code ------------------------------------

class Look:
    def __init__(self):
        pw = sorted((ROOT / 'node_modules' / '.pnpm').glob('playwright-core@*'))[-1] / 'node_modules' / 'playwright-core'
        jiti = ROOT / 'node_modules' / '.pnpm' / 'node_modules' / '.bin' / 'jiti'
        env = {**__import__('os').environ, 'BOBBLE_LOOK_PLAYWRIGHT': str(pw)}
        self.p = subprocess.Popen([str(jiti), str(ROOT / 'tools/harness-train/synth/look-batch.ts')], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, text=True, env=env, cwd=str(ROOT))
        self.lock = threading.Lock()

    def __call__(self, path: Path, name: str) -> tuple[str, dict]:
        with self.lock:
            self.p.stdin.write(json.dumps({'path': str(path), 'name': name}) + '\n')
            self.p.stdin.flush()
            r = json.loads(self.p.stdout.readline())
        if 'error' in r:
            raise RuntimeError(r['error'])
        return r['text'], r['data']


# ---- the model's own words for each step --------------------------------------

def notes(llm: str, step: str, check: str, nxt: str, rng: random.Random) -> tuple[str, str]:
    """One or two sentences of reasoning, and (sometimes) one line to the user."""
    prompt = (
        'You are an assistant drawing an SVG step by step for a user. Write your private reasoning for this '
        'moment in one or two short sentences, first person, plain, no lists. Then on a new line starting '
        'with SAY: write one short progress line to the user (under 20 words), or SAY: nothing.\n\n'
        f'What I just did: {step}\nWhat the check said: {check}\nWhat I will do next: {nxt}'
    )
    body = {'model': 'spark', 'messages': [{'role': 'user', 'content': prompt}], 'max_tokens': 400, 'temperature': 0.8,
            'top_p': 0.9, 'chat_template_kwargs': {'enable_thinking': False}}
    try:
        req = urllib.request.Request(llm + '/chat/completions', data=json.dumps(body).encode(), headers={'content-type': 'application/json'})
        out = json.loads(urllib.request.urlopen(req, timeout=60).read())['choices'][0]['message']['content'] or ''
    except Exception:  # noqa: BLE001 — a missing note falls back to the plain description
        out = ''
    out = re.sub(r'<think>.*?</think>', '', out, flags=re.S).strip()
    say = ''
    if 'SAY:' in out:
        out, say = out.split('SAY:', 1)
        say = say.strip().strip('"')
        if say.lower().rstrip('.') in ('nothing', 'none', ''):
            say = ''
    reasoning = ' '.join(out.split())[:400] or f'{step} Next: {nxt}.'
    return reasoning, say[:160]


def words(llm: str, instruction: str, facts: str, fallback: str) -> str:
    """A message to the user, written by the 4B from the facts (never a fixed sentence)."""
    body = {'model': 'spark', 'messages': [{'role': 'user', 'content': f'{instruction}\n\nFacts:\n{facts}\n\nWrite only the message.'}],
            'max_tokens': 500, 'temperature': 0.8, 'top_p': 0.9, 'chat_template_kwargs': {'enable_thinking': False}}
    try:
        req = urllib.request.Request(llm + '/chat/completions', data=json.dumps(body).encode(), headers={'content-type': 'application/json'})
        out = json.loads(urllib.request.urlopen(req, timeout=60).read())['choices'][0]['message']['content'] or ''
    except Exception:  # noqa: BLE001
        out = ''
    out = re.sub(r'<think>.*?</think>', '', out, flags=re.S).strip().strip('"')
    return out if 20 <= len(out) <= 600 else fallback


# ---- one trace ----------------------------------------------------------------

def trace(src: Path, meta: dict, look: Look, llm: str, tools: list, rng: random.Random) -> dict | None:
    svg = src.read_text()
    p = pieces(svg)
    if p is None:
        return None
    head, body, stage = p
    name = (meta.get('tts') or meta.get('cldr') or src.stem.replace('_flat', '').replace('_', ' ')).strip().lower()
    ask = rng.choice(ASKS).format(name=name)
    chat = slug(ask)
    file = rng.choice([f'{slug(name, 24)}.svg', f'{slug(name, 24)}.svg', 'icon.svg', f'{slug(name, 24)}-icon.svg'])
    work = WORK / f'{src.stem}-{rng.randrange(10**6)}'
    work.mkdir(parents=True, exist_ok=True)
    target = work / file
    shown = f'/Users/user/Bobble/{chat}/{file}'
    date = f'2026-{rng.choice(["10", "11", "12"])}-{rng.randrange(1, 29):02d}'
    system = (f'Current date: {date}\nWorking folder: `{chat}` — every path is relative to it, and every command starts in it.\n'
              f'Commands (run with bash): {COMMANDS}.\nOff on this Mac: {OFF}.')
    msgs: list[dict] = [{'role': 'system', 'content': system}, {'role': 'user', 'content': ask}]
    ids = iter(f'call{rng.randrange(10**12):012d}{i}' for i in range(100))

    def call(reasoning: str, say: str, name_: str, args: dict, result: str):
        cid = next(ids)
        m = {'role': 'assistant', 'content': say, 'reasoning_content': reasoning,
             'tool_calls': [{'id': cid, 'type': 'function', 'function': {'name': name_, 'arguments': args}}]}
        msgs.append(m)
        msgs.append({'role': 'tool', 'tool_call_id': cid, 'name': name_, 'content': result})

    def do_look(why: str, say: str = '') -> tuple[str, dict]:
        text, data = look(target, file)
        call(why, say, 'bash', {'command': f'see {file}'}, text)
        return text, data

    A = {i for i, s in enumerate(stage) if s == 'A'}
    B = {i for i, s in enumerate(stage) if s == 'B'}
    C = {i for i, s in enumerate(stage) if s == 'C'}
    parts_desc = f'{len(A)} main shape(s), {len(B)} part(s), {len(C)} detail(s)'

    # 1. the whole thing, rough: the big shapes. Sometimes with a viewBox that is wrong.
    vb = re.search(r'viewBox="([^"]+)"', head)
    defect = None
    first_head = head
    if vb and rng.random() < 0.45:
        x, y, w, h = (float(v) for v in vb.group(1).split())
        if rng.random() < 0.5:
            defect, nw = 'cropped', w * rng.choice([0.6, 0.7, 0.75])
        else:
            defect, nw = 'tiny', w * rng.choice([1.8, 2.0, 2.5])
        nv = f'{x:g} {y:g} {nw:g} {nw * h / w:g}'
        first_head = head.replace(vb.group(0), f'viewBox="{nv}"')
    v1 = '\n'.join([first_head] + [ln for i, ln in enumerate(body) if i in A] + ['</svg>']) + '\n'
    target.write_text(v1)
    r, _ = notes(llm, f'Planned the {name}: {parts_desc}. Writing the big shapes first.', 'nothing yet',
                 'write the whole thing rough, then look at it', rng)
    plan = words(llm, 'You are about to draw an SVG for the user. Write your first message to them in at most three short '
                 'sentences: what you will make, the two or three checkable things that will mean it is done, and the order '
                 'you will build it in. Plain words, no lists, no headings.',
                 f'request: {ask}\nfile: {file}\nthe drawing has {len(A)} big shape(s), {len(B)} part(s), {len(C)} small detail(s)',
                 f'Drawing the {name} in {file}: the big shapes first, then the parts, then the details, checking each step for anything cut off or off-centre.')
    call(r, plan, 'write', {'path': file, 'content': v1}, f'Successfully wrote {len(v1.encode())} bytes to {shown}')
    text, data = do_look(notes(llm, 'Wrote the big shapes.', 'not checked yet', 'look at it', rng)[0])

    # 2. a wrong first version is fixed first — one thing, measured again.
    if defect is not None:
        fixed = head + '\n'
        problem = 'it reaches outside the canvas' if defect == 'cropped' else 'the drawing fills only a small part of the canvas'
        r, say = notes(llm, f'Looked at the first version: {problem}.', problem, 'fix the viewBox so the drawing fits the canvas', rng)
        call(r, say, 'edit', {'path': file, 'edits': [{'oldText': first_head, 'newText': head}]},
             f'Successfully replaced 1 block(s) in {shown}.')
        target.write_text(assemble(head, body, A))
        text, data = do_look(notes(llm, 'Fixed the viewBox.', 'not checked yet', 'look again to confirm it fits', rng)[0])
        del fixed

    # 3. the parts, then the details: one edit each, each measured.
    keep = set(A)
    for label, add in (('parts', B), ('details', C)):
        if not add:
            continue
        edits = insert_edits(keep, sorted(add), body, head)
        before = data.get('shapeCount', len(keep)) if isinstance(data, dict) else len(keep)
        r, say = notes(llm, f'The look showed {before} shapes and no problems left to fix.', text.split('\n')[1][:160],
                       f'add the {label} ({len(add)} shapes)', rng)
        keep |= add
        call(r, say if rng.random() < 0.6 else '', 'edit', {'path': file, 'edits': edits},
             f'Successfully replaced {len(edits)} block(s) in {shown}.')
        target.write_text(assemble(head, body, keep))
        text, data = do_look(notes(llm, f'Added the {label}.', 'not checked yet', 'look at it again', rng)[0])

    if target.read_text() != svg.strip() + '\n' and target.read_text().strip() != svg.strip():
        return None  # the rebuild must end at the artifact itself
    if 'Problems: none found.' not in text:
        return None
    # 4. show it, and say what was measured.
    r, _ = notes(llm, 'The last look found no problems.', text.split('\n')[2][:160] if len(text.split('\n')) > 2 else '',
                 'present it to the user', rng)
    final_look, _ = look(target, shown)
    call(r, '', 'bash', {'command': f'coordinate present --path {file} --note "{name.capitalize()}, flat SVG"'},
         f'Presented {file} to the user. Preview: an image (.svg).\nWhat it shows, measured (`see`):\n{final_look}\n{REVIEW}')
    colours = ', '.join(c['c'] for c in data.get('colours', [])[:4])
    final = words(llm, 'You drew an SVG for the user and it is now open beside the chat. Write your last message to them in one '
                  'or two sentences: what it is and where, and what the last check measured. Plain, no lists, no praise of yourself.',
                  f'request: {ask}\nfile: {file}\n{final_look}',
                  f'The {name} is in `{file}`, open beside the chat: {data.get("shapeCount")} shapes in {data.get("colourCount")} colours ({colours}), and the last check found nothing cut off.')
    r, _ = notes(llm, 'Presented it.', 'the preview is right', 'tell the user it is done and what it is', rng)
    msgs.append({'role': 'assistant', 'content': final, 'reasoning_content': r})
    return {'messages': msgs, 'tools': tools, 'meta': {'source': 'fluent-emoji', 'file': str(src.relative_to(src.parents[3])),
                                                         'licence': 'MIT', 'defect': defect, 'calls': sum(1 for m in msgs if m['role'] == 'tool')}}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--tools', required=True)
    ap.add_argument('--llm', required=True)
    ap.add_argument('--n', type=int, default=600)
    ap.add_argument('--styles', default='Flat')
    ap.add_argument('--seed', type=int, default=7)
    ap.add_argument('--workers', type=int, default=6)
    a = ap.parse_args()
    rng = random.Random(a.seed)
    tools = json.loads(Path(a.tools).read_text())
    cands = []
    for style in a.styles.split(','):
        for f in Path(a.src, 'assets').glob(f'*/{style}/*.svg'):
            if f.stat().st_size < 6000:
                cands.append(f)
    rng.shuffle(cands)
    look = Look()
    done = 0
    out = open(a.out, 'w')

    def one(i_f):
        i, f = i_f
        meta_f = f.parents[1] / 'metadata.json'
        meta = json.loads(meta_f.read_text()) if meta_f.exists() else {}
        return trace(f, meta, look, a.llm, tools, random.Random(a.seed * 100003 + i))

    with cf.ThreadPoolExecutor(a.workers) as ex:
        for t in ex.map(one, enumerate(cands[: a.n * 2])):
            if t is None:
                continue
            out.write(json.dumps(t) + '\n')
            out.flush()
            done += 1
            if done % 25 == 0:
                print(f'{done} traces', flush=True)
            if done >= a.n:
                break
    print(f'done: {done} traces', flush=True)
    look.p.stdin.close()


if __name__ == '__main__':
    sys.exit(main())
