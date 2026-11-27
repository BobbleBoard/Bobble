#!/usr/bin/env python3
"""
ONE SCORECARD PER RECONSTRUCTION RUN, THE SAME WAY EVERY TIME.

The user (2026-11-27): make reconstruction "a working and reliable system". Until now each
run was judged by hand: find the workspace, find or make a render, run the gate, compare
the timing, look at frames. Runs l5-l11 also showed how a run goes wrong without the
trace saying so: a hidden health note in the context (l9), a missing asset that sent the
teacher off to generate music (l8), a run killed by the freeze guard, an aborted request.

  recon-score.py <run dir> <task id> [--no-render] [--json]

<run dir> holds session.jsonl and home.txt (as drive.sh leaves them). Writes
<run dir>/scorecard.json, final.mp4 (rendered from the last composition when the run did
not leave a render newer than it) and sheet.jpg (original above, ours below, every 3 s).

Verdict PASS needs: the turn ended on its own with a presentation, no health note, a
final video, the render gate passing, the motion curves correlating >= 0.8, no local
defect (0.5 s or more of a 10x10 block far from the original) and no hidden file
copied into the workspace.
"""
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
TASKS = HERE / 'tasks' / 'reconstruct.jsonl'
TARGETS = HERE / 'docs' / 'targets'
HF = HERE / 'hf.sh'
MEDICAL = "This chat is about someone's health"
MIN_CORR = 0.8


def task_of(task_id):
    for line in TASKS.read_text().splitlines():
        if line.strip():
            d = json.loads(line)
            if d['id'] == task_id:
                return d
    raise SystemExit(f'no task {task_id} in {TASKS}')


def stamp(r):
    t = r.get('timestamp') or r.get('message', {}).get('timestamp')
    if isinstance(t, (int, float)):
        return t / 1000 if t > 1e12 else t
    return datetime.fromisoformat(str(t).replace('Z', '+00:00')).timestamp()


