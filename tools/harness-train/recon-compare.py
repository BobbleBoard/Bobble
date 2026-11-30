#!/usr/bin/env python3
"""
WHERE YOUR RENDER STILL DIFFERS FROM THE FINISHED PIECE: the teacher's own check, run
before it presents (it lives in the hidden reference folder, so every call is cut from
the example, like the pictures).

MEASURED 2026-11-27: four film runs in a row presented with defects in the opener (a
word 200 px off centre for two seconds, a lens over the wrong word) after 27 looks and 61
renders: by eye, at the pace of a long run, a teacher does not see what it does not
expect. The scorecard found every one afterwards. This is the same measurement, given
to the teacher while it can still fix what it finds.

  recon-compare.py <original.mp4> <your render.mp4> [<hidden frames dir>]

Prints the timing (motion against the original) and each stretch where a part of the
frame shows something else, with the pictures closest to it.
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from recon_metrics import local_defects, motion_defects, structure_defects, timing  # noqa: E402


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(2)
    orig, ours = sys.argv[1], sys.argv[2]
    frames = []
    if len(sys.argv) > 3:
        for p in Path(sys.argv[3]).glob('frame-*-at-*s.*'):
            m = re.search(r'-at-([\d.]+)s', p.name)
            if m:
                frames.append((float(m.group(1)), p.name))
        frames.sort()
    t = timing(orig, ours)
    d = local_defects(orig, ours)
    # Too short for the 4 s timing windows: how much moves, half a second at a time.
    if t['windows_within_0.25s'].endswith(' of 0'):
        for m in motion_defects(orig, ours):
            word = 'moves much more' if m['yours'] > m['original'] else 'moves much less'
            d['spans'].append({'from_s': m['from_s'], 'to_s': m['to_s'], 'peak': f'yours {word} than it should'})
        d['spans'].sort(key=lambda x: x['from_s'])
    # A thin line or a word drawn or missing (b7-l: the easing curve gone at 29-31 s,
    # which the 160x90 blocks could not see).
    for m in structure_defects(orig, ours):
        d['spans'].append({'from_s': m['from_s'], 'to_s': m['to_s'], 'peak': m['what'], 'where': m['where']})
    d['spans'].sort(key=lambda x: x['from_s'])
    print(f"timing: motion {t['motion_ratio']}x, correlation {t['correlation']}, "
          f"{t['windows_within_0.25s']} windows within 0.25 s")
    if not d['spans']:
        print('no stretch differs: every part of every frame is close to the finished piece')
        Path(orig).with_name('.compare-last.json').write_text('[]')
        return
    # What the last run listed (kept beside the original): a fix that breaks what had
    # passed shows at once. MEASURED 2026-11-27 (b3-l): after a compare listing four short
    # stretches, a rebuild of the opening added one eight seconds long, and the teacher
    # spent the next hour finding it again.
    state = Path(orig).with_name('.compare-last.json')
    before = json.loads(state.read_text()) if state.exists() else None
    state.write_text(json.dumps(d['spans']))

    def overlaps(a, b):
        return a['from_s'] < b['to_s'] and b['from_s'] < a['to_s']

    def tag_of(s):
        if before is None:
            return ''
        olds = [b for b in before if overlaps(s, b)]
        if not olds:
            return ' NEW since the last compare'
        # MEASURED 2026-11-27 (b5-l): the opener went from 0.50-1.00 s (how different 88)
        # to 0.50-4.62 s (114) in one rebuild, and the compare called it "still there", so
        # the teacher kept going and the stretch reached 11 s. A stretch that got longer
        # or further off is the last change's doing.
        old_len = sum(b['to_s'] - b['from_s'] for b in olds)
        num = [b['peak'] for b in olds if isinstance(b['peak'], (int, float))]
        longer = (s['to_s'] - s['from_s']) > old_len + 0.5
        further = isinstance(s['peak'], (int, float)) and num and s['peak'] > max(num) + 10
        if longer or further:
            was = ', '.join(f"{b['from_s']:.2f}-{b['to_s']:.2f} s" for b in olds)
            peak = f", how different {max(num)}" if num else ''
            return f' WORSE since the last compare (was {was}{peak}): undo your last change there'
        return ' (still there)'

    print(f"{len(d['spans'])} stretch(es) where part of the frame shows something else:")
    for s in d['spans']:
        near = [n for tt, n in frames if s['from_s'] - 0.25 <= tt <= s['to_s'] + 0.25]
        pics = (', '.join(near[:4]) + (f' … ({len(near)})' if len(near) > 4 else '')) if near else ''
        tag = tag_of(s)
        at = f", worst at {s['where']}" if s.get('where') else ''
        print(f"- {s['from_s']:.2f}-{s['to_s']:.2f} s (how different: {s['peak']}{at}){tag}" + (f'; pictures: {pics}' if pics else ''))
        # What is drawn, in pixels of the film (2026-11-29: five runs read the opener's
        # oversized logo as "the background?" and changed the halftone).
        for line in s.get('shapes', []):
            print(f'    drawn: {line}')
        # How it changes over the piece (b15-l: two right sizes read as one size).
        if s.get('change'):
            print(f"    change: {s['change']}")
    if before is not None:
        fixed = [b for b in before if not any(overlaps(b, s) for s in d['spans'])]
        if fixed:
            print('fixed since the last compare: ' + ', '.join(f"{b['from_s']:.2f}-{b['to_s']:.2f} s" for b in fixed))


if __name__ == '__main__':
    main()
