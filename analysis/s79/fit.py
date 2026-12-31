"""How much stickier than another card is a counter in hand? P(none) = prod (U-k-i)/(U-k-i+w k): each card of the hand drawn with weight w for a counter."""
import json,glob,math
X={json.load(open(f))['holder']:json.load(open(f))['rows'] for f in glob.glob('analysis/s79/cal_*.json')}
def P(k,h,u,w):
    if k<=0 or h<=0: return 0.
    n=1.
    for i in range(h):
        r=max(0,u-k-i); n*=r/(r+w*k) if r+w*k else 0
    return 1-n
def fit(R,K,H):
    f=lambda w:sum(P(r[K],r['hand'],r['u'],w) for r in R)-sum(r[H] for r in R); a,b=.2,12.
    for _ in range(40): m=(a+b)/2; a,b=(m,b) if f(m)<0 else (a,m)
    return a
for K,H in(('k','held'),('kf','flash'),('kt','trick')):
    print('##',H); 
    for h,R in X.items():
        R=[r for r in R if r[K]>0]
        if not R: continue
        rest=[r for g,q in X.items() if g!=h for r in q if r[K]>0]; w=fit(rest,K,H); m=len(R)
        print(f"{h:13} n {m:5} own w {fit(R,K,H):.2f} | w from the others {w:.2f}: said {100*sum(P(r[K],r['hand'],r['u'],w) for r in R)/m:.0f} held {100*sum(r[H] for r in R)/m:.0f}")
    A=[r for q in X.values() for r in q if r[K]>0]; w=fit(A,K,H); print(f"all w {w:.2f}")
    for lo in range(0,100,10):
        v=[r for r in A if lo<=100*P(r[K],r['hand'],r['u'],w)<lo+10]
        if len(v)>40: print(f"  said {lo}-{lo+10}: n {len(v)} said {100*sum(P(r[K],r['hand'],r['u'],w) for r in v)/len(v):.0f} held {100*sum(r[H] for r in v)/len(v):.0f}" + (f" came {100*sum(r['came'] for r in v)/len(v):.0f}" if K=='k' else ''))
    print('  w by turn',[(t,round(fit([r for r in A if t[0]<=r['turn']<=t[1]],K,H),2)) for t in((1,4),(5,8),(9,12),(13,20),(21,60))],' by hand',[(h,round(fit([r for r in A if r['hand']==h],K,H),2)) for h in range(1,8)])
A=[r for q in X.values() for r in q if r['held']]
print('used when held: creature',round(sum(r['came'] for r in A if r['creature'])/sum(r['creature'] for r in A),2),'other',round(sum(r['came'] for r in A if not r['creature'])/sum(not r['creature'] for r in A),2), {h:round(sum(r['came'] for r in q if r['held'])/sum(r['held'] for r in q),2) for h,q in X.items()})
