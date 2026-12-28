#!/usr/bin/env python3
"""S78: trial rows pooled over seeds 91 and 173 (ADR-168), and each seed alone — seed 91 picked the row, so seed 173 is the clean read.
  python3 analysis/s78/pool.py <rows.txt> [seeds]     '!' = an opponent lost clear of its own error"""
import json, glob, sys, math
rows = [l.split() for l in open(sys.argv[1]) if l.strip() and l[0] != '#']; seeds = (sys.argv[2] if len(sys.argv) > 2 else '91,173').split(',')
T = sys.argv[3] if len(sys.argv) > 3 else "analysis/s78/trials2"
def load(p, me):
    ms = {}
    for f in glob.glob(p + '_*.json'):
        for g in json.load(open(f))['results']:
            if g.get('match') is not None: ms.setdefault((g['a'], g['b'], g['match']), []).append(g)
    out = {}
    for (a, b, m), gs in ms.items():
        s = 'a' if a == me else 'b'; w = sum(1 if g['winner'] == s else .5 if g['winner'] == 'draw' else 0 for g in gs); l = len(gs) - w
        out[(b if a == me else a, a, b, m)] = 1 if w > l else .5 if w == l else 0
    return out
def pr(v):
    n = len(v); m = sum(v) / n; return 100 * m, 196 * math.sqrt(sum((x - m) ** 2 for x in v) / (n - 1) / n)
for f, k, tag, sw in rows:
    D = {}; per = []; B0 = []; S0 = []
    for s in seeds:
        d = f'{T}/{f}-{k}'; B, S = load(f'{d}/base-s{s}', k), load(f'{d}/{tag}-s{s}', k)
        if not S: per.append(f's{s} none'); continue
        assert B.keys() == S.keys(), (f, k, tag, s, len(B), len(S))
        per.append('s%s %+.1f+/-%.1f' % ((s,) + pr([S[x] - B[x] for x in B])))
        for x in B: D.setdefault(x[0], []).append(S[x] - B[x]); B0.append(B[x]); S0.append(S[x])
    if not S0: print(f, k, tag, 'nothing yet'); continue
    e, r = pr([x for v in D.values() for x in v]); o = {x: pr(v) for x, v in D.items()}
    bad = [f'{x} {a:+.0f}+/-{b:.0f}' for x, (a, b) in sorted(o.items(), key=lambda i: i[1]) if a + b < 0]
    print(f'{f}:{k} {tag}: {100*sum(B0)/len(B0):.1f} -> {100*sum(S0)/len(S0):.1f}  {e:+.1f}+/-{r:.1f} [{", ".join(per)}] {"CLEARS" if e >= 2 and e > r else "below"}{"  ! " + ", ".join(bad) if bad else ""}')
