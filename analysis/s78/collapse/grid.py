import json,glob,math,collections,random
A='analysis/s78/'; T=['collapse','marducontrol','lumenclio','reeve','altcorona','corona','hydrorock','funpolice']
files=glob.glob(A+'tables/rr/nothing-weak-m_?.json')+glob.glob(A+'altcorona/f/rec-m_*.json')+glob.glob(A+'altcorona/f/alt-s173_*.json')+glob.glob(A+'altcorona/f/cor-s173_*.json')+glob.glob(A+'top7/f/*.json')+glob.glob(A+'collapse/f/rec-m_*.json')+glob.glob(A+'collapse/f/s173_*.json')
G=collections.defaultdict(list)
for i,f in enumerate(files):
    for g in json.load(open(f))['results']: G[(g['a'],g['b'],'altcorona/f' in f or 'top7' in f or 'collapse' in f,i,g['match'])].append(g)
W=collections.defaultdict(lambda:[0.,0])
for (a,b,*_),gs in G.items():
    w=sum(1. if g['winner']=='a' else .5 if g['winner']=='draw' else 0. for g in gs); l=len(gs)-w; p=1. if w>l else .5 if w==l else 0.
    W[a,b][0]+=p; W[a,b][1]+=1; W[b,a][0]+=1-p; W[b,a][1]+=1
P=lambda a,b:.5 if a==b else W[a,b][0]/W[a,b][1]
ALL=sorted({k[0] for k in W}); print(len(ALL),'lists')
print(' '*14+' '.join(t[:6].rjust(6) for t in T)+'   mean    ±')
for a in T:
    v=[P(a,b) for b in T if b!=a]; n=sum(W[a,b][1] for b in T if b!=a); m=sum(v)/len(v); se=196*math.sqrt(sum(P(a,b)*(1-P(a,b))/W[a,b][1] for b in T if b!=a))/(len(T)-1)
    rest=[P(a,b) for b in ALL if b not in T]
    print(a.ljust(14)+' '.join(('--' if a==b else f'{100*P(a,b):.0f}').rjust(6) for b in T)+f'   {100*m:.1f} {se:.1f}   vs the other {len(rest)}: {100*sum(rest)/len(rest):.1f}',{W[a,b][1] for b in T if b!=a})
def nash(K,p,n=60000):
    # fictitious play on the symmetric zero-sum game
    c=[1.]*len(K); s=[sum(p(a,b) for b in K) for a in K]
    M=[[p(a,b) for b in K] for a in K]
    for _ in range(n):
        i=max(range(len(K)),key=s.__getitem__); c[i]+=1
        for x in range(len(K)): s[x]+=M[x][i]
    t=sum(c); return {k:x/t for k,x in zip(K,c)}
show=lambda d:' '.join(f'{k} {100*v:.0f}%' for k,v in sorted(d.items(),key=lambda x:-x[1]) if v>.01)
print('equilibrium, seven:',show(nash(T,P))); print('equilibrium, all:',show(nash(ALL,P)))
random.seed(1); R=[]; 
for _ in range(300):
    S={}
    for i,a in enumerate(T):
        for b in T[i+1:]:
            n=W[a,b][1]; q=random.betavariate(W[a,b][0]+.5,n-W[a,b][0]+.5); S[a,b]=q; S[b,a]=1-q
    R.append(nash(T,lambda a,b:.5 if a==b else S[a,b],3000))
print('resampled: Mardu alone (>=95%)',sum(r['marducontrol']>=.95 for r in R)/300,'; median Mardu share',sorted(r['marducontrol'] for r in R)[150],{k:round(sum(r[k] for r in R)/300,2) for k in T})
print('any list beats Mardu:',[(a,round(100*P(a,'marducontrol')),W[a,'marducontrol'][1]) for a in sorted(ALL,key=lambda a:-P(a,'marducontrol')) if a!='marducontrol'])
for sh in (0,.1,.25,.5,.75):
    f=lambda a:sh*P(a,'marducontrol')+(1-sh)*sum(P(a,b) for b in [x for x in T if x!='marducontrol'])/(len(T)-1)
    print(f'Mardu {int(sh*100)}% of the seven:',' '.join(f'{a[:9]} {100*f(a):.0f}' for a in sorted(T,key=lambda a:-f(a))))
N=[k for k in T if k!='marducontrol']; print('equilibrium without Mardu:',show(nash(N,P)))
print('resampled: Collapse alone (>=95%)',sum(r['collapse']>=.95 for r in R)/300)
print('against Collapse:',[(a,round(100*P(a,'collapse')),W[a,'collapse'][1]) for a in sorted(ALL,key=lambda a:-P(a,'collapse')) if a!='collapse'])
N=[k for k in T if k!='collapse']; print('equilibrium without Collapse:',show(nash(N,P)))
print('\nCollapse beside Corona and AltCorona, common opponents (same seeds, 91 and 173)')
C=[k for k in ALL if k not in('collapse','corona','altcorona')]
for x in('collapse','corona','altcorona'):
    m=sum(P(x,o) for o in C)/len(C); se=196*math.sqrt(sum(P(x,o)*(1-P(x,o))/W[x,o][1] for o in C))/len(C); print(f'{x:10} {100*m:.1f}±{se:.1f}')
for o in sorted(C,key=lambda o:-(P('collapse',o)-P('corona',o))): print(f"  {o:16} collapse {100*P('collapse',o):.0f}  corona {100*P('corona',o):.0f}  altcorona {100*P('altcorona',o):.0f}  n {W['collapse',o][1]},{W['corona',o][1]}")
