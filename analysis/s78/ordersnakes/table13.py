"""Hearthspire's table with Order Snakes registered: all 78 pairings (a thirteenth list moves the later pairings' seeds), and its own row without the guide."""
import subprocess,json,itertools,os,time
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/ordersnakes/t13/'; os.makedirs(D,exist_ok=True)
J=json.load(open('data/convocation/formats/hearthspire/lists.json')); K=[l['key'] for l in J['lists'] if l['key'] not in (J.get('archived') or {})]; assert len(K)==13
rr=lambda *x: subprocess.run(['pnpm','-s','open:rr','--format','hearthspire',*x],capture_output=True,text=True)
S={'m':['--matches','60'],'g1':['--games','100'],'ng':['--matches','60','--no-guide']}
P=list(itertools.combinations(K,2)); jobs=[(k,a,b) for a,b in P for k in S if k!='ng' or b=='ordersnakes']
def go(j):
    k,a,b=j; o=f'{D}{k}_{a}_{b}.json'
    if os.path.exists(o): return 0
    r=rr('--only',a,'--vs',b,*S[k],'--seed','91','--out',o+'.tmp')
    if r.returncode: print(j,r.stderr[-300:],flush=True); return 1
    os.replace(o+'.tmp',o); return 0
t=time.time()
with ThreadPoolExecutor(9) as e: assert not sum(e.map(go,jobs))
for k,f in(('m','--matches-report'),('g1','--merge')):
    r=rr(f,*[f'{D}{k}_{a}_{b}.json' for a,b in P],'--out',f'{D}table_{k}.'+('md' if k=='m' else 'json'),'--record'); assert not r.returncode,r.stderr[-300:]
r=rr('--matches-report',*[f'{D}ng_{a}_ordersnakes.json' for a in K[:-1]],'--out',D+'noguide.md'); print([l for l in r.stdout.split('\n') if l.startswith('| **ordersnakes')])
print(len(jobs),'jobs',round(time.time()-t),'s')
