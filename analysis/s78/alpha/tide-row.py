#!/usr/bin/env python3
"""Does a guide row for the two sideboard Tidewalls earn its place? The adopted build with and without it, matches, seeds 91 and 173, wide opponents."""
import json,subprocess,math,os
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/alpha'; g=json.load(open(f'{D}/decks/tide.guide.json'))
A={'silt':['silt_spirit'],'ponder':['ponder','clique_caller','silt_spirit']}
for t,o in A.items(): json.dump(dict(rows=g['rows']+[{'in':'tidewall','n':2,'out':o,'when':['wide']}],only=True),open(f'{D}/decks/tide-{t}.guide.json','w'))
F='rabble br kindling kiln tally massacrats'.split()
def go(j):
    t,o,s=j; out=f'{D}/f/tide-{t}-s{s}_{o}.json'
    if os.path.exists(out): return
    r=subprocess.run(['pnpm','-s','open:rr','--format','grixis','--only','monoblue','--vs',o,'--deck',f'monoblue:{D}/decks/tide.json','--deck-side',f'{D}/decks/tide.side.json','--deck-guide',f'{D}/decks/tide-{t}.guide.json','--matches','160','--seed',s,'--out',out],capture_output=True,text=True); assert r.returncode==0,r.stderr[-400:]
with ThreadPoolExecutor(9) as ex: list(ex.map(go,[(t,o,s) for t in A for o in F for s in ('91','173')]))
def m(t,o):
    out=[];used=0
    for s in ('91','173'):
        w={}
        for x in json.load(open(f'{D}/f/{t}-s{s}_{o}.json'))['results']:
            me='a' if x['a']=='monoblue' else 'b'; w.setdefault(x['match'],[]).append(1 if x['winner']==me else .5 if x['winner']=='draw' else 0); used+=x['logA' if me=='a' else 'logB']['cast'].get('tidewall',0)
        out+=[1. if sum(v)>len(v)/2 else .5 if sum(v)==len(v)/2 else 0. for _,v in sorted(w.items())]
    return out,used
for t in A:
    T=[]
    for o in F:
        x,u=m('tide-'+t,o); b,ub=m('tide',o); d=[p-q for p,q in zip(x,b)]; T+=d; print(t,o,f'{100*sum(b)/len(b):.0f}->{100*sum(x)/len(x):.0f} tidewalls cast {ub}->{u}',end=' | ')
    mu=sum(T)/len(T); print(f'\n{t} {100*mu:+.1f} ± {100*math.sqrt(sum((v-mu)**2 for v in T))/len(T):.1f}')
