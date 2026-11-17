"""Pilot 3's training set: max effort, no templates (tools/harness-train/MAX-EFFORT.md).

Sources, one prompt shape (the Mac's short prompt, its command list with `see`):
  - design runs (build_dataset.mjs SELECT=design, after boxgym/recheck.mjs): the 4B's
    OWN long runs on the design bank, setbacks and reverts included, kept only when
    checks it never saw agree (the gym's test-drive, nothing gutted, a person's look
    at the screenshot);
  - replay of pilot 2's samples, so nothing it can do now is lost — minus every one
    that used a template command and every one whose reasoning cites a brief.

NOT the SVG traces (synth/svg_traces.py) by default. The user (2026-11-17): a
trajectory reverse-built from a finished drawing "will learn that the correction is
always right … it won't actually learn to visually iterate". They stay on disk;
--svg includes them only on purpose.

    python3 build_pilot3.py --svg svg-v1.jsonl --design design.jsonl --replay pilot2-train.jsonl \
        --out pilot3-train.jsonl [--svg-n 300] [--design-weight 2]
"""
from __future__ import annotations

import argparse
import collections
import json
import random
import re

MAC_COMMANDS = ('browser, mac, chrome, web, media, motion, svg, diagram, chart, math, office, 3d, blender, godot, '
                'coordinate, machine, see')
TEMPLATE = re.compile(r'\boffice (make|draw)\b|\bmotion (make|blocks)\b|\bgodot new\b')
# Reasoning that cites a brief the student will never have (boxgym/recheck.mjs).
LEAK = re.compile(r'\b(?:the|my|these|your)\s+(?:instructions?|brief|guidelines?)\b|\binstructions?\s+(?:say|says|said|mention|'
                  r'mentions|tell|tells|ask|asks|require|requires|want|wants)\b|\bas instructed\b|\bper (?:the )?instructions\b|'
                  r'\b(?:the )?cheat ?sheet\b', re.I)


def own_words(s: dict) -> str:
    return ' '.join((m.get('reasoning_content') or '') + ' ' + (m.get('content') or '')
                    for m in s['messages'] if m['role'] == 'assistant')


def canonical_system(msgs: list[dict]) -> None:
    for m in msgs:
        if m['role'] == 'system':
            m['content'] = re.sub(r'^Commands \(run with bash\): .*$', f'Commands (run with bash): {MAC_COMMANDS}.',
                                  m['content'], flags=re.M)


def calls_of(s: dict) -> list[str]:
    out = []
    for m in s['messages']:
        for t in m.get('tool_calls') or []:
            a = t['function']['arguments']
            out.append(a.get('command', '') if isinstance(a, dict) else str(a))
    return out


def renamed_svg(s: dict) -> dict:
    """The traces were made while the command was still called `look`."""
    for m in s['messages']:
        for t in m.get('tool_calls') or []:
            a = t['function']['arguments']
            if isinstance(a, dict) and isinstance(a.get('command'), str):
                a['command'] = re.sub(r'^look\b', 'see', a['command'])
        if m['role'] == 'tool' and isinstance(m.get('content'), str):
            m['content'] = m['content'].replace('measured (`look`)', 'measured (`see`)')
    return s


def load(path: str) -> list[dict]:
    with open(path) as f:
        return [json.loads(line) for line in f if line.strip()]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--svg', default=None, help='reverse-built traces: excluded unless named')
    ap.add_argument('--design', required=True)
    ap.add_argument('--replay', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--svg-n', type=int, default=300)
    ap.add_argument('--design-weight', type=int, default=2)
    ap.add_argument('--seed', type=int, default=11)
    a = ap.parse_args()
    rng = random.Random(a.seed)
    stats = collections.Counter()

    svg = [renamed_svg(s) for s in load(a.svg)] if a.svg else []
    rng.shuffle(svg)
    svg = svg[: a.svg_n]
    design = []
    for s in load(a.design):
        if LEAK.search(own_words(s)):
            stats['design dropped (cites its brief)'] += 1
            continue
        design.append(s)
    replay = []
    for s in load(a.replay):
        if any(TEMPLATE.search(c) for c in calls_of(s)):
            stats['replay dropped (template)'] += 1
            continue
        if LEAK.search(own_words(s)):
            stats['replay dropped (cites its brief)'] += 1
            continue
        replay.append(s)

    rows = []
    for s in svg:
        s.setdefault('meta', {})['source'] = 'svg-trace'
        rows.append(s)
    for s in design:
        s.setdefault('meta', {})['source'] = 'design-run'
        rows.extend([s] * a.design_weight)
    for s in replay:
        s.setdefault('meta', {})['source'] = 'replay'
        rows.append(s)
    for s in rows:
        canonical_system(s['messages'])
        assert not any(TEMPLATE.search(c) for c in calls_of(s)), s['meta']
        stats[s['meta']['source']] += 1
    rng.shuffle(rows)
    with open(a.out, 'w') as f:
        for s in rows:
            f.write(json.dumps(s) + '\n')
    print(json.dumps({'rows': len(rows), **stats}, indent=1))


if __name__ == '__main__':
    main()
