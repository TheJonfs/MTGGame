# -*- coding: utf-8 -*-
"""S74 Part 7: the tables of record against the ones they replace (analysis/s74/record-prev/). python3 analysis/s74/record-diff.py"""
import json
FM = ['open', 'peasant', 'naya', 'esper', 'mardu', 'grixis', 'jund', 'jeskai', 'sultai', 'abzan', 'temur', 'bant', 'bodies', 'nothing-dear']
for f in FM:
    N = json.load(open(f'data/convocation/formats/{f}/matches.json'))['byList']; P = json.load(open(f'analysis/s74/record-prev/{f}-matches.json'))['byList']
    print(f"\n### {f}\n\n| list | matches | game one | was | move |\n|---|---|---|---|---|")
    for k in sorted(N, key=lambda k: -N[k]['matches']):
        p = P.get(k); print(f"| {k} | {N[k]['matches']:.1f} | {N[k]['gameOne']:.1f} | {p['matches'] if p else '—'} | {('%+.1f' % (N[k]['matches'] - p['matches'])) if p else 'new'} |")
