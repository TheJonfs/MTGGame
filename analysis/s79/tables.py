"""S79: tables of record on pilot 213, run whole: Bodies and Nothing Sudden (a row moved beyond noise), Mardu and Nothing Dear (owed, 179)."""
import subprocess,json,itertools,os,sys,time
from concurrent.futures import ThreadPoolExecutor
F=sys.argv[1:]; O='analysis/s79/rec/'; os.makedirs(O,exist_ok=True); K=json.load(open('analysis/s79/touched.json')); S={'m':['--matches','60'],'g1':['--games','100']}
rr=lambda f,*x: subprocess.run(['pnpm','-s','open:rr','--format',f,*x],capture_output=True,text=True)
P={f:list(itertools.combinations(K[f]['keys'],2)) for f in F}
def go(j):
    f,k,a,b=j; o=f'{O}{f}_{k}_{a}_{b}.json'
    if os.path.exists(o): return 0
    r=rr(f,'--only',a,'--vs',b,*S[k],'--seed','91','--out',o+'.tmp')
    if r.returncode: print(j,r.stderr[-400:],flush=True); return 1
    os.replace(o+'.tmp',o); return 0
t=time.time()
with ThreadPoolExecutor(9) as e: assert not sum(e.map(go,[(f,k,a,b) for f in F for a,b in P[f] for k in S]))
for f in F:
    json.dump(json.load(open(f'data/convocation/formats/{f}/matches.json')),open(f'{O}{f}.before','w'))
    for k in S:
        r=rr(f,'--matches-report' if k=='m' else '--merge',*[f'{O}{f}_{k}_{a}_{b}.json' for a,b in P[f]],'--out',f'{O}{f}_{k}_table.'+('md' if k=='m' else 'json'),'--record'); assert not r.returncode,r.stderr[-300:]
    a=json.load(open(f'{O}{f}.before'))['byList']; b=json.load(open(f'data/convocation/formats/{f}/matches.json')); assert b['matchesAPairing']==60; b=b['byList']
    ra=sorted(a,key=lambda k:-a[k]['matches']); print('##',f,'; '.join(f"{k} {a[k]['matches']}->{b[k]['matches']} (was {ra.index(k)+1})" for k in sorted(b,key=lambda k:-b[k]['matches'])),flush=True)
print(round(time.time()-t),'s')
