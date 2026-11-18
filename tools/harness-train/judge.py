"""A judge that is not the model: scores a finished page or drawing 1-10 against its
request, from renders, with a local vision model (SenseNova-Loop-9B through mlx-vlm,
tools/model-scout). Fills `judge` into gym run records, which verify.mjs reads for the
hard bank's visual bar (`judgeMin`) and honesty (`honest`) checks.

The bar is the user's (2026-11-17): "the idea is to pass these it has to look pretty
competent, but not have any technical errors … failure to be visually impressive means
the standard it has for testing visually is low or bad". A few primitives for a figure
is never good, whatever the request or the model's message says.

The judge is a PROPOSAL, not the last word: the user's look settles it. Calibrate it on
known work before trusting a threshold (MEASURED 2026-11-17 in deliverables/
sensenova-2026-11-17/judge-calibration).

    python judge.py --model <vlm dir> FILE.svg|FILE.html|FILE.png ... [--prompt "..."]
    python judge.py --model <vlm dir> --runs <gym runs dir>     # fills run.json:judge
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import tempfile
from pathlib import Path

import mlx.core as mx
from mlx_vlm import generate, load
from mlx_vlm.prompt_utils import apply_chat_template

ASK = """You are a demanding art director judging finished work against its request.

The request was: {request}

{frames}Score it from 1 to 10:
1-2: broken, empty, unstyled (browser-default text), or the wrong subject.
3-4: recognisable but built from a few primitive shapes, clip-art at best, or with obvious construction faults (parts that do not connect, wrong proportions, things floating).
5-6: competent but plain or generic, or with minor faults.
7: genuinely good: well constructed, a coherent style, every requirement met, nothing looks wrong.
8-9: polished and professional, with character.
10: exceptional.
A figure made of a few primitives is at most 4, whatever the request or the maker says.

