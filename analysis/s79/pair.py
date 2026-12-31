"""S79: a rule on trial for a list against its whole field, matches paired by seed: pair.py <tag> <matches a pairing a seed> <seed,seed> <arm=rule[+rule],...> fmt:key …
Arm "base" is always run. Results in analysis/s79/p/, shared between tags by arm name."""
import subprocess,json,sys,os,math,time
from concurrent.futures import ThreadPoolExecutor
tag,n=sys.argv[1:3]; S=sys.argv[3].split(','); ARM={'base':''}|dict(a.split('=') for a in sys.argv[4].split(',')); W=[x.split(':') for x in sys.argv[5:]]; D=os.environ.get('DIR','analysis/s79/p'); os.makedirs(D,exist_ok=True)
def opp(f,k):
    p=f'data/convocation/formats/{f}/matches.json'; return [x for x in json.load(open(p))['byList'] if x!=k]
out=lambda f,k,o,a,s:f'{D}/{f}_{k}_{o}_{a}_{n}_{s}.json'
def go(j):
    f,k,o,a,s=j; p=out(*j)
    if os.path.exists(p): return 0
    r=subprocess.run(['pnpm','-s','open:rr','--format',f,'--only',k,'--vs',o,*(['--trial',ARM[a].replace('+',','),'--trial-for',o if os.environ.get('FOR')=='opp' else k] if ARM[a] else []),'--matches',n,'--seed',s,'--out',p+'.tmp'],capture_output=True,text=True)
    if r.returncode: print(j,r.stderr[-300:],flush=True); return 1
    os.replace(p+'.tmp',p); return 0
t=time.time()
with ThreadPoolExecutor(9) as e: assert not sum(e.map(go,[(f,k,o,a,s) for s in S for f,k in W for o in opp(f,k) for a in ARM]))
def rd(f,k,o,a,s):
    M={}
    for g in json.load(open(out(f,k,o,a,s)))['results']: M.setdefault(g['match'],[]).append(0 if g['winner']=='draw' else 1 if g['winner']==('a' if g['a']==k else 'b') else -1)
    return {m:(1. if sum(v)>0 else .5 if sum(v)==0 else 0.) for m,v in M.items()}
def st(v): m=sum(v)/len(v); return 100*m,196*math.sqrt(sum((z-m)**2 for z in v)/len(v)/len(v))
for a in list(ARM)[1:]:
    A=[]; Q={s:[] for s in S}; print(f'## {tag}: {a} ({ARM[a]})')
    for f,k in W:
        v=[];b=[];wo=[]
        for o in opp(f,k):
            q=[]
            for s in S:
                x,y=rd(f,k,o,'base',s),rd(f,k,o,a,s); d=[y[m]-x[m] for m in x]; q+=d; b+=x.values(); Q[s]+=d
            v+=q; wo.append((round(100*sum(q)/len(q),1),o))
        A+=v; m,c=st(v); wo.sort(); print(f"{f}:{k} {100*sum(b)/len(b):.1f} -> {100*sum(b)/len(b)+m:.1f} ({m:+.2f} ± {c:.2f}) n {len(v)} changed {sum(z!=0 for z in v)} | worst {wo[:2]} best {wo[-2:]}")
    print('ALL %+.2f ± %.2f'%st(A),'n',len(A),{s:'%+.1f ± %.1f'%st(Q[s]) for s in S},flush=True)
print(round(time.time()-t),'s')
