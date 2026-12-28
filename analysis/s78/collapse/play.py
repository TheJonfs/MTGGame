import subprocess,os,json,time
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/collapse/f'; F=[l['key'] for l in json.load(open('data/convocation/formats/nothing-weak/lists.json'))['lists'] if l['key']!='collapse']
J=[(f'{t}_{o}',o,x) for o in F for t,x in (('rec-m',['--matches','60','--seed','91']),('rec-g1',['--games','100','--seed','91']),('s173',['--matches','100','--seed','173']))]
def go(j):
    r=subprocess.run(['pnpm','-s','open:rr','--format','nothing-weak','--only','collapse','--vs',j[1],*j[2],'--out',f'{D}/{j[0]}.json'],capture_output=True,text=True)
    if r.returncode: print('FAILED',j[0],r.stderr[-300:])
    return r.returncode
t=time.time()
with ThreadPoolExecutor(9) as ex: print(len(J),'jobs, failed',sum(map(bool,ex.map(go,J))),round(time.time()-t),'s')
