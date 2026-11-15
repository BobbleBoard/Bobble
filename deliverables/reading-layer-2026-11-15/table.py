"""The A/B table: layer off vs on, per question, from the probe's results files."""
import glob, json, sys

def rows(d):
    out = {}
    for f in glob.glob(f'{d}/results*.json'):
        for r in json.load(open(f))['rows']:
            out[r['id']] = r
    return out

off, on = rows(sys.argv[1]), rows(sys.argv[2])
print('| Question | Off: right, time, calls, peak context, prefill | On: right, time, calls, peak context, prefill |')
print('|---|---|---|')
tot = {'off': [0, 0, 0], 'on': [0, 0, 0]}
for q in ['status-deep', 'status-early', 'roadmap', 'page', 'page-long']:
    cells = []
    for name, d in (('off', off), ('on', on)):
        r = d.get(q)
        if r is None:
            cells.append('—'); continue
        cells.append(f"{'right' if r['right'] else 'WRONG'}, {r['secs']} s, {len(r['calls'])} calls, {r['peakContext']:,}, {r['freshPrefill']:,}")
        tot[name][0] += r['secs']; tot[name][1] += r['freshPrefill']; tot[name][2] += len(r['calls'])
    print(f'| {q} | ' + ' | '.join(cells) + ' |')
print(f"| **total** | {tot['off'][0]} s, {tot['off'][2]} calls, {tot['off'][1]:,} prefilled | {tot['on'][0]} s, {tot['on'][2]} calls, {tot['on'][1]:,} prefilled |")
