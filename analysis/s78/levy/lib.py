"""Levy builds against Corona Collapse, in the Levy's seat of Nothing Weak; paired by seed."""
import subprocess,json,math,collections,os,time
from concurrent.futures import ThreadPoolExecutor
D='analysis/s78/levy'; LS={l['key']:l for l in json.load(open('data/convocation/formats/nothing-weak/lists.json'))['lists']}
K=[k for k in LS if k!='levy']; dic=lambda x:{e['cardId']:e['count'] for e in x}
BASE,SIDE=dic(LS['levy']['decklist']),dic(LS['levy']['sideboard'])
def ch(m,c):
    m=dict(m)
    for k,v in c.items(): m[k]=m.get(k,0)+v
    return {k:v for k,v in m.items() if v}
def save(name,m,n=60):
    assert sum(m.values())==n and all(v>0 for v in m.values()),(name,sum(m.values()),m); assert all(v<=4 or k in('plains','swamp','island') for k,v in m.items()),(name,m)
    p=f'{D}/decks/{name}.json'; json.dump([{'cardId':k,'count':v} for k,v in m.items()],open(p,'w')); return p
def run(jobs):  # (arm, opponent, seed, matches, main, side, extra)
    def go(j):
        a,o,s,n,m,sd,x=j; out=f'{D}/f/{a}_{o}_{s}_{n}.json'
        if os.path.exists(out): return 0
        r=subprocess.run(['pnpm','-s','open:rr','--format','nothing-weak','--only','levy','--vs',o,'--deck',f'levy:{m}','--deck-side',sd,*x,'--matches',str(n),'--seed',str(s),'--out',out],capture_output=True,text=True)
        if r.returncode: print('FAILED',a,o,r.stderr[-300:],flush=True)
        return r.returncode
    t=time.time()
    with ThreadPoolExecutor(9) as ex: print(len(jobs),'jobs, failed',sum(map(bool,ex.map(go,jobs))),round(time.time()-t),'s',flush=True)
games=lambda a,o,s,n: json.load(open(f'{D}/f/{a}_{o}_{s}_{n}.json'))['results']
me=lambda g:'a' if g['a']=='levy' else 'b'
val=lambda g:1. if g['winner']==me(g) else .5 if g['winner']=='draw' else 0.
def matches(a,o,ss,n):
    R={}
    for s in ss:
        G=collections.defaultdict(list)
        for g in games(a,o,s,n): G[g['match']].append(val(g))
        R.update({(s,k):1. if 2*sum(v)>len(v) else .5 if 2*sum(v)==len(v) else 0. for k,v in G.items()})
    return R
def ms(v): v=list(v); m=sum(v)/len(v); return 100*m,196*math.sqrt(sum((x-m)**2 for x in v)/(len(v)-1)/len(v))
def cards(a,o,ss,n,who=True):
    C=collections.defaultdict(lambda:[0,0]); t=0
    for s in ss:
        for g in games(a,o,s,n):
            t+=1; m=me(g); m=m if who else 'ab'['ba'.index(m)]
            for c in g['log'+m.upper()]['cast']: C[c][0]+=1; C[c][1]+=val(g)
    return ', '.join(f'{c} {100*x/t:.0f}/{100*w/x:.0f}' for c,(x,w) in sorted(C.items(),key=lambda k:-k[1][0]))
def screen(arms,ss=(91,173),n=150,base=None,o='collapse',side=None,extra=(),arch='',sname='side'):
    sd=save(sname,side or SIDE,15); run([(a,o,s,n,save(a,m)+arch,sd,list(extra)) for a,m in arms.items() for s in ss])
    B=matches(base or next(iter(arms)),o,ss,n)
    for a in arms:
        v=matches(a,o,ss,n); d=ms([v[k]-B[k] for k in B]); r=ms(v.values()); print(f'{a:22s} {r[0]:.1f}±{r[1]:.1f} ({d[0]:+.1f}±{d[1]:.1f})')
