#!/usr/bin/env python3
"""
A FILM'S PLAN, AT THE SIZE A DESIGNER BLOCKS IT OUT FROM.

hf-stages writes stage 1 as the whole element outline and every tween. For a 45-second
launch film (HyperFrames inspector-launch, 2026-11-26) that is 55K characters: a
19K outline and 515 tween lines, about 14K tokens riding in the brief on every step,
and far more than anyone plans a film from. Condensed:

- the outline keeps the scenes (the root's children) and what is directly inside them,
  with a count of what is deeper;
- the beats become each scene's time windows (tweens on it or anything inside it,
  merged where they are less than 0.75 s apart), with what moves and which properties.

  condense-plan.py <stage-1-skeleton.md>   (prints the condensed plan)
"""
import re
import sys

GAP_S = 0.75


def parse(md):
    head = md.split('## Elements', 1)[0].rstrip()
    outline = re.search(r'## Elements[^\n]*\n+```\n(.*?)\n```', md, re.S).group(1).split('\n')
    beats = re.findall(r'^- ([\d.]+) s–([\d.]+) s: (.+?) — (.+)$', md, re.M)
    return head, outline, beats


def tree(outline):
    """(depth, label, scene index) per line; a scene is a child of the root."""
    rows, scene = [], None
    for line in outline:
        depth = (len(line) - len(line.lstrip(' '))) // 2
        label = line.strip()
        if depth == 1:
            scene = label
        rows.append((depth, label, scene if depth >= 1 else None))
    return rows


def key(label):
    """The label as the beats write it (no [text], no attributes)."""
    return re.sub(r'\s*\[text\]$', '', label).split(' ')[0]


def condense(md):
    head, outline, beats = parse(md)
    rows = tree(outline)
    out = [head, '', '## Scenes and what is in them', '', '```']
    deeper = {}
    for i, (depth, label, _) in enumerate(rows):
        if depth <= 2:
            out.append('  ' * depth + label)
            n = 0
            for d, _, _ in rows[i + 1 :]:
                if d <= depth:
                    break
                n += 1
            if depth == 2 and n > 0:
                deeper[len(out) - 1] = n
    for at, n in deeper.items():
        out[at] += f'  (+{n} inside)'
    out.append('```')
    scene_of, parent_of = {}, {}
    for depth, label, scene in rows:
        k = key(label)
        if scene is not None and k not in scene_of:
            scene_of[k] = key(scene)
    windows = {}
    for a, b, label, props in beats:
        if label.startswith('function'):
            continue
        scene = scene_of.get(key(label))
        if scene is None:
            continue
        windows.setdefault(scene, []).append((float(a), float(b), key(label), props))
    lines = []
    for scene, tw in windows.items():
        tw.sort()
        group = [tw[0]]
        for t in tw[1:]:
            if t[0] <= max(x[1] for x in group) + GAP_S:
                group.append(t)
                continue
            lines.append(window(scene, group))
            group = [t]
        lines.append(window(scene, group))
    lines.sort(key=lambda x: (x[0], x[1]))
    out += ['', f'## Beats (each scene\'s windows, times to a quarter second; {len(beats)} tweens in all)', '']
    out += [x[2] for x in lines]
    return '\n'.join(out) + '\n'


def window(scene, group):
    a = min(g[0] for g in group)
    b = max(g[1] for g in group)
    movers = []
    for g in group:
        if g[2] not in movers:
            movers.append(g[2])
    props = []
    for g in group:
        for p in g[3].split(', '):
            if p not in props:
                props.append(p)
    shown = ', '.join(movers[:4]) + (f' and {len(movers) - 4} more' if len(movers) > 4 else '')
    return (a, b, f'- {a:.2f} s–{b:.2f} s: {scene} — {shown} ({", ".join(props[:6])})')


if __name__ == '__main__':
    sys.stdout.write(condense(open(sys.argv[1], encoding='utf-8').read()))
