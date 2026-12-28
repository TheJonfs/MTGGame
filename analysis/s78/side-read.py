# -*- coding: utf-8 -*-
"""S74 Part 3 (ADR-205): what sideboarding costs a list. For each list with a built fifteen in a format:
   base (the field sideboards as it does), unb (this list never sideboards), four (this list never cuts a four-of).
   The arms share a seed, so match i of a pairing is the same match; a difference is the mean of per-match
   differences, its error 1.96 sd/sqrt(n). python3 analysis/s74/side-read.py <format> [...]"""
import json, glob, sys, math, os
D = os.environ.get('SIDE_DIR', 'analysis/s78/side') + '/rr'
def load(tag, me):
    fs = sorted(glob.glob(f'{D}/{tag}_[0-9].json')); assert len(fs) == 5, (tag, fs)
    ms = {}
    for f in fs:
        for g in json.load(open(f))['results']:
            if g.get('match') is None or me not in (g['a'], g['b']): continue
            ms.setdefault((g['a'], g['b'], g['match']), []).append(g)
    out = {}
    for (a, b, m), gs in ms.items():
        side = 'a' if a == me else 'b'; opp = b if a == me else a
        pts = lambda g: 1.0 if g['winner'] == side else 0.5 if g['winner'] == 'draw' else 0.0
        w = sum(pts(g) for g in gs); l = len(gs) - w
        g1 = [pts(g) for g in gs if g['gameNo'] == 0]
        assert (opp, m) not in out, (tag, opp, m)
        out[(opp, m)] = dict(match=1.0 if w > l else 0.5 if w == l else 0.0, g1=g1[0], later=[pts(g) for g in gs if g['gameNo'] != 0])
    return out
def paired(vals):
    n = len(vals); m = sum(vals) / n; sd = math.sqrt(sum((v - m) ** 2 for v in vals) / (n - 1)) if n > 1 else 0
    return 100 * m, 196 * sd / math.sqrt(n)
rate = lambda xs: 100 * sum(xs) / len(xs) if xs else float('nan')
for fmt in sys.argv[1:]:
    lists = sorted({os.path.basename(f)[len(fmt) + 1:-len('-unb_0.json')] for f in glob.glob(f'{D}/{fmt}-*-unb_0.json')})
    print(f"## {fmt}: what its own sideboard is worth to a list (matches; positive = sideboarding helps)\n")
    print("| list | not boarding | boarding | sideboard worth | later games: off -> on | with the four-of floor | floor against today | game one same |")
    print("|---|---|---|---|---|---|---|---|")
    rows = []
    for l in lists:
        B, U = load(f'{fmt}-{l}-base', l), load(f'{fmt}-{l}-unb', l)
        F = load(f'{fmt}-{l}-four', l) if glob.glob(f'{D}/{fmt}-{l}-four_0.json') else None
        ks = sorted(set(B) & set(U)); assert len(ks) == len(B) == len(U), (l, len(B), len(U), len(ks))
        d, e = paired([B[k]['match'] - U[k]['match'] for k in ks])
        same = sum(B[k]['g1'] == U[k]['g1'] for k in ks) / len(ks)
        lat = lambda X: rate([x for k in ks for x in X[k]['later']])
        if F: assert set(F) == set(B); df, ef = paired([F[k]['match'] - B[k]['match'] for k in ks])
        rows.append((d, f"| {l} | {rate([U[k]['match'] for k in ks]):.1f} | {rate([B[k]['match'] for k in ks]):.1f} | {d:+.1f} ± {e:.1f} | {lat(U):.1f} -> {lat(B):.1f} | " + (f"{rate([F[k]['match'] for k in ks]):.1f} | {df:+.1f} ± {ef:.1f}" if F else "- | -") + f" | {100*same:.0f}% |"))
        opp = sorted({k[0] for k in ks}); worst = []
        for o in opp:
            kk = [k for k in ks if k[0] == o]; dd, ee = paired([B[k]['match'] - U[k]['match'] for k in kk])
            if abs(dd) > ee: worst.append((dd, f"{o} {dd:+.0f}±{ee:.0f}"))
        rows[-1] += (l, ', '.join(s for _, s in sorted(worst)) or 'none')
    for r in sorted(rows): print(r[1])
    print("\nPairings where the sideboard's worth is clear of error:")
    for r in sorted(rows): print(f"- {r[2]}: {r[3]}")
    print()
