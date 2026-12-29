"""fetchland on and off for a Druid list against its whole field, paired by seed: full.py <games> <seed> fmt:key[:deck.json] …"""
import subprocess,json,sys,os,math,time
from concurrent.futures import ThreadPoolExecutor
n,s=sys.argv[1:3]; W=[(x.split(':')+[''])[:3] for x in sys.argv[3:]]; D='analysis/s78/ordersnakes/f'
def opp(f,k): J=json.load(open(f'data/convocation/formats/{f}/lists.json')); return [l['key'] for l in J['lists'] if l['key'] not in (J.get('archived') or {}) and l['key']!=k]
def out(f,k,o,a,d): return f'{D}/full_{f}_{k}{"_c" if d else ""}_{o}_{a}_{n}_{s}.json'
def go(j):
    f,k,d,o,a=j; p=out(f,k,o,a,d)
    if os.path.exists(p): return 0
    r=subprocess.run(['pnpm','-s','open:rr','--format',f,'--only',k,'--vs',o,*(['--deck',f'{k}:{d}'] if d else []),*(['--trial','fetchland','--trial-for',k] if a=='on' else []),'--games',n,'--seed',s,'--out',p],capture_output=True,text=True)
    if r.returncode: print(j,r.stderr[-300:])
    return r.returncode
t=time.time(); J=[(f,k,d,o,a) for f,k,d in W for o in opp(f,k) for a in('off','on')]
with ThreadPoolExecutor(9) as e: assert not sum(map(bool,e.map(go,J)))
A=[]
for f,k,d in W:
    v=[];b=[]
    for o in opp(f,k):
        w=lambda a:[1. if g['winner']==('a' if g['a']==k else 'b') else .5 if g['winner']=='draw' else 0. for g in json.load(open(out(f,k,o,a,d)))['results']]
        x,y=w('off'),w('on'); b+=x; v+=[q-p for p,q in zip(x,y)]
    A+=v; m=sum(v)/len(v); print(f"{f}:{k}{' (OrderSnakes+Baloths)' if d else ''}: {100*sum(b)/len(b):.1f} -> {100*(sum(b)/len(b)+m):.1f} ({100*m:+.2f} ± {196*math.sqrt(sum((z-m)**2 for z in v)/len(v)/len(v)):.2f}) results changed {sum(z!=0 for z in v)}/{len(v)}",flush=True)
m=sum(A)/len(A); print(f"ALL {100*m:+.2f} ± {196*math.sqrt(sum((z-m)**2 for z in A)/len(A)/len(A)):.2f} over {len(A)}; {round(time.time()-t)}s")
