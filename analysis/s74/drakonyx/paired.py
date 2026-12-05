# Post-S74: Gr Drakonyx's own questions, paired game by game against the plain run on the same seed (--only drakonyx, 200 a pairing).
import json,glob,math,collections
R='analysis/s74/drakonyx/run/rr/'
def load(tag):
    out={}
    for f in sorted(glob.glob(R+tag+'_?.json')):
        n=collections.Counter()
        for g in json.load(open(f))['results']:
            k=(g['a'],g['b']); i=n[k]; n[k]+=1
            me='a' if g['a']=='drakonyx' else 'b'; opp=g['b'] if me=='a' else g['a']
            lg=g['logA'] if me=='a' else g['logB']
            out[(f[-6],k,i)]=(1 if g['winner']==me else 0,opp,lg)
    return out
def stat(xs):
    n=len(xs); m=sum(xs)/n; sd=math.sqrt(sum((x-m)**2 for x in xs)/(n-1)); return 100*m,196*sd/math.sqrt(n),n
print('| arm | seed | games | plain | arm | paired difference |'); print('|---|---|---|---|---|---|')
for tag,name in (('d3b2','3 Drakonyx, 2 Baloths'),('wurm','Pelakka Wurm → a second Baloths'),('f5m5','5 Forest, 5 Mountain (as he played it)')):
    pool=[]; byopp=collections.defaultdict(list)
    for s in ('91','56'):
        p=load('plain-'+s); a=load(tag+'-'+s); assert p.keys()==a.keys() and len(p)==2200
        d=[a[k][0]-p[k][0] for k in p]; pool+=d
        for k in p: byopp[p[k][1]].append(a[k][0]-p[k][0])
        m,e,n=stat(d); print(f"| {name} | {s} | {n} | {100*sum(v[0] for v in p.values())/n:.1f} | {100*sum(v[0] for v in a.values())/n:.1f} | {m:+.1f} ± {e:.1f} |")
    m,e,n=stat(pool); print(f"| **{name}** | pooled | {n} | | | **{m:+.1f} ± {e:.1f}** |")
    print('  by opponent: '+' · '.join(f"{o} {stat(v)[0]:+.1f}" for o,v in sorted(byopp.items(),key=lambda x:stat(x[1])[0])))
p={**{('91',)+k:v for k,v in load('plain-91').items()},**{('56',)+k:v for k,v in load('plain-56').items()}}
print('\nplain, 4,400 games: cast in % of games, and the win rate with / without')
for c in ('drakonyx','rampaging_baloths','pelakka_wurm','order_druid','earthrise'):
    w=[v[0] for v in p.values() if v[2]['cast'].get(c)]; o=[v[0] for v in p.values() if not v[2]['cast'].get(c)]
    print(f"- {c}: {100*len(w)/len(p):.0f}% · {100*sum(w)/len(w):.0f} / {100*sum(o)/len(o):.0f}")
bo=collections.defaultdict(list)
for v in p.values(): bo[v[1]].append(v[0])
print('game one by opponent: '+' · '.join(f"{o} {100*sum(v)/len(v):.0f}" for o,v in sorted(bo.items(),key=lambda x:-sum(x[1])/len(x[1]))))
