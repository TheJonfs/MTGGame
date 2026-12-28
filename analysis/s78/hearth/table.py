"""Hearthspire's table: the 45 pairings with a rebuilt list on seed 91; the 21 among the other seven kept from S78's run."""
import subprocess,json,glob,itertools,time,sys
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/hearth/t/'; N=['marducontrol','pall','countersnake','silt','mill']; F=[l['key'] for l in json.load(open('data/convocation/formats/hearthspire/lists.json'))['lists']]
P=[(a,b) for a,b in itertools.combinations(F,2) if {a,b}&set(N)]; assert len(P)==45
rr=lambda *x: subprocess.run(['pnpm','-s','open:rr','--format','hearthspire',*x],capture_output=True,text=True)
J=[(k,p,x) for p in P for k,x in (('m',['--matches','60']),('g1',['--games','100']))]
t=time.time()
with ThreadPoolExecutor(9) as ex: R=list(ex.map(lambda j:rr('--only',j[1][0],'--vs',j[1][1],*j[2],'--seed','91','--out',f'{D}{j[0]}_{j[1][0]}_{j[1][1]}.json').returncode,J))
print(len(J),'jobs, failed',sum(map(bool,R)),round(time.time()-t),'s',flush=True); assert not any(R)
for k in('m','g1'):
    out=[]
    for i,f in enumerate(sorted(glob.glob(f'analysis/s78/tables/rr/hearthspire-{k}_?.json'))):
        d=json.load(open(f)); d['results']=[g for g in d['results'] if not {g['a'],g['b']}&set(N)]
        if d['results']: json.dump(d,open(f'{D}kept-{k}-{i}.json','w')); out.append(f'{D}kept-{k}-{i}.json')
    r=rr('--matches-report' if k=='m' else '--merge',*out,*sorted(glob.glob(f'{D}{k}_*.json')),'--out',f'{D}{k}.json','--record'); open(f'{D}{k}.txt','w').write(r.stdout+r.stderr); assert not r.returncode,r.stderr[-300:]
