# -*- coding: utf-8 -*-
"""S76 Part 1 (from S74): a book measured on against off for one list, paired game ones (the arms share a seed; game i of a
pairing in a shard is the same deal).  python3 analysis/s74/onoff-read.py <book> <fmt:list> [...]"""
import json, glob, sys, math, collections
D = 'analysis/s76/books/rr'; book = sys.argv[1]
def load(tag, me):
    out = {}; reasons = collections.Counter()
    for f in sorted(glob.glob(f'{D}/{tag}_[0-9].json')):
        n = collections.Counter()
        for g in json.load(open(f))['results']:
            if me not in (g['a'], g['b']): continue
            side = 'a' if g['a'] == me else 'b'; opp = g['b'] if side == 'a' else g['a']
            k = (f[-6], opp, g['a'], n[(g['a'], g['b'])]); n[(g['a'], g['b'])] += 1
            w = 1.0 if g['winner'] == side else 0.5 if g['winner'] == 'draw' else 0.0
            out[k] = w; reasons[('win ' if w == 1 else 'loss ' if w == 0 else 'draw ') + g['reason']] += 1
    return out, reasons
print("| list | off | on | difference | lost by decking: off -> on | won by decking: off -> on | n |"); print("|---|---|---|---|---|---|---|")
tot = []
for fl in sys.argv[2:]:
    f, l = fl.split(':'); on, ron = load(f'b{book}-{f}-{l}-on', l); off, roff = load(f'b{book}-{f}-{l}-off', l)
    ks = sorted(set(on) & set(off)); assert len(ks) == len(on) == len(off), (fl, len(on), len(off), len(ks))
    d = [on[k] - off[k] for k in ks]; tot += d; n = len(d); m = sum(d) / n; sd = math.sqrt(sum((v - m) ** 2 for v in d) / (n - 1))
    r = lambda X: 100 * sum(X[k] for k in ks) / n
    print(f"| {fl} | {r(off):.1f} | {r(on):.1f} | {100*m:+.1f} ± {196*sd/math.sqrt(n):.1f} | {roff['loss DECKED']} -> {ron['loss DECKED']} | {roff['win DECKED']} -> {ron['win DECKED']} | {n} |")
n = len(tot); m = sum(tot) / n; sd = math.sqrt(sum((v - m) ** 2 for v in tot) / (n - 1))
print(f"\npooled {100*m:+.2f} ± {196*sd/math.sqrt(n):.2f} over {n} paired game ones")
