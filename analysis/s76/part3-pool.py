# -*- coding: utf-8 -*-
"""S76 Part 3: a swap's two seeds pooled, paired (ADR-202).  python3 analysis/s76/part3-pool.py <list> <tag>"""
import json, glob, sys, math
me, tag = sys.argv[1:3]
def load(prefix):
    ms = {}
    fs = sorted(glob.glob(prefix + '_[0-9].json')); assert len(fs) == 5, (prefix, fs)
    for f in fs:
        for g in json.load(open(f))['results']:
            if g.get('match') is None: continue
            ms.setdefault((g['a'], g['b'], g['match']), []).append(g)
    out = {}
    for (a, b, m), gs in ms.items():
        side = 'a' if a == me else 'b'; opp = b if a == me else a
        w = sum(1.0 if g['winner'] == side else 0.5 if g['winner'] == 'draw' else 0.0 for g in gs); l = len(gs) - w
        out[(opp, m)] = 1.0 if w > l else 0.5 if w == l else 0.0
    return out
def paired(v):
    n = len(v); m = sum(v) / n; sd = math.sqrt(sum((x - m) ** 2 for x in v) / (n - 1)); return 100 * m, 196 * sd / math.sqrt(n)
allv, hr = [], []
for s in (91, 92):
    d = f'analysis/s73/audit/sultai-{me}-s76'; B, S = load(f'{d}/base-s{s}'), load(f'{d}/{tag}-s{s}')
    assert set(B) == set(S)
    allv += [S[k] - B[k] for k in B]; hr += [S[k] - B[k] for k in B if k[0] == 'hydrorock']
d, e = paired(allv); h, he = paired(hr)
print(f"sultai:{me} {tag}, seeds 91 and 92 pooled: {d:+.1f} ± {e:.1f} over {len(allv)} matches (lower bound {d-e:+.1f}); against Hydro Rock {h:+.1f} ± {he:.1f} over {len(hr)}")
