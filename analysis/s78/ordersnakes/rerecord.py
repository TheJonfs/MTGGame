"""Book 211: the tables of record re-run where the rule can act. Only a pairing with an Order Druid list can change, so the others are kept from
their raw files (s78/tables, s77/record-209, s78/hearth) — after a sample of them, played again on today's code, comes back game for game.
rerecord.py check | run | record"""
import subprocess,json,glob,itertools,time,sys,os,random
from concurrent.futures import ThreadPoolExecutor
O='analysis/s78/ordersnakes/rec/'; os.makedirs(O,exist_ok=True)
F=json.loads(open('analysis/s78/ordersnakes/fields.json').read())   # format -> {keys, druid}
SIZE={'m':['--matches','60'],'g1':['--games','100']}
def raw(f,k):
    if f=='hearthspire': return sorted(glob.glob(f'analysis/s78/hearth/t/kept-{k}-?.json'))+sorted(glob.glob(f'analysis/s78/hearth/t/{k}_*.json'))
    a=sorted(glob.glob(f'analysis/s78/tables/rr/{f}-{k}_?.json')); return a or sorted(glob.glob(f'analysis/s77/record-209/rr/{f}-{k}_?.json'))
def games(f,k): return [g for p in raw(f,k) for g in json.load(open(p))['results']]
def rr(f,*x): return subprocess.run(['pnpm','-s','open:rr','--format',f,*x],capture_output=True,text=True)
def play(j):
    f,k,a,b,o=j
    if os.path.exists(o): return 0
    r=rr(f,'--only',a,'--vs',b,*SIZE[k],'--seed','91','--out',o+'.tmp')
    if r.returncode: print(j,r.stderr[-300:],flush=True); return 1
    os.replace(o+'.tmp',o); return 0
FULL=['open','bant','bodies']   # recorded before card rating v1.8: their sideboards, and so their kept matches, no longer replay — run whole
touched=lambda f:list(itertools.combinations(F[f]['keys'],2)) if f in FULL and sys.argv[1]!='check' else [(a,b) for a,b in itertools.combinations(F[f]['keys'],2) if {a,b}&set(F[f]['druid'])]
pool=lambda J:sum(list(ThreadPoolExecutor(9).map(play,J)))
mode=sys.argv[1]; t=time.time()
if mode=='check':
    random.seed(1); J=[]
    for f in F:
        rest=[p for p in itertools.combinations(F[f]['keys'],2) if p not in touched(f)]
        for a,b in random.sample(rest,3): J+=[(f,k,a,b,f'{O}chk_{f}_{k}_{a}_{b}.json') for k in SIZE]
    assert not pool(J)
    bad={}
    for f,k,a,b,o in J:
        old=[g for g in games(f,k) if {g['a'],g['b']}=={a,b}]; new=json.load(open(o))['results']
        if json.dumps(old,sort_keys=True)!=json.dumps(new,sort_keys=True): bad.setdefault(f,[]).append((k,a,b,len(old),len(new),sum(x['winner']!=y['winner'] for x,y in zip(old,new))))
    print('identical:',[f for f in F if f not in bad]); print('DIFFERENT:',bad)
elif mode=='run':
    J=[(f,k,a,b,f'{O}{f}_{k}_{a}_{b}.json') for f in F for a,b in touched(f) for k in SIZE]; print(len(J),'jobs',flush=True); print('failed',pool(J))
elif mode=='record':
    for f in F:
        for k in SIZE:
            T={frozenset(p) for p in touched(f)}; kept=[g for g in games(f,k) if frozenset((g['a'],g['b'])) not in T and {g['a'],g['b']}<=set(F[f]['keys'])]
            n=len(F[f]['keys']); want=n*(n-1)//2-len(T); assert len({frozenset((g['a'],g['b'])) for g in kept})==want,(f,k,want)
            o=f'{O}{f}_{k}.kept'; json.dump({'results':kept},open(o,'w')); assert kept or f in FULL
            r=rr(f,'--matches-report' if k=='m' else '--merge',o,*[f'{O}{f}_{k}_{a}_{b}.json' for a,b in touched(f)],'--out',f'{O}{f}_{k}_table.'+('md' if k=='m' else 'json'),'--record')
            assert not r.returncode,(f,k,r.stderr[-300:])
        print(f,'recorded',flush=True)
print(round(time.time()-t),'s')
