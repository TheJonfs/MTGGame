# -*- coding: utf-8 -*-
"""S76 Part 4, Chris's test of Volmaw's rule: the mill lists' share of the top six; each list's rate on the play
against on the draw (the format's mean gap, and the gap in mill mirrors); the turn the game ends, by how; and whether
any list that is not a mill list holds 50 against the mill lists.
  python3 analysis/s76/gates/volmaw-test.py <format> <mill keys, comma> [<other format> ...]   (game-one shards in analysis/s76/record/rr)"""
import json, glob, sys, collections, math
D = 'analysis/s76/record/rr'
def games(f):
    out = []
    for p in sorted(glob.glob(f'{D}/{f}-g1_[0-9].json')): out += json.load(open(p))['results']
    return out
def pct(w, n): return f"{100*w/n:.1f}" if n else "—"
fmt, mill = sys.argv[1], set(sys.argv[2].split(','))
G = games(fmt)
names = {}
try:
    for l in json.load(open(f'data/convocation/formats/{fmt}/lists.json'))['lists']: names[l['key']] = l['name'].replace(' (working name)', '')
except Exception: pass
nm = lambda k: names.get(k, k) + (' (Sultai)' if k == 'undertowg' else '')
# seat 0 is on the play in a game one; seatA says which seat list `a` sat in
def rows(G):
    r = collections.defaultdict(lambda: [0, 0, 0, 0])  # play wins, play games, draw wins, draw games
    for g in G:
        for me, seat in ((g['a'], g['seatA']), (g['b'], 1 - g['seatA'])):
            w = 1.0 if g['winner'] == ('a' if me == g['a'] else 'b') else 0.5 if g['winner'] == 'draw' else 0.0
            if g['a'] == g['b']: continue
            x = r[me]
            if seat == 0: x[0] += w; x[1] += 1
            else: x[2] += w; x[3] += 1
    return r
def play_gap(G):
    w = n = 0
    for g in G:
        n += 1; pw = 'a' if g['seatA'] == 0 else 'b'
        w += 1.0 if g['winner'] == pw else 0.5 if g['winner'] == 'draw' else 0.0
    return w, n
r = rows(G); lists = sorted(r, key=lambda k: -(r[k][0] + r[k][2]) / (r[k][1] + r[k][3]))
print(f"### {fmt}: {len(G)} game ones\n")
print("| list | game one | on the play | on the draw | gap | against the mill lists |"); print("|---|---|---|---|---|---|")
for k in lists:
    x = r[k]; vm = [0, 0]
    for g in G:
        if k not in (g['a'], g['b']) or g['a'] == g['b']: continue
        o = g['b'] if g['a'] == k else g['a']
        if o in mill and k not in mill:
            vm[1] += 1; vm[0] += 1.0 if g['winner'] == ('a' if g['a'] == k else 'b') else 0.5 if g['winner'] == 'draw' else 0.0
    print(f"| {'**' if k in mill else ''}{nm(k)}{'**' if k in mill else ''} | {pct(x[0]+x[2], x[1]+x[3])} | {pct(x[0], x[1])} | {pct(x[2], x[3])} | {100*(x[0]/x[1]-x[2]/x[3]):+.1f} | {pct(*vm) if k not in mill else 'a mill list'} |")
w, n = play_gap(G); print(f"\n**The play wins {pct(w, n)}%** of all games (a gap of {2*(100*w/n-50):+.1f} between play and draw; ± {196*0.5/math.sqrt(n):.1f}).")
MM = [g for g in G if g['a'] in mill and g['b'] in mill]; w, n = play_gap(MM)
print(f"**In mill mirrors the play wins {pct(w, n)}%** ({n} games; a gap of {2*(100*w/n-50):+.1f}; ± {2*196*0.5/math.sqrt(n):.1f} on the gap)." if n else "No mill mirrors.")
NM = [g for g in G if g['a'] not in mill and g['b'] not in mill]; w, n = play_gap(NM)
print(f"Between two lists that are not mill lists the play wins {pct(w, n)}% ({n} games; a gap of {2*(100*w/n-50):+.1f}).")
XM = [g for g in G if (g['a'] in mill) != (g['b'] in mill)]; mw = sum(1.0 if g['winner'] == ('a' if g['a'] in mill else 'b') else 0.5 if g['winner'] == 'draw' else 0 for g in XM)
print(f"A mill list against a list that is not: the mill list wins {pct(mw, len(XM))}% ({len(XM)} games).")
print("\n| how the game ended | games | share | mean turn |"); print("|---|---|---|---|")
by = collections.defaultdict(list)
for g in G: by[g['reason'] if g['winner'] != 'draw' else 'draw (' + g['reason'] + ')'].append(g['turns'])
for k, v in sorted(by.items(), key=lambda kv: -len(kv[1])): print(f"| {k} | {len(v)} | {pct(len(v), len(G))}% | {sum(v)/len(v):.1f} |")
print(f"| all | {len(G)} | | {sum(g['turns'] for g in G)/len(G):.1f} |")
dm = [g for g in G if g['reason'] == 'DECKED' and g['winner'] != 'draw']; bym = sum(1 for g in dm if (g['a'] if g['winner'] == 'a' else g['b']) in mill)
print(f"\nOf {len(dm)} games won by decking, a mill list won {bym}; a list that is not a mill list won {len(dm)-bym}.")
for other in sys.argv[3:]:
    O = games(other)
    if not O: continue
    w, n = play_gap(O); dk = sum(1 for g in O if g['reason'] == 'DECKED')
    print(f"\nFor comparison, {other} (sixty cards): the play wins {pct(w, n)}% ({n} games; gap {2*(100*w/n-50):+.1f}); {pct(dk, n)}% of games end by decking; mean turn {sum(g['turns'] for g in O)/n:.1f}.")
