"""Hearthspire: builds in a list's seat against the whole field; paired by seed."""
import subprocess,json,math,collections,os,time,sys
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/hearth'; FJ=json.load(open('data/convocation/formats/hearthspire/lists.json')); LS={l['key']:l for l in FJ['lists']}; K=[k for k in LS if not FJ.get('archived',{}).get(k)]
def deck(s):  # "3 a, b, 2 c"
    m={}
    for x in s.replace('\n',' ').split(','):
        x=x.split()
        if x: m[x[-1]]=m.get(x[-1],0)+(int(x[0]) if len(x)>1 else 1)
    return m
rows=lambda m:[{'cardId':k,'count':v} for k,v in m.items() if v>0]
def save(name,m): p=f'{D}/decks/{name}.json'; json.dump(rows(m),open(p,'w')); return p
def ch(m,s):  # "a:2:b;…" as open:rr's swap
    m=dict(m)
    for x in s.split(';'):
        a,n,b=x.split(':'); n=int(n); assert m.get(a,0)>=n,(a,m.get(a)); m[a]-=n; m[b]=m.get(b,0)+n
    return {k:v for k,v in m.items() if v}
def legal(names): r=subprocess.run(['npx','tsx',f'{D}/check.mts','hearthspire',*[f'{D}/decks/{n}.json' for n in names]],capture_output=True,text=True); print(r.stdout.strip(),r.stderr[-300:]); assert not r.returncode
def run(jobs):  # (name, seat key, opponent, mode, n, seed, deck|None, extra)
    def go(j):
        a,k,o,md,n,s,p,x=j; out=f'{D}/f/{a}_{o}_{md[2]}{n}_{s}.json'
        if os.path.exists(out): return 0
        r=subprocess.run(['pnpm','-s','open:rr','--format','hearthspire','--only',k,'--vs',o,*(['--deck',f'{k}:{p}'] if p else []),*x,md,str(n),'--seed',str(s),'--out',out],capture_output=True,text=True)
        if r.returncode: print('FAILED',a,o,r.stderr[-300:],flush=True)
        return r.returncode
    t=time.time()
    with ThreadPoolExecutor(9) as ex: bad=sum(map(bool,ex.map(go,jobs)))
    print(len(jobs),'jobs, failed',bad,round(time.time()-t),'s',flush=True); assert not bad
def res(a,k,o,md,n,s):
    G=collections.defaultdict(list)
    for i,g in enumerate(json.load(open(f'{D}/f/{a}_{o}_{md[2]}{n}_{s}.json'))['results']):
        me='a' if g['a']==k else 'b'; G[g['match'] if md=='--matches' else i].append(1. if g['winner']==me else .5 if g['winner']=='draw' else 0.)
    return {q:1. if 2*sum(v)>len(v) else .5 if 2*sum(v)==len(v) else 0. for q,v in G.items()}
def ms(v): v=list(v); m=sum(v)/len(v); return 100*m,196*math.sqrt(sum((x-m)**2 for x in v)/max(1,len(v)-1)/len(v))
def field(a,k,md,n,ss,base=None):
    ops=[o for o in K if o!=k]; M=[];E=[]; cells={}
    for o in ops:
        v={(s,q):x for s in ss for q,x in res(a,k,o,md,n,s).items()}; b={(s,q):x for s in ss for q,x in res(base,k,o,md,n,s).items()} if base else None
        M.append(ms(v.values())); cells[o]=round(M[-1][0]); 
        if b: E.append(ms([v[q]-b[q] for q in v]))
    m=sum(x[0] for x in M)/len(M); d=(sum(x[0] for x in E)/len(E),math.sqrt(sum(x[1]**2 for x in E))/len(E)) if E else (0,0)
    print(f"{a:14} {m:.1f} ({d[0]:+.1f}±{d[1]:.1f}) "+' '.join(f'{o[:6]} {c}' for o,c in cells.items()),flush=True); return m
