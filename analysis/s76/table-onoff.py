# -*- coding: utf-8 -*-
"""S76: a whole table's game ones, a rule off against on, paired game by game (the arms share a seed).
python3 analysis/s76/table-onoff.py <off-tag> <on-tag>   (shards in analysis/s76/books/rr)"""
import json, glob, sys, math, collections
D = 'analysis/s76/books/rr'
def load(tag):
    out = {}
    for f in sorted(glob.glob(f'{D}/{tag}_[0-9].json')):
        n = collections.Counter()
        for g in json.load(open(f))['results']:
            k = (f[-6], g['a'], g['b'], n[(g['a'], g['b'])]); n[(g['a'], g['b'])] += 1
            out[k] = 1.0 if g['winner'] == 'a' else 0.5 if g['winner'] == 'draw' else 0.0
    return out
off, on = load(sys.argv[1]), load(sys.argv[2]); ks = sorted(set(off) & set(on)); assert len(ks) == len(off) == len(on), (len(off), len(on), len(ks))
lists = sorted({k[1] for k in ks} | {k[2] for k in ks})
print("| list | off | on | difference | n |"); print("|---|---|---|---|---|")
rows = []
for l in lists:
    d = []; a = []; b = []
    for k in ks:
        if l == k[1]: d.append(on[k] - off[k]); a.append(off[k]); b.append(on[k])
        elif l == k[2]: d.append(off[k] - on[k]); a.append(1 - off[k]); b.append(1 - on[k])
    n = len(d); m = sum(d) / n; sd = math.sqrt(sum((v - m) ** 2 for v in d) / (n - 1))
    rows.append((100 * sum(b) / n, f"| {l} | {100*sum(a)/n:.1f} | {100*sum(b)/n:.1f} | {100*m:+.1f} ± {196*sd/math.sqrt(n):.1f} | {n} |"))
for _, r in sorted(rows, reverse=True): print(r)
ch = sum(1 for k in ks if on[k] != off[k]); print(f"\n{ch} of {len(ks)} games changed their result")