def session_facts(path):
    rows = [json.loads(l) for l in open(path) if l.strip()]
    msgs = [r for r in rows if r.get('type') == 'message']
    calls, think, texts, model_s, tool_s = [], [], 0, 0.0, 0.0
    presented = medical = False
    stops = []
    for a, b in zip(msgs, msgs[1:]):
        d = stamp(b) - stamp(a)
        if a['message']['role'] == 'assistant':
            tool_s += d
        else:
            model_s += d
    for r in msgs:
        m = r['message']
        blob = json.dumps(m.get('content', ''))
        if MEDICAL in blob:
            medical = True
        if m['role'] != 'assistant':
            continue
        stops.append(m.get('stopReason'))
        think.append(sum(len(c.get('thinking', '')) for c in m.get('content', []) if c.get('type') == 'thinking'))
        for c in m.get('content', []):
            if c.get('type') == 'toolCall':
                args = json.dumps(c.get('arguments', {}))
                calls.append((c['name'], args))
                if 'coordinate present' in args or c['name'] in ('present', 'coordinate_present'):
                    presented = True
            elif c.get('type') == 'text' and c.get('text', '').strip():
                texts += 1
    hidden = sum(1 for _, a in calls if '/reference/' in a)
    last = stops[-1] if stops else None
    return {
        'calls': len(calls),
        'hidden_reads': hidden,
        'messages_to_person': texts,
        'wall_min': round((stamp(msgs[-1]) - stamp(msgs[0])) / 60, 1) if msgs else 0,
        'model_min': round(model_s / 60, 1),
        'tool_min': round(tool_s / 60, 1),
        'thinking_chars_median': sorted(think)[len(think) // 2] if think else 0,
        'presented': presented,
        'health_note': medical,
        'ended': last,
        'aborted': last in ('aborted', 'error'),
    }


def workspace(home):
    best = None
    for idx in Path(home, 'Bobble').glob('*/workspace/motion/*/index.html'):
        if best is None or idx.stat().st_mtime > best.stat().st_mtime:
            best = idx
    return best.parent if best else None


def original_video(task):
    name = Path(task['reference']).name
    cached = TARGETS / 'reconstruct-stages' / name / 'original.mp4'
    if cached.exists():
        return cached
    proj = TARGETS / task['reference']
    subprocess.run([str(HF), 'render', str(proj), '-o', str(cached), '--workers', '3'], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return cached


def final_video(ws, out, allow_render):
    renders = sorted(ws.glob('renders/*.mp4'), key=lambda p: p.stat().st_mtime)
    newest_src = max(p.stat().st_mtime for p in ws.rglob('*') if p.is_file() and 'renders' not in p.parts
                     and 'snapshots' not in p.parts and '.hyperframes' not in p.parts)
    if renders and renders[-1].stat().st_mtime >= newest_src - 1:
        shutil.copy(renders[-1], out)
        return out, 'the run\'s own render'
    if not allow_render:
        if not renders:
            return None, 'none'
        shutil.copy(renders[-1], out)
        return out, 'an older render of the run (the composition changed after it)'
    r = subprocess.run([str(HF), 'render', str(ws), '-o', str(out), '--workers', '3'],
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if r.returncode != 0 or not out.exists():
        return None, f'render failed: {r.stderr[-300:]}'
    return out, 'rendered here from the last composition'


def motion(path):
    import numpy as np
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-vf', 'scale=160:90,format=gray,fps=30',
                        '-f', 'rawvideo', '-'], capture_output=True, check=True)
    f = np.frombuffer(p.stdout, np.uint8).reshape(-1, 90, 160).astype(np.float32)
    return np.abs(np.diff(f, axis=0)).mean(axis=(1, 2))


def timing(orig, ours):
    import numpy as np
    a, b = motion(orig), motion(ours)
    n = min(len(a), len(b))
    a, b = a[:n], b[:n]
    k = np.ones(6) / 6
    sa, sb = np.convolve(a, k, 'same'), np.convolve(b, k, 'same')
    win, hop, maxlag = 120, 60, 90
    shifts = []
    for s in range(0, n - win, hop):
        ref = sa[s:s + win]
        if ref.std() < 0.3:
            continue
        best, lag = -2.0, 0
        for L in range(-maxlag, maxlag + 1):
            if s + L < 0 or s + L + win > n:
                continue
            seg = sb[s + L:s + L + win]
            if seg.std() < 1e-6:
                continue
            c = float(np.corrcoef(ref, seg)[0, 1])
            if c > best:
                best, lag = c, L
        shifts.append((round(s / 30, 1), round(lag / 30, 2), round(best, 2)))
    fitted = [l for _, l, c in shifts if c > 0.5]
    return {
        'motion_ratio': round(float(b.sum() / a.sum()), 2) if a.sum() else None,
        'moving_original': round(float((a > 0.6).mean()), 2),
        'moving_ours': round(float((b > 0.6).mean()), 2),
        'correlation': round(float(np.corrcoef(sa, sb)[0, 1]), 2),
        'windows_within_0.25s': f'{sum(1 for _, l, c in shifts if c > 0.5 and abs(l) <= 0.25)} of {len(shifts)}',
        'median_shift_s': round(float(np.median(fitted)), 2) if fitted else None,
        'off_windows': [(t, l, c) for t, l, c in shifts if c <= 0.5 or abs(l) > 0.25],
    }


def local_defects(orig, ours, threshold=40.0, min_s=0.5):
    """Where ours shows something the original does not, or misses something it shows.
    MEASURED 2026-11-27 (l8 vs the 45 s film): the render gate (64x36, whole frame) passed
    a film whose opener drew the wrong logo and dropped "Inspector" for 1.1 s. Here: 160x90
    grey at 8 fps, each of our frames against the nearest original frame within 0.375 s,
    the WORST 10x10 block of the difference, and a defect is 0.5 s or more above 40.
    It found l8's opener, the missing word, the misplaced font list and the robot icon."""
    import numpy as np

    def frames(p):
        r = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-vf', 'scale=160:90,format=gray,fps=8,boxblur=1:1',
                            '-f', 'rawvideo', '-'], capture_output=True, check=True)
        return np.frombuffer(r.stdout, np.uint8).reshape(-1, 90, 160).astype(np.float32)

    o, c = frames(orig), frames(ours)
    n, w = min(len(o), len(c)), 3
    worst = np.array([min(float(np.abs(c[i] - o[j]).reshape(9, 10, 16, 10).mean(axis=(1, 3)).max())
                          for j in range(max(0, i - w), min(n, i + w + 1))) for i in range(n)])
    spans, start = [], None
    for i, v in enumerate(worst):
        if v > threshold and start is None:
            start = i
        if (v <= threshold or i == n - 1) and start is not None:
            if (i - start) / 8 >= min_s:
                spans.append({'from_s': round(start / 8, 2), 'to_s': round(i / 8, 2), 'peak': round(float(worst[start:i].max()))})
            start = None
    return {'median_block_diff': round(float(np.median(worst)), 1), 'spans': spans}


