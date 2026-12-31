"""S80: a format's table of record, run whole: table.py <format> <outdir> [--norecord]"""
import subprocess,json,itertools,os,sys,time
from concurrent.futures import ThreadPoolExecutor
f,D=sys.argv[1:3]; os.makedirs(D,exist_ok=True); rec=[] if '--norecord' in sys.argv else ['--record']; S={'m':['--matches','60'],'g1':['--games','100']}
J=json.load(open(f'data/convocation/formats/{f}/lists.json')); K=[l['key'] for l in J['lists'] if l['key'] not in (J.get('archived') or {})]; P=list(itertools.combinations(K,2))
rr=lambda *x: subprocess.run(['pnpm','-s','open:rr','--format',f,*x],capture_output=True,text=True)
def go(j):
    k,a,b=j; o=f'{D}/{k}_{a}_{b}.json'
    if os.path.exists(o): return 0
    r=rr('--only',a,'--vs',b,*S[k],'--seed','91','--out',o+'.tmp')
    if r.returncode: print(j,r.stderr[-300:],flush=True); return 1
    os.replace(o+'.tmp',o); return 0
t=time.time()
with ThreadPoolExecutor(9) as e: assert not sum(e.map(go,[(k,a,b) for a,b in P for k in S]))
p=f'data/convocation/formats/{f}/matches.json'; old=json.load(open(p))['byList']; json.dump(old,open(f'{D}/before.json','w')) if not os.path.exists(f'{D}/before.json') else None; old=json.load(open(f'{D}/before.json'))
for k,x in(('m','--matches-report'),('g1','--merge')):
    r=rr(x,*[f'{D}/{k}_{a}_{b}.json' for a,b in P],'--out',f'{D}/table_{k}.'+('md' if k=='m' else 'json'),*rec); assert not r.returncode,r.stderr[-300:]
b=json.load(open(f'{D}/table_m.json')); L=b['byList']; q=lambda k:100*L[k]['mw']/L[k]['mn']
for k in sorted(L,key=q,reverse=True): print(f"{k:14} {q(k):5.1f}  was {old.get(k,{}).get('matches','-')}  | "+' '.join(f"{o[:6]} {100*b['byPair'][k+'|'+o]['mw']/b['byPair'][k+'|'+o]['mn']:.0f}" for o in sorted(L,key=q,reverse=True) if o!=k))
print(round(time.time()-t),'s')
