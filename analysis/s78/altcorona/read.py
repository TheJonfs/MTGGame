import json,glob,math,collections
D='analysis/s78/altcorona/f/'; S='analysis/s78/tables/rr/nothing-weak-m_'
def matches(files,me):
    ms=collections.defaultdict(list)
    for f in files:
        for g in json.load(open(f))['results']:
            if g.get('match') is None or me not in (g['a'],g['b']): continue
            o=g['b'] if g['a']==me else g['a']; w=g['winner']; p=.5 if w=='draw' else float((w=='a')==(g['a']==me))
            ms[(o,g['match'])].append((g['gameNo'],p))
    out={}
    for k,v in ms.items():
        w=sum(p for _,p in v); l=len(v)-w; out[k]=(1. if w>l else .5 if w==l else 0.,[p for n,p in v if n==0][0],[p for n,p in v if n])
    return out
def r(x): m=sum(x)/len(x); return 100*m,196*math.sqrt(max(m*(1-m),1e-9)/len(x)),len(x)
def pool(me,recs,tag):
    a=matches(recs,me); b=matches(glob.glob(D+tag+'-s173_*.json'),me); L=collections.defaultdict(list); G=[[],[]]
    for src in (a,b):
        for (o,_),v in src.items(): L[o].append(v)
    return L
A=pool('altcorona',glob.glob(D+'rec-m_*.json'),'alt'); C=pool('corona',glob.glob(S+'?.json'),'cor')
ks=[o for o in C if o in A]
def tot(L,i): return r([x for o in ks for v in L[o] for x in (v[2] if i==2 else [v[i]])])
print('common opponents',len(ks))
for i,n in enumerate(('match','game one','later')): print(n,'alt %.1f±%.1f (%d)'%tot(A,i),'corona %.1f±%.1f (%d)'%tot(C,i))
for o in sorted(ks,key=lambda o:-(r([v[0] for v in A[o]])[0]-r([v[0] for v in C[o]])[0])):
    a,c=r([v[0] for v in A[o]]),r([v[0] for v in C[o]]); print(f'{o:16} alt {a[0]:.0f}±{a[1]:.0f}  corona {c[0]:.0f}±{c[1]:.0f}  {a[0]-c[0]:+.0f}  ({a[2]},{c[2]})')
m=matches([D+'rec-m_corona.json'],'altcorona'); print('head to head %.1f±%.1f (%d)'%r([v[0] for v in m.values()]))
# (a game one can differ between the arms: the pilot's discard reads the guide as part of a card's worth, book 199)
for o in ('marducontrol','lumenclio','funpolice'):
    d=[];b=[]
    for s in ('91','173'):
        h=matches([f'{D}his-s{s}_{o}.json'],'altcorona'); c=matches([f'{D}crypt-s{s}_{o}.json'],'altcorona'); assert h.keys()==c.keys()
        d+=[c[k][0]-h[k][0] for k in h]; b+=[h[k][0] for k in h]
    m=sum(d)/len(d); sd=math.sqrt(sum((x-m)**2 for x in d)/(len(d)-1)); print('crypt guide vs',o,'his %.1f±%.1f'%r(b)[:2],'change %+.1f±%.1f'%(100*m,196*sd/math.sqrt(len(d))),len(d))
