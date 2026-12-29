"""The Druid's crack timing, paired by seed against the whole field: upkeep.py <games> <seed> fmt:key[:deck.json] …
Arms: off (their end step), up (sacupkeep), upland (sacupkeep + fetchland)."""
import subprocess,json,sys,os,math,time
from concurrent.futures import ThreadPoolExecutor
n,s=sys.argv[1:3]; W=[(x.split(':')+[''])[:3] for x in sys.argv[3:]]; D='analysis/s78/ordersnakes/f'
T={'off':[], 'up':['--trial','sacupkeep'], 'upland':['--trial','sacupkeep,fetchland']}
if os.environ.get('ARMS'): T={k:v for k,v in T.items() if k in os.environ['ARMS'].split(',')}
def opp(f,k): J=json.load(open(f'data/convocation/formats/{f}/lists.json')); return [l['key'] for l in J['lists'] if l['key'] not in (J.get('archived') or {}) and l['key']!=k]
def out(f,k,o,a,d): return f'{D}/up_{f}_{k}{"_c" if d else ""}_{o}_{a}_{n}_{s}.json'
def go(j):
    f,k,d,o,a=j; p=out(f,k,o,a,d)
    if os.path.exists(p): return 0
    r=subprocess.run(['pnpm','-s','open:rr','--format',f,'--only',k,'--vs',o,*(['--deck',f'{k}:{d}'] if d else []),*(T[a]+['--trial-for',k] if T[a] else []),'--games',n,'--seed',s,'--out',p],capture_output=True,text=True)
    if r.returncode: print(j,r.stderr[-300:])
    return r.returncode
t=time.time(); J=[(f,k,d,o,a) for f,k,d in W for o in opp(f,k) for a in T]
with ThreadPoolExecutor(9) as e: assert not sum(map(bool,e.map(go,J)))
def st(v): m=sum(v)/len(v); return m,1.96*math.sqrt(sum((z-m)**2 for z in v)/len(v)/len(v))
A={a:[] for a in T if a!='off'}
for f,k,d in W:
    R={a:[] for a in T}; C={a:[0,0] for a in T}
    for o in opp(f,k):
        for a in T:
            for g in json.load(open(out(f,k,o,a,d)))['results']:
                me='a' if g['a']==k else 'b'; R[a].append(1. if g['winner']==me else .5 if g['winner']=='draw' else 0.)
                L=g['logA' if me=='a' else 'logB']; C[a][0]+=bool(L['cast'].get('order_druid')); C[a][1]+=bool((L.get('acts') or {}).get('order_druid'))
    b=100*sum(R['off'])/len(R['off']); line=f"{f}:{k}{' (OrderSnakes+Baloths)' if d else ''}: off {b:.1f}"
    for a in A:
        v=[y-x for x,y in zip(R['off'],R[a])]; A[a]+=v; m,c=st(v); line+=f" | {a} {100*m:+.2f} ± {100*c:.2f} (changed {sum(z!=0 for z in v)}/{len(v)})"
    print(line,'| cast/cracked',C,flush=True)
for a in A: m,c=st(A[a]); print(f"ALL {a} {100*m:+.2f} ± {100*c:.2f} over {len(A[a])}")
print(round(time.time()-t),'s')
