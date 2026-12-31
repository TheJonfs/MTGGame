"""S80: drafts in one seat of a gate's field: seat.py <gate> <seat> <dir of decks> <g|m> <n a pairing> <seed,seed> tag:archetype …
Prints each draft against the whole field, the built lists and the seeds. Results in <dir>/../r/."""
import subprocess,json,sys,os,math,time
from concurrent.futures import ThreadPoolExecutor
gate,seat,D,kind,n=sys.argv[1:6]; S=sys.argv[6].split(','); T=[x.split(':') for x in sys.argv[7:]]; R=os.path.join(os.path.dirname(D.rstrip('/')),'r'); os.makedirs(R,exist_ok=True)
J=json.load(open(f'data/convocation/formats/{gate}/lists.json')); L=[l for l in J['lists'] if l['key'] not in (J.get('archived') or {}) and l['key']!=seat]; O=[l['key'] for l in L]
BUILT=set(os.environ.get('BUILT','rabble,drakonyx,reeve,marducontrol,muster,pall,hydrorock').split(','))
out=lambda t,o,s:f'{R}/{t}_{o}_{kind}{n}_{s}.json'
def go(j):
    t,a,o,s=j; p=out(t,o,s)
    if os.path.exists(p): return 0
    r=subprocess.run(['pnpm','-s','open:rr','--format',gate,'--only',seat,'--vs',o,'--deck',f'{seat}:{D}/{t}.json:{a}','--deck-side',f'{D}/{t}.side.json','--matches' if kind=='m' else '--games',n,'--seed',s,'--out',p+'.tmp'],capture_output=True,text=True)
    if r.returncode: print(j,r.stderr[-300:],flush=True); return 1
    os.replace(p+'.tmp',p); return 0
t0=time.time()
with ThreadPoolExecutor(9) as e: assert not sum(e.map(go,[(t,a,o,s) for s in S for t,a in T for o in O]))
def rate(t,o):
    v=[]
    for s in S:
        M={}
        for g in json.load(open(out(t,o,s)))['results']: M.setdefault(g.get('match',len(M)),[]).append(0 if g['winner']=='draw' else 1 if g['winner']==('a' if g['a']==seat else 'b') else -1)
        v+=[1. if sum(x)>0 else .5 if sum(x)==0 else 0. for x in M.values()]
    return v
f=lambda v:f"{100*sum(v)/len(v):5.1f} ± {98/math.sqrt(len(v)):.1f}" if v else '-'
for t,a in T:
    X={o:rate(t,o) for o in O}; print(f"{t:14} all {f(sum(X.values(),[]))} | built {f(sum((X[o] for o in O if o in BUILT),[]))} | seeds {f(sum((X[o] for o in O if o not in BUILT),[]))} | "+' '.join(f"{o[:6]} {100*sum(X[o])/len(X[o]):.0f}" for o in O),flush=True)
print(round(time.time()-t0),'s')
