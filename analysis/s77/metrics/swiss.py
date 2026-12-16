# Scratch (post-S77): what Swiss rounds do to a field's mix, from the table of record's pair rates alone.
# Flat seating (each seat a uniform list; the real seating leans a quarter of seats up and a quarter down), no rematch rule.
import json, math, random, sys
t=json.load(open('data/convocation/formats/open/matches.json'))
keys=[k for k in t['byList']]; n=len(keys); ix={k:i for i,k in enumerate(keys)}
P=[[0.5]*n for _ in range(n)]
for pk,v in t['byPair'].items():
    a,b=pk.split('|'); P[ix[a]][ix[b]]=v['w']/v['n']; P[ix[b]][ix[a]]=1-v['w']/v['n']
def mix(dial):
    w=[1/n]*n
    for _ in range(400):
        f=[math.exp(dial*(sum(w[b]*P[a][b] for b in range(n))-0.5)) for a in range(n)]; s=sum(f)
        w=[0.9*w[i]+0.1*f[i]/s for i in range(n)]
    return w
def event(seats,rounds,rng,top):
    lists=[rng.randrange(n) for _ in range(seats)]; pts=[0]*seats; faced=[0]*n
    for r in range(rounds):
        order=sorted(range(seats),key=lambda s:(-pts[s],rng.random()))
        for i in range(0,seats-1,2):
            a,b=order[i],order[i+1]
            if r==rounds-1 and i<top: faced[lists[a]]+=1; faced[lists[b]]+=1   # who sits at the leaders' tables in the last round
            if rng.random()<P[lists[a]][lists[b]]: pts[a]+=1
            else: pts[b]+=1
    order=sorted(range(seats),key=lambda s:(-pts[s],rng.random()))
    return lists,order,faced
def run(seats,rounds,events,top):
    rng=random.Random(7); t8=[0]*n; win=[0]*n; lead=[0]*n
    for _ in range(events):
        lists,order,faced=event(seats,rounds,rng,top)
        for s in order[:8]: t8[lists[s]]+=1
        win[lists[order[0]]]+=1
        for i in range(n): lead[i]+=faced[i]
    norm=lambda v:[x/sum(v) for x in v]
    return norm(t8),norm(win),norm(lead)
def fit(w):
    best=min((sum((a-b)**2 for a,b in zip(mix(d/2),w)),d/2) for d in range(0,81)); return best[1]
eff=lambda w:1/sum(x*x for x in w)
order=sorted(range(n),key=lambda i:-t['byList'][keys[i]]['matches'])
for seats,rounds,events,top in ((16,5,40000,4),(128,5,6000,8),(128,10,6000,8),(128,16,6000,8)):
    t8,win,lead=run(seats,rounds,events,top)
    print(f"\n{seats} seats, {rounds} rounds")
    for name,w in (("top 8",t8),("leaders' tables, last round",lead),("first place",win)):
        print(f"  {name}: effective lists {eff(w):.1f}, nearest dial {fit(w)}; "+", ".join(f"{keys[i]} {100*w[i]:.0f}%" for i in order[:5]))
