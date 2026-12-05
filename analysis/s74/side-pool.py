# -*- coding: utf-8 -*-
"""S74 Part 3: pool the per-list rows of side-read.md (pilot 187) and side-read-190.md (pilot 190).
   python3 analysis/s74/side-pool.py"""
import re, math
rows = []
for f, pilot in (('analysis/s74/side-read.md', 187), ('analysis/s74/side-read-190.md', 190)):
    fmt = None
    for ln in open(f):
        m = re.match(r'## ([\w-]+):', ln)
        if m: fmt = m.group(1); continue
        c = [x.strip() for x in ln.strip().strip('|').split('|')]
        if fmt and len(c) == 8 and re.match(r'[+-]\d', c[3]):
            w, we = map(float, re.match(r'([+-][\d.]+) ± ([\d.]+)', c[3]).groups())
            fl = re.match(r'([+-][\d.]+) ± ([\d.]+)', c[6])
            rows.append(dict(fmt=fmt, l=c[0], pilot=pilot, unb=float(c[1]), base=float(c[2]), w=w, we=we,
                             f=float(fl.group(1)) if fl else None, fe=float(fl.group(2)) if fl else None))
keys = [(r['fmt'], r['l']) for r in rows]; assert len(keys) == len(set(keys)), 'a list read twice'
print(len(rows), 'lists')
def pool(xs):  # xs: (value, 95% error); equal weights
    n = len(xs); m = sum(v for v, _ in xs) / n; e = math.sqrt(sum(e * e for _, e in xs)) / n; return m, e, n
print('sideboard worth, all: %+.2f ± %.2f (n=%d)' % pool([(r['w'], r['we']) for r in rows]))
print('worth: clear positive %d, clear negative %d, <= -2 %d, >= +2 %d' % (
    sum(r['w'] > r['we'] for r in rows), sum(-r['w'] > r['we'] for r in rows), sum(r['w'] <= -2 for r in rows), sum(r['w'] >= 2 for r in rows)))
# what chance alone would give: sd of worths against the mean error
m = sum(r['w'] for r in rows) / len(rows); sd = math.sqrt(sum((r['w'] - m) ** 2 for r in rows) / (len(rows) - 1))
print('spread of worths sd %.2f; mean per-list error as sd %.2f' % (sd, sum(r['we'] for r in rows) / len(rows) / 1.96))
fl = [r for r in rows if r['f'] is not None and r['fe'] > 0]
print('floor bites on %d lists (no change on %d)' % (len(fl), len(rows) - len(fl)))
print('floor vs today, where it bites: %+.2f ± %.2f (n=%d)' % pool([(r['f'], r['fe']) for r in fl]))
wl = [r for r in rows if r['w'] <= -2]
print('floor on the worklist (worth <= -2): %+.2f ± %.2f (n=%d)' % pool([(r['f'], r['fe']) for r in wl if r['fe']]) if any(r['fe'] for r in wl) else 'none')
good = [r for r in fl if r['w'] >= 2]
print('floor on lists that sideboard well (worth >= +2): %+.2f ± %.2f (n=%d)' % pool([(r['f'], r['fe']) for r in good]))
mid = [r for r in fl if -2 < r['w'] < 2]
print('floor on the rest: %+.2f ± %.2f (n=%d)' % pool([(r['f'], r['fe']) for r in mid]))
print('floor clear positive: ' + ', '.join(f"{r['fmt']}:{r['l']} {r['f']:+.1f}±{r['fe']:.1f}" for r in fl if r['f'] > r['fe']))
print('floor clear negative: ' + ', '.join(f"{r['fmt']}:{r['l']} {r['f']:+.1f}±{r['fe']:.1f}" for r in fl if -r['f'] > r['fe']))
print('\n| format | list | pilot | not boarding | boarding | sideboard worth | floor against today |\n|---|---|---|---|---|---|---|')
for r in sorted(rows, key=lambda r: r['w']):
    if r['w'] <= -2 or r['w'] >= 3:
        print(f"| {r['fmt']} | {r['l']} | {r['pilot']} | {r['unb']:.1f} | {r['base']:.1f} | {r['w']:+.1f} ± {r['we']:.1f} | " + (f"{r['f']:+.1f} ± {r['fe']:.1f}" if r['f'] is not None else '-') + ' |')
