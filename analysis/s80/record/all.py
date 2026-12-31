"""S80 Part 5: every table of record on pilot 213 and card rating v1.9 (100 game ones, 60 matches a pairing, seed 91).
Game one reads no rating, so the eight formats whose game ones were recorded on 213 keep them, once `check` has replayed a sample.
all.py check | play | record"""
import subprocess,json,itertools,os,sys,time,glob,random,shutil
from concurrent.futures import ThreadPoolExecutor
O='analysis/s80/record/rr/'; os.makedirs(O,exist_ok=True)
F=json.load(open('analysis/s80/record/fields.json')); S={'m':['--matches','60'],'g1':['--games','100']}
KEPT=['bodies','mardu','nothing-dear','nothing-sudden','burnfallow','nightbower','nothing-weak','volmaw']
kinds=lambda f:['m'] if f in KEPT else ['m','g1']
P=lambda f:list(itertools.combinations(F[f],2))
rr=lambda f,*x: subprocess.run(['pnpm','-s','open:rr','--format',f,*x],capture_output=True,text=True)
def go(j):
    f,k,a,b=j; o=f'{O}{f}_{k}_{a}_{b}.json'
    if os.path.exists(o): return 0
    r=rr(f,'--only',a,'--vs',b,*S[k],'--seed','91','--out',o+'.tmp')
    if r.returncode: print(j,r.stderr[-300:],flush=True); return 1
    os.replace(o+'.tmp',o); return 0
pool=lambda J:sum(ThreadPoolExecutor(9).map(go,J)); t=time.time(); mode=sys.argv[1]
if mode=='check':
    random.seed(80)
    for f in KEPT:
        m=json.load(open(f'data/convocation/formats/{f}/means.json'))['byList']; k=random.choice(F[f]); J=[(f,'g1',a,b) for a,b in P(f) if k in(a,b)]; assert not pool(J)
        w=[(g['winner']==('a' if g['a']==k else 'b'))+.5*(g['winner']=='draw') for _,_,a,b in J for g in json.load(open(f'{O}{f}_g1_{a}_{b}.json'))['results']]
        print(f,k,'recorded',m[k],'replayed',round(100*sum(w)/len(w),2),len(w),flush=True)
elif mode=='play':
    for f in F: n=pool([(f,k,a,b) for a,b in P(f) for k in kinds(f)]); print(time.strftime('%H:%M:%S'),f,'failed',n,flush=True)
elif mode=='record':
    for f in F:
        for x in('matches','means'):
            q=f'analysis/s80/record/{f}-{x}-before.json'
            if not os.path.exists(q): shutil.copy(f'data/convocation/formats/{f}/{x}.json',q)
        for k in kinds(f):
            fs=[f'{O}{f}_{k}_{a}_{b}.json' for a,b in P(f)]; r=rr(f,'--matches-report' if k=='m' else '--merge',*fs,'--out',f'analysis/s80/record/{f}_table_{k}.'+('md' if k=='m' else 'json'),'--record'); assert not r.returncode,(f,k,r.stderr[-300:])
        print(f,'recorded',flush=True)
print(round(time.time()-t),'s')