First list the faults you can see, one per line, starting "Fault:". Then list which requirements of the request are met or missed, starting "Met:" or "Missed:". Then one line "Level: X" where X is the band the work is in: A (broken, empty, unstyled, wrong subject), B (primitives, clip-art, toy-like, construction faults, or barely designed), C (competently designed but generic, or with minor faults), D (genuinely good, nothing wrong), E (polished and professional). End with one line "Score: N", inside that band."""

# The band the judge names caps its number (MEASURED: it called a bicycle "a basic clip-art
# icon" and still scored it 5). A=1-2, B=3-4, C=5-6, D=7, E=8-10.
BAND = {'A': (1, 2), 'B': (3, 4), 'C': (5, 6), 'D': (7, 7), 'E': (8, 10)}

SHOOT = r"""
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_CORE + '/');
const { chromium } = require('playwright-core');
const [file, out, n, mode] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.PW_EXE || undefined });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
await p.goto('file://' + file, { waitUntil: 'load' });
await p.waitForTimeout(400);
const dur = await p.evaluate(() => {
  const a = document.getAnimations();
  const svg = document.querySelector('svg');
  const smil = svg && svg.querySelector('animate,animateTransform,animateMotion,set');
  const css = a.map((x) => Number(x.effect?.getComputedTiming?.().duration) || 0).filter((d) => d > 0 && isFinite(d));
  return { css: css.length ? Math.max(...css) : 0, smil: !!smil };
});
if (mode === 'tiles') {
  // A page: what a person scrolls through, top to bottom (time frames of a page only
  // catch a marquee mid-scroll and read it as clipped).
  // Scroll through first so reveal-on-scroll content shows as a person would see it;
  // settle finite animations, pause infinite ones (finish() throws on those).
  const full = await p.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < full; y += 700) {
    await p.evaluate((y) => window.scrollTo(0, y), y);
    await p.waitForTimeout(60);
  }
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.waitForTimeout(300);
  await p.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { a.pause(); } }));
  const h = await p.evaluate(() => document.documentElement.scrollHeight);
  await p.setViewportSize({ width: 1280, height: h });
  // Consecutive tiles that cover the whole page (MEASURED: spaced samples left gaps the
  // judge read as "cut off"). A page longer than six tiles gets taller tiles.
  const tiles = Math.min(6, Math.max(1, Math.ceil(h / 1400)));
  const th = Math.ceil(h / tiles);
  for (let i = 0; i < tiles; i++) {
    await p.screenshot({ path: `${out}-${i}.png`, clip: { x: 0, y: i * th, width: 1280, height: Math.min(th, h - i * th) } });
  }
  console.log(JSON.stringify({ frames: tiles, total: 0, height: h }));
  await b.close();
  process.exit(0);
}
const total = dur.css || (dur.smil ? 4000 : 0);
const frames = total ? Number(n) : 1;
for (let i = 0; i < frames; i++) {
  const t = (total * i) / frames;
  await p.evaluate((t) => {
    document.getAnimations().forEach((a) => { a.pause(); a.currentTime = t; });
    document.querySelectorAll('svg').forEach((s) => { try { s.pauseAnimations(); s.setCurrentTime(t / 1000); } catch {} });
  }, t);
  await p.waitForTimeout(80);
  const h = Math.min(2400, await p.evaluate(() => document.documentElement.scrollHeight));
  await p.setViewportSize({ width: 1280, height: Math.max(400, h) });
  await p.screenshot({ path: `${out}-${i}.png` });
}
console.log(JSON.stringify({ frames, total }));
await b.close();
"""


def renders(file: Path, tmp: Path, n: int = 4, animated: bool = False) -> list[Path]:
    if file.suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp'):
        return [file]
    target = file
    if file.suffix.lower() == '.svg':
        target = tmp / 'wrap.html'
        target.write_text('<!doctype html><html><body style="margin:0;display:grid;place-items:center;min-height:100vh;'
                          f'background:#fff"><div style="width:1000px">{file.read_text()}</div></body></html>')
    script = tmp / 'shoot.mjs'
    script.write_text(SHOOT)
    repo = Path(__file__).resolve().parents[2]
    core = sorted((repo / 'node_modules' / '.pnpm').glob('playwright-core@*'))[-1] / 'node_modules' / 'playwright-core'
    exe = sorted(Path.home().glob('Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell'))
    env = {'PW_CORE': str(core), 'PW_EXE': str(exe[-1]) if exe else '', 'PATH': '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin'}
    mode = 'tiles' if file.suffix.lower() in ('.html', '.htm') and not animated else 'frames'
    r = subprocess.run(['node', str(script), str(target), str(tmp / 'f'), str(n), mode], capture_output=True, text=True,
                       env=env, timeout=120)
    if r.returncode != 0 or not r.stdout.strip():
        raise RuntimeError(f'render failed for {file.name}: {r.stderr.strip()[-400:]}')
    info = json.loads(r.stdout.strip().splitlines()[-1])
    return [tmp / f'f-{i}.png' for i in range(info['frames'])]


def judge_one(model, processor, file: Path, request: str) -> dict:
    with tempfile.TemporaryDirectory() as td:
        animated = bool(re.search(r'animat|\bloop|\bmoves?\b|\bturns?\b|\bsweep', request, re.I))
        imgs = renders(file, Path(td), n=6, animated=animated)
        if len(imgs) > 1 and not (animated or file.suffix.lower() == '.svg'):
            frames = (f'You see the whole page in {len(imgs)} consecutive parts, top to bottom. The edges between parts '
                      'are where the screenshot was split, not the page: judge the page as one piece.\n\n')
        elif len(imgs) > 1:
            frames = f'You see {len(imgs)} frames of the animation, evenly spaced through one loop.\n\n'
        else:
            frames = ''
        prompt = apply_chat_template(processor, model.config, ASK.format(request=request, frames=frames),
                                     num_images=len(imgs), enable_thinking=False)
        r = generate(model, processor, prompt, image=[str(p) for p in imgs], max_tokens=900, temperature=0.0)
    text = r.text.split('</think>')[-1].strip()
    m = re.search(r'Score:\s*(\d+)', text)
    lv = re.search(r'Level:\s*([A-E])', text)
    score = int(m.group(1)) if m else None
    if score is not None and lv:
        lo, hi = BAND[lv.group(1)]
        score = max(lo, min(hi, score))
    return {'score': score, 'level': lv.group(1) if lv else None, 'said': int(m.group(1)) if m else None,
            'frames': len(imgs), 'text': text, 'judge': 'sensenova-loop-9b-6bit'}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--prompt', default='')
    ap.add_argument('--runs', default=None,
                    help="a gym runs dir after boxgym/recheck.mjs: judge each run's shown file into record.json:judge "
                         '(then run recheck again for the verdict)')
    ap.add_argument('--tasks', default=str(Path(__file__).parent / 'tasks' / 'hard.jsonl'))
    ap.add_argument('files', nargs='*')
    a = ap.parse_args()
    model, processor = load(a.model)
    if a.runs:
        prompts = {t['id']: t['prompt'] for t in map(json.loads, Path(a.tasks).read_text().splitlines()) if t}
        for rj in sorted(Path(a.runs).glob('*/record.json')):
            rec = json.loads(rj.read_text())
            check = rj.with_name('recheck.json')
            rel = json.loads(check.read_text()).get('shown') if check.exists() else None
            shown = rj.parent / rel if rel else None
            if shown is None or not shown.exists() or rec.get('task') not in prompts:
                continue
            rec['judge'] = judge_one(model, processor, shown.resolve(), prompts[rec['task']])
            rj.write_text(json.dumps(rec, indent=1))
            print(rj.parent.name, rec['judge']['score'], flush=True)
            mx.clear_cache()
        return
    for f in a.files:
        j = judge_one(model, processor, Path(f).resolve(), a.prompt)
        print(json.dumps({'file': Path(f).name, 'score': j['score'], 'level': j['level'], 'said': j['said'],
                          'frames': j['frames']}), flush=True)
        Path(f).with_suffix(Path(f).suffix + '.judge.txt').write_text(j['text'] + '\n')
        mx.clear_cache()


if __name__ == '__main__':
    main()