def sheet(orig, ours, out, dur):
    tmp = out.parent / '.sheet'
    tmp.mkdir(exist_ok=True)
    tiles = []
    t = 0.5
    while t < dur:
        for tag, src in (('o', orig), ('c', ours)):
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t:.2f}', '-i', str(src), '-frames:v', '1',
                            '-vf', 'scale=320:180', str(tmp / f'{tag}-{t:05.1f}.png')], check=False)
        pair = tmp / f'p-{t:05.1f}.png'
        subprocess.run(['magick', str(tmp / f'o-{t:05.1f}.png'), str(tmp / f'c-{t:05.1f}.png'), '-append', str(pair)],
                       check=False)
        if pair.exists():
            tiles.append(str(pair))
        t += 3
    if tiles:
        subprocess.run(['magick', 'montage', *tiles, '-tile', '8x', '-geometry', '+2+2', '-background', '#222',
                        str(out)], check=False, stderr=subprocess.DEVNULL)
    shutil.rmtree(tmp, ignore_errors=True)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 2:
        print(__doc__)
        sys.exit(2)
    run, task = Path(args[0]), task_of(args[1])
    card = {'run': run.name, 'task': task['id']}
    card['session'] = session_facts(run / 'session.jsonl')
    home = (run / 'home.txt').read_text().strip()
    ws = workspace(home)
    card['workspace'] = str(ws) if ws else None
    reasons = []
    s = card['session']
    if s['health_note']:
        reasons.append('the hidden health note was in the context')
    if s['aborted']:
        reasons.append(f"the turn ended as {s['ended']}")
    if not s['presented']:
        reasons.append('nothing was presented')
    if ws is None:
        reasons.append('no composition')
    else:
        final, how = final_video(ws, run / 'final.mp4', '--no-render' not in sys.argv)
        card['final_video'] = {'path': str(final) if final else None, 'from': how}
        if final is None:
            reasons.append(f'no final video ({how})')
        else:
            orig = original_video(task)
            g = subprocess.run([sys.executable, str(HERE / 'render-gate.py'), str(final), str(orig), '--json'],
                               capture_output=True, text=True)
            try:
                card['gate'] = json.loads(g.stdout)
            except json.JSONDecodeError:
                card['gate'] = {'error': (g.stdout + g.stderr)[-400:]}
            card['gate_pass'] = g.returncode == 0
            if g.returncode != 0:
                reasons.append('the render gate fails')
            card['timing'] = timing(orig, final)
            card['local'] = local_defects(orig, final)
            if card['local']['spans']:
                reasons.append('local defects at ' + ', '.join(f"{x['from_s']}-{x['to_s']} s" for x in card['local']['spans']))
            if (card['timing']['correlation'] or 0) < MIN_CORR:
                reasons.append(f"motion correlation {card['timing']['correlation']} < {MIN_CORR}")
            dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of',
                                        'default=nw=1:nk=1', str(orig)], capture_output=True, text=True).stdout or 0)
            sheet(orig, final, run / 'sheet.jpg', dur)
    # The trace: cuts (hidden reads), leaks to clean, hidden files copied into the workspace.
    tr = run / 'trace'
    shutil.rmtree(tr, ignore_errors=True)
    scan = subprocess.run(['node', str(HERE / 'recon-trace.mjs'), 'scan', str(run / 'session.jsonl'), str(tr)],
                          capture_output=True, text=True)
    lines = [l for l in scan.stdout.splitlines() if l.startswith('{')]
    if len(lines) >= 2:
        q, c = json.loads(lines[0]), json.loads(lines[1])
        card['trace'] = {'steps': c.get('steps'), 'cut_calls': c.get('cutCalls'), 'leaky_parts': c.get('leakyParts'),
                         'asides': c.get('asides'), 'copied_in': c.get('copiedIn'), 'errors': q.get('errors'),
                         'unfixed_error': q.get('unfixedError'), 'renders': q.get('renders'), 'looks': q.get('looks'),
                         'homemade_tools': q.get('homemadeTools')}
        if c.get('copiedIn'):
            reasons.append(f"hidden files copied into the workspace: {c['copiedIn'][:3]}")
    else:
        card['trace'] = {'error': (scan.stdout + scan.stderr)[-300:]}
    card['verdict'] = 'PASS' if not reasons else 'FAIL'
    card['reasons'] = reasons
    (run / 'scorecard.json').write_text(json.dumps(card, indent=1))
    if '--json' in sys.argv:
        print(json.dumps(card, indent=1))
    else:
        t = card.get('timing', {})
        print(f"{card['run']} {card['task']}: {card['verdict']} | {s['calls']} calls, {s['wall_min']} min "
              f"(model {s['model_min']}, tools {s['tool_min']}), presented {s['presented']} | "
              f"gate {'pass' if card.get('gate_pass') else 'fail'}, corr {t.get('correlation')}, "
              f"windows {t.get('windows_within_0.25s')}" + (f" | {'; '.join(reasons)}" if reasons else ''))


if __name__ == '__main__':
    main()
