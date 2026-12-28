"""The Levy's pairings on seed 91 (and 173 for the grid), and the field's earlier games less the retired lists' and the old Levy's."""
import subprocess,json,glob,time
from concurrent.futures import ThreadPoolExecutor
A='analysis/s78/'; D=A+'nw2/f/'; F=[l['key'] for l in json.load(open('data/convocation/formats/nothing-weak/lists.json'))['lists'] if l['key'] not in('levy','corona','altcorona')]
J=[(t,o,x) for o in F for t,x in (('m',['--matches','60','--seed','91']),('g1',['--games','100','--seed','91']),('s173',['--matches','100','--seed','173']))]
rr=lambda *x: subprocess.run(['pnpm','-s','open:rr','--format','nothing-weak',*x],capture_output=True,text=True)
t=time.time()
with ThreadPoolExecutor(9) as ex: R=list(ex.map(lambda j:rr('--only','levy','--vs',j[1],*j[2],'--out',f'{D}{j[0]}_{j[1]}.json').returncode,J))
print(len(J),'jobs, failed',sum(map(bool,R)),round(time.time()-t),'s'); assert not any(R)
for k,old in (('m','nothing-weak-m_?'),('g1','nothing-weak-g1_?')):
    fs=glob.glob(A+f'tables/rr/{old}.json')+glob.glob(A+f'collapse/f/rec-{k}_*.json'); out=[]
    for i,f in enumerate(sorted(fs)):
        d=json.load(open(f)); d['results']=[g for g in d['results'] if not {g['a'],g['b']}&{'levy','corona','altcorona'}]
        if d['results']: json.dump(d,open(f'{D}kept-{k}-{i}.json','w')); out.append(f'{D}kept-{k}-{i}.json')
    new=sorted(glob.glob(f'{D}{k}_*.json')); r=rr(*(['--matches-report'] if k=='m' else ['--merge']),*out,*new,'--out',f'analysis/s78/nw2/{k}.json','--record'); open(f'analysis/s78/nw2/{k}.txt','w').write(r.stdout+r.stderr); assert not r.returncode,r.stderr[-400:]
