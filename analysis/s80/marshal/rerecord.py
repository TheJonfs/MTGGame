"""The Marshal adopted: the tables of record re-run where the two changed lists play; the rest kept from s80/record/rr.
Burnfallow's game ones were recorded from other files, so they are played again whole and must give the recorded means.
rerecord.py check | run | record"""
import subprocess,json,itertools,os,sys,time,random
from concurrent.futures import ThreadPoolExecutor
O='analysis/s80/marshal/rec/'; R='analysis/s80/record/rr/'; os.makedirs(O,exist_ok=True)
F=json.load(open('analysis/s80/record/fields.json')); C={'burnfallow':'monowhite','bant':'wskies'}; S={'m':['--matches','60'],'g1':['--games','100']}
P=lambda f:list(itertools.combinations(F[f],2)); hit=lambda f,p:C[f] in p
rr=lambda f,*x: subprocess.run(['pnpm','-s','open:rr','--format',f,*x],capture_output=True,text=True)
def go(j):
    f,k,a,b=j; o=f'{O}{f}_{k}_{a}_{b}.json'
    if os.path.exists(o): return 0
    r=rr(f,'--only',a,'--vs',b,*S[k],'--seed','91','--out',o+'.tmp')
    if r.returncode: print(j,r.stderr[-300:],flush=True); return 1
    os.replace(o+'.tmp',o); return 0
pool=lambda J:sum(ThreadPoolExecutor(9).map(go,J)); res=lambda p:json.load(open(p))['results']; t=time.time(); mode=sys.argv[1]
new=lambda f,k:[p for p in P(f) if hit(f,p) or (f,k)==('burnfallow','g1')]
if mode=='check':
    random.seed(5); J=[(f,k,*p) for f in C for k in S if (f,k)!=('burnfallow','g1') for p in random.sample([p for p in P(f) if not hit(f,p)],3)]; assert not pool(J)
    for f,k,a,b in J: print(f,k,a,b,'same' if json.dumps(res(f'{O}{f}_{k}_{a}_{b}.json'),sort_keys=True)==json.dumps(res(f'{R}{f}_{k}_{a}_{b}.json'),sort_keys=True) else 'DIFFERENT')
elif mode=='run':
    J=[(f,k,*p) for f in C for k in S for p in new(f,k)]; print(len(J),'pairings',flush=True); print('failed',pool(J))
elif mode=='record':
    for f in C:
        for k in S:
            N=new(f,k); fs=[f'{O if p in N else R}{f}_{k}_{p[0]}_{p[1]}.json' for p in P(f)]; assert all(map(os.path.exists,fs))
            r=rr(f,'--matches-report' if k=='m' else '--merge',*fs,'--out',f'{O}{f}_table_{k}.'+('md' if k=='m' else 'json'),'--record'); assert not r.returncode,(f,k,r.stderr[-300:])
        print(f,'recorded')
print(round(time.time()-t),'s')
