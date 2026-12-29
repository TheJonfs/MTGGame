"""sacupkeep on and off in best-of-three matches, paired by seed: confirm.py <matches a pairing a seed> <seed,seed>. ADR-168: +2 with a positive lower bound, seeds pooled."""
import subprocess,json,sys,os,math,time
from concurrent.futures import ThreadPoolExecutor
n=sys.argv[1]; S=sys.argv[2].split(','); B='analysis/s78/ordersnakes/'; D=B+'f'
W=[('hearthspire','silt',1),('hearthspire','hydrorock',0),('hearthspire','drakonyx',0),('nothing-sudden','flashsnakes',0),('nothing-sudden','drakonyx',0),('sultai','hydrorock',0),('jund','wurmspeaker',0),('sultai','wurmspeaker',0)]
def opp(f,k): J=json.load(open(f'data/convocation/formats/{f}/lists.json')); return [l['key'] for l in J['lists'] if l['key'] not in (J.get('archived') or {}) and l['key']!=k]
out=lambda f,k,o,a,s:f'{D}/cm_{f}_{k}_{o}_{a}_{n}_{s}.json'
def go(j):
    f,k,d,o,a,s=j; p=out(f,k,o,a,s)
    if os.path.exists(p): return 0
    r=subprocess.run(['pnpm','-s','open:rr','--format',f,'--only',k,'--vs',o,*(['--deck',f'{k}:{B}decks/baloths.json','--deck-side',B+'decks/part1.side.json'] if d else []),*(['--trial','sacupkeep','--trial-for',k] if a=='up' else []),'--matches',n,'--seed',s,'--out',p],capture_output=True,text=True)
    if r.returncode: print(j,r.stderr[-300:],flush=True)
    return r.returncode
t=time.time(); J=[(f,k,d,o,a,s) for s in S for f,k,d in W for o in opp(f,k) for a in('off','up')]
with ThreadPoolExecutor(9) as e: assert not sum(map(bool,e.map(go,J)))
def rd(f,k,o,a,s):
    M={}
    for g in json.load(open(out(f,k,o,a,s)))['results']: M.setdefault(g['match'],[]).append((g['gameNo'],0 if g['winner']=='draw' else 1 if g['winner']==('a' if g['a']==k else 'b') else -1))
    sc=lambda x:1. if x>0 else .5 if x==0 else 0.
    return {m:(sc(sum(w for _,w in v)),sc(dict(v)[0]),[sc(w) for i,w in v if i]) for m,v in M.items()}
def st(v): m=sum(v)/len(v); return 100*m,196*math.sqrt(sum((z-m)**2 for z in v)/len(v)/len(v))
P={s:[] for s in S}; G=[]; L=[[],[]]
for f,k,d in W:
    v=[];b=[]
    for s in S:
        for o in opp(f,k):
            x,y=rd(f,k,o,'off',s),rd(f,k,o,'up',s); assert x.keys()==y.keys()
            for m in x: v.append(y[m][0]-x[m][0]); b.append(x[m][0]); P[s].append(v[-1]); G.append(y[m][1]-x[m][1]); L[0]+=x[m][2]; L[1]+=y[m][2]
    m,c=st(v); print(f"{f}:{k}{' (OrderSnakes+Baloths)' if d else ''}: matches {100*sum(b)/len(b):.1f} -> {100*sum(b)/len(b)+m:.1f} ({m:+.2f} ± {c:.2f}) n {len(v)}")
for s in S: print(f"seed {s}: {'%+.2f ± %.2f'%st(P[s])} over {len(P[s])}")
A=sum(P.values(),[]); print(f"POOLED matches {'%+.2f ± %.2f'%st(A)} over {len(A)} an arm; game one {'%+.2f ± %.2f'%st(G)}; later games {100*sum(L[0])/len(L[0]):.1f} -> {100*sum(L[1])/len(L[1]):.1f}")
print(round(time.time()-t),'s')
