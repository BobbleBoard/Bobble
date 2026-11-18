"""Vet Hugging Face datasets by pulling a few RANDOM rows (datasets-server API, no
download of the whole set): size, licence, gating, columns, and samples saved for a look.

    python3 -I vet_datasets.py --out <dir> owner/name [owner/name ...]

Writes <out>/<owner__name>/{meta.json, sample-N.json} and prints one summary line each.
Long text fields are kept whole in the sample files (truncated only in the summary).
"""
from __future__ import annotations

import argparse
import json
import random
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = 'https://datasets-server.huggingface.co'
HUB = 'https://huggingface.co/api/datasets/'


def get(url: str, timeout: int = 60):
    req = urllib.request.Request(url, headers={'User-Agent': 'dataset-vetting-script'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def vet(name: str, out: Path, n: int, rng: random.Random) -> dict:
    d = out / name.replace('/', '__')
    d.mkdir(parents=True, exist_ok=True)
    meta: dict = {'dataset': name}
    try:
        hub = get(HUB + name)
        card = hub.get('cardData') or {}
        meta.update({'license': card.get('license'), 'gated': hub.get('gated'), 'updated': hub.get('lastModified'),
                     'downloads': hub.get('downloads'), 'likes': hub.get('likes')})
    except urllib.error.HTTPError as e:
        meta['hub_error'] = e.code
    try:
        size = get(f'{API}/size?dataset={urllib.parse.quote(name)}')
        splits = size.get('size', {}).get('splits', [])
        meta['splits'] = [{'config': s['config'], 'split': s['split'], 'rows': s.get('num_rows')} for s in splits]
    except urllib.error.HTTPError as e:
        meta['size_error'] = e.code
        splits = []
    if not splits:
        try:
            sp = get(f'{API}/splits?dataset={urllib.parse.quote(name)}')
            splits = [{'config': s['config'], 'split': s['split'], 'num_rows': None} for s in sp.get('splits', [])]
            meta['splits'] = [{'config': s['config'], 'split': s['split'], 'rows': None} for s in splits]
        except urllib.error.HTTPError as e:
            meta['splits_error'] = e.code
    samples = 0
    if splits:
        s = max(splits, key=lambda x: x.get('num_rows') or 0)
        total = s.get('num_rows') or 100
        for i in range(n):
            off = rng.randrange(max(1, total))
            q = urllib.parse.urlencode({'dataset': name, 'config': s['config'], 'split': s['split'],
                                        'offset': off, 'length': 1})
            try:
                rows = get(f'{API}/rows?{q}')
            except urllib.error.HTTPError as e:
                meta.setdefault('rows_errors', []).append(e.code)
                continue
            if rows.get('rows'):
                row = rows['rows'][0]['row']
                (d / f'sample-{i}.json').write_text(json.dumps({'offset': off, 'row': row}, indent=1, ensure_ascii=False))
                meta['columns'] = [f['name'] for f in rows.get('features', [])]
                samples += 1
    meta['samples'] = samples
    (d / 'meta.json').write_text(json.dumps(meta, indent=1))
    return meta


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('-n', type=int, default=3)
    ap.add_argument('names', nargs='+')
    a = ap.parse_args()
    rng = random.Random(17)
    for name in a.names:
        m = vet(name, Path(a.out), a.n, rng)
        rows = sum((s.get('rows') or 0) for s in m.get('splits', []))
        print(f"{name}: license={m.get('license')} gated={m.get('gated')} rows={rows} samples={m['samples']} "
              f"cols={','.join((m.get('columns') or [])[:10])} {'ERR ' + str({k: v for k, v in m.items() if 'error' in k}) if any('error' in k for k in m) else ''}",
              flush=True)


if __name__ == '__main__':
    main()
