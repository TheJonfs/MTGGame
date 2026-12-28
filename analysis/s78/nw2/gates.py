"""The gates with a table, on one read: the top, who beats the leader, and the mix no list beats."""
import json
def nash(K,p,n=40000):
    c=[1.]*len(K); s=[sum(p(a,b) for b in K) for a in K]; M=[[p(a,b) for b in K] for a in K]
    for _ in range(n):
        i=max(range(len(K)),key=s.__getitem__); c[i]+=1
        for x in range(len(K)): s[x]+=M[x][i]
    t=sum(c); return {k:x/t for k,x in zip(K,c)}
for f in('bodies','nothing-dear','nothing-sudden','nothing-weak','hearthspire','burnfallow','nightbower','volmaw'):
    b=json.load(open(f'data/convocation/formats/{f}/matches.json')); BL=b['byList']; P={tuple(k.split('|')):v['w']/v['n'] for k,v in b['byPair'].items()}
    K=sorted(BL,key=lambda k:-BL[k]['matches']); p=lambda a,c:.5 if a==c else P[a,c] if (a,c) in P else 1-P[c,a]
    e={k:round(100*v) for k,v in sorted(nash(K,p).items(),key=lambda x:-x[1]) if v>.03}
    top=', '.join('%s %.0f'%(k,BL[k]['matches']) for k in K[:7]); n40=sum(v['matches']>=40 for v in BL.values())
    print(f"{f:14} {len(K)} lists | top {top} | beat the leader {[(c,round(100*p(c,K[0]))) for c in K if c!=K[0] and p(c,K[0])>.5]} | best mix {e} | 40+: {n40}")
