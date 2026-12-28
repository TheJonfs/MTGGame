#!/usr/bin/env python3
"""S78: writes the adopted rows into the lists (two seeds pooled, analysis/s78/pool.py). Refuses to run twice."""
import json
cards = lambda i: json.load(open(f'data/cards/{i}.json'))['name']
cyc = {('peasant','wskies'):('king',66,72),('abzan','wskies'):('king',51,53),('peasant','mbc'):('lord',56,63),('grixis','mbc'):('lord',28,42),('esper','mbc'):('lord',36,44),('sultai','mbc'):('lord',37,46),
 ('grixis','kindling'):('primal',45,67),('jund','kindling'):('primal',38,51),('temur','kindling'):('primal',36,54),('naya','rabble'):('primal',53,61),('temur','rabble'):('primal',60,64),('jeskai','rabble'):('primal',65,72)}
G = {('hearthspire','muster'):'both',('hearthspire','reeve'):'three',('hearthspire','hydrorock'):'fillerduals',('hearthspire','drakonyx'):'cobrawurm',('hearthspire','abyssalume'):'dualcounter',('hearthspire','corona'):'fillerangels',
 ('burnfallow','muster'):'red',('burnfallow','hydrorock'):'twonekra',('burnfallow','reeve'):'ub',('burnfallow','marducontrol'):'mana',('burnfallow','pall'):'lord',('burnfallow','drakonyx'):'elder'}
rows = {}
for p in ('analysis/s78/cycle-173.txt','analysis/s78/gates/round2.txt'):
    for l in open(p):
        if l.strip() and l[0] != '#':
            f,k,t,sw = l.split()
            if (f,k) in cyc and cyc[f,k][0]==t or (f,k) in G and G[f,k]==t: rows[f,k]=(t,sw)
assert len(rows)==24, len(rows)
for f in sorted({f for f,_ in rows}):
    p=f'data/convocation/formats/{f}/lists.json'; d=json.load(open(p))
    for l in d['lists']:
        if (f,l['key']) not in rows: continue
        t,sw=rows[f,l['key']]; assert 'S78 (' not in l['source'],(f,l['key'])
        m={e['cardId']:e['count'] for e in l['decklist']}; total=sum(m.values())
        for one in sw.split(';'):
            a,n,b=one.split(':'); assert m[a]>=int(n); m[a]-=int(n); m[b]=m.get(b,0)+int(n)
        m={a:n for a,n in m.items() if n}; assert sum(m.values())==total==60 or total>60,(f,l['key'],total)
        if (f,l['key']) in G:
            x=json.load(open(f'analysis/s78/gates/r2/{f}-{l["key"]}-{t}.json')); assert {e['cardId']:e['count'] for e in x}==m
            try: l['sideboard']=json.load(open(f'analysis/s78/gates/r2/{f}-{l["key"]}-{t}.side.json'))
            except FileNotFoundError: pass
            why='built for the gate\'s rule'
        else: why='the basic-land cycle'
        l['decklist']=[{'cardId':a,'count':n} for a,n in m.items()]
        out=', '.join(f'{x.split(":")[1]} {cards(x.split(":")[2])} for {cards(x.split(":")[0])}' for x in sw.split(';'))
        l['source']=l['source'].rstrip()+f' S78 ({why}, two seeds): {out}.'
    open(p,'w').write(json.dumps(d,indent=1,ensure_ascii=False)); print(f,'written')
