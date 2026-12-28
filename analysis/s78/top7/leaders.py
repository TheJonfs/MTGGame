"""Each format's leading list: its worst matchups in the recorded table (60 matches a pairing, seed 91)."""
import json,glob,collections,re,os
S='analysis/s78/tables/rr/'; F=sorted({re.match(r'(.+)-m_\d+\.json',os.path.basename(f)).group(1) for f in glob.glob(S+'*-m_*.json')})
for f in F:
    G=collections.defaultdict(list)
    for x in glob.glob(f'{S}{f}-m_*.json'):
        for g in json.load(open(x))['results']: G[g['a'],g['b'],g['match']].append(g)
    W=collections.defaultdict(list)
    for (a,b,_),gs in G.items():
        w=sum(1. if g['winner']=='a' else .5 if g['winner']=='draw' else 0. for g in gs); p=1. if 2*w>len(gs) else .5 if 2*w==len(gs) else 0.
        W[a,b].append(p); W[b,a].append(1-p)
    m=lambda a,b:100*sum(W[a,b])/len(W[a,b]); L={k[0] for k in W}; av={a:sum(m(a,b) for b in L if b!=a)/(len(L)-1) for a in L}
    t,u=sorted(L,key=lambda a:-av[a])[:2]; o=sorted((m(t,b),b) for b in L if b!=t)
    print(f'{f:15} {len(L)} lists  {t} {av[t]:.1f} (next {u} {av[u]:.1f})  under 50: {sum(x<50 for x,_ in o)}  worst: '+', '.join(f'{b} {x:.0f}' for x,b in o[:3]))
